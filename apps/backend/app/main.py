from typing import Any, Dict, List
import datetime
import json
import os
import shutil
import uuid

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

from .packing import pack_cutlist
from .svg_out import svg_cutlist
from .dxf_out import dxf_cutlist
from .pdf_out import build_pdf

app = FastAPI(title="Furniture Constructor API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        f"http://localhost:{port}" for port in range(5173, 5180)
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

LIBRARY_FILE = os.path.join(os.path.dirname(__file__), "..", "data", "library.json")


def _seed_file() -> str:
    """Стартовый набор изделий из git. Путь выводится из LIBRARY_FILE, а не задан константой,
    чтобы тесты подменяли живую базу и seed одним monkeypatch."""
    base, ext = os.path.splitext(LIBRARY_FILE)
    return f"{base}.seed{ext}"


def _read_json_list(path: str) -> List[dict]:
    """Список из JSON-файла; отсутствующий или повреждённый файл — пустой список."""
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def _load_library() -> List[dict]:
    """Загрузка библиотеки: живая база, иначе бэкап, иначе стартовый seed (в git лежит только seed)."""
    if not os.path.exists(LIBRARY_FILE):
        return _read_json_list(_seed_file())
    try:
        with open(LIBRARY_FILE, encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        # Основной файл повреждён: бэкап, иначе стартовый seed
        backup_file = LIBRARY_FILE + ".bak"
        return _read_json_list(backup_file) if os.path.exists(backup_file) else _read_json_list(_seed_file())


def _save_library(items: List[dict]) -> None:
    """Сохранение библиотеки атомарно: tmp → бэкап → replace."""
    os.makedirs(os.path.dirname(LIBRARY_FILE), exist_ok=True)
    tmp_file = LIBRARY_FILE + ".tmp"
    # Записываем во временный файл с синхронизацией
    with open(tmp_file, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    # Создаём бэкап исходного файла (если он существует)
    if os.path.exists(LIBRARY_FILE):
        try:
            shutil.copy2(LIBRARY_FILE, LIBRARY_FILE + ".bak")
        except Exception:
            pass  # Ошибка бэкапа не должна валить сохранение
    # Атомарная замена
    os.replace(tmp_file, LIBRARY_FILE)


class CutlistPanel(BaseModel):
    id: str
    length: float
    width: float
    qty: int = 1


class CutlistRequest(BaseModel):
    sheet: Dict[str, float]
    panels: List[CutlistPanel]
    lang: str = "ru"


@app.post("/api/v1/cutlist")
def cutlist(req: CutlistRequest, format: str = "svg"):
    sheet_w = req.sheet.get("width", 2800)
    sheet_h = req.sheet.get("height", 2070)
    kerf = req.sheet.get("kerf", 4)
    sheets = pack_cutlist(
        [p.model_dump() for p in req.panels],
        sheet_w,
        sheet_h,
        kerf,
    )
    if format == "dxf":
        dxf = dxf_cutlist(sheets, sheet_w, sheet_h, kerf)
        return Response(
            content=dxf,
            media_type="application/dxf",
            headers={"Content-Disposition": 'attachment; filename="simplock-cutlist.dxf"'},
        )
    used_bins = len(sheets)
    total_area = sum(sheet_w * sheet_h for _ in range(used_bins))
    pieces_area = 0.0
    for p in req.panels:
        pieces_area += p.length * p.width * p.qty
    usage = round(pieces_area / total_area, 4) if total_area else 0
    svgs = svg_cutlist(sheets, sheet_w, sheet_h, req.lang)
    return {
        "totalSheets": used_bins,
        "usage": usage,
        "waste": round(1 - usage, 4),
        "svg": svgs,
        "sheets": [{"items": sheets[k]} for k in sorted(sheets.keys())],
    }


class InstructionsRequest(BaseModel):
    panels: List[Dict[str, Any]]
    joints: List[Dict[str, Any]]
    steps: List[Dict[str, Any]]  # шаги сборки (AssemblyStep), считает фронтенд — engine/assembly.ts
    frames: List[str] = None  # base64-JPEG: [0] титул, [i+1] шаг i (опционально)
    lang: str = "ru"


@app.post("/api/v1/instructions")
def instructions(req: InstructionsRequest):
    pdf = build_pdf(req.panels, req.joints, req.steps, req.frames, req.lang)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="assembly.pdf"'},
    )


class LibraryItemIn(BaseModel):
    name: str
    description: str = ""
    panels: List[Dict[str, Any]]
    joints: List[Dict[str, Any]]


@app.get("/api/v1/library")
def library_list():
    return _load_library()


@app.get("/api/v1/library/export")
def library_export():
    """Вся библиотека одним JSON-файлом (бэкап / перенос между машинами)."""
    payload = json.dumps(_load_library(), ensure_ascii=False, indent=2)
    return Response(
        content=payload,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="simplock-library.json"'},
    )


class LibraryImportItem(BaseModel):
    name: str
    description: str = ""
    panels: List[Dict[str, Any]] = []
    joints: List[Dict[str, Any]] = []


class LibraryImportRequest(BaseModel):
    items: List[LibraryImportItem]


@app.post("/api/v1/library/import")
def library_import(req: LibraryImportRequest):
    """Импорт изделий из файла: каждому выдаётся новый id, имена сохраняются."""
    if not req.items:
        return {"ok": True, "imported": 0}
    items = _load_library()
    existing_names = {i.get("name") for i in items}
    now = datetime.datetime.now().isoformat(timespec="seconds")
    for it in req.items:
        name = it.name
        if name in existing_names:
            suffix = " (импорт)"
            candidate = f"{name}{suffix}"
            n = 2
            while candidate in existing_names:
                candidate = f"{name}{suffix} {n}"
                n += 1
            name = candidate
        items.append(
            {
                "id": uuid.uuid4().hex[:8],
                "name": name,
                "description": it.description,
                "panels": it.panels,
                "joints": it.joints,
                "createdAt": now,
            }
        )
        existing_names.add(name)
    _save_library(items)
    return {"ok": True, "imported": len(req.items)}


@app.post("/api/v1/library")
def library_create(item: LibraryItemIn):
    items = _load_library()
    new = {
        "id": uuid.uuid4().hex[:8],
        "name": item.name,
        "description": item.description,
        "panels": item.panels,
        "joints": item.joints,
        "createdAt": datetime.datetime.now().isoformat(timespec="seconds"),
    }
    items.append(new)
    _save_library(items)
    return new


@app.delete("/api/v1/library/{item_id}")
def library_delete(item_id: str):
    items = _load_library()
    remaining = [i for i in items if i.get("id") != item_id]
    _save_library(remaining)
    return {"ok": True, "deleted": len(items) - len(remaining)}
