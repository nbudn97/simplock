from typing import Any, Dict, List
import datetime
import json
import os
import uuid

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

from .packing import pack_cutlist
from .svg_out import svg_cutlist
from .pdf_out import build_pdf

app = FastAPI(title="Furniture Constructor API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

LIBRARY_FILE = os.path.join(os.path.dirname(__file__), "..", "data", "library.json")


def _load_library() -> List[dict]:
    if not os.path.exists(LIBRARY_FILE):
        return []
    try:
        with open(LIBRARY_FILE, encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except Exception:
        return []


def _save_library(items: List[dict]) -> None:
    os.makedirs(os.path.dirname(LIBRARY_FILE), exist_ok=True)
    with open(LIBRARY_FILE, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)


class CutlistPanel(BaseModel):
    id: str
    length: float
    width: float
    qty: int = 1


class CutlistRequest(BaseModel):
    sheet: Dict[str, float]
    panels: List[CutlistPanel]


class QuoteRequest(BaseModel):
    prices: Dict[str, float]
    panels: List[CutlistPanel]
    joints: Dict[str, int]
    cuts: int = 0


@app.post("/api/v1/cutlist")
def cutlist(req: CutlistRequest):
    sheets = pack_cutlist(
        [p.model_dump() for p in req.panels],
        req.sheet.get("width", 2800),
        req.sheet.get("height", 2070),
        req.sheet.get("kerf", 4),
    )
    used_bins = len(sheets)
    total_area = sum(req.sheet.get("width", 2800) * req.sheet.get("height", 2070) for _ in range(used_bins))
    pieces_area = 0.0
    for p in req.panels:
        pieces_area += p.length * p.width * p.qty
    usage = round(pieces_area / total_area, 4) if total_area else 0
    svg = svg_cutlist(sheets, req.sheet.get("width", 2800), req.sheet.get("height", 2070))
    return {
        "totalSheets": used_bins,
        "usage": usage,
        "waste": round(1 - usage, 4),
        "svg": svg,
        "sheets": [{"items": sheets[k]} for k in sorted(sheets.keys())],
    }


@app.post("/api/v1/quote")
def quote(req: QuoteRequest):
    area_cost = 0.0
    unique = set()
    for p in req.panels:
        area_cost += (p.length * p.width / 1e6) * req.prices.get("perSqm", 1000)
        unique.add((p.length, p.width))
    joints_cost = (
        req.joints.get("L", 0) * req.prices.get("jointL", 100)
        + req.joints.get("T", 0) * req.prices.get("jointT", 150)
        + req.joints.get("X", 0) * req.prices.get("jointX", 200)
    )
    cuts_cost = len(unique) * req.prices.get("perCut", 40)
    total = area_cost + joints_cost + cuts_cost
    return {
        "total": round(total, 2),
        "breakdown": {
            "panels": round(area_cost, 2),
            "joints": round(joints_cost, 2),
            "cuts": round(cuts_cost, 2),
        },
    }


class InstructionsRequest(BaseModel):
    panels: List[Dict[str, Any]]
    joints: List[Dict[str, Any]]
    frames: List[str] = None  # base64-JPEG: [0] титул, [i+1] шаг i (опционально)


@app.post("/api/v1/instructions")
def instructions(req: InstructionsRequest):
    pdf = build_pdf(req.panels, req.joints, req.frames)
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
