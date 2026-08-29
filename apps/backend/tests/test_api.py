import json

from app.packing import pack_cutlist
from app.svg_out import svg_cutlist
from app.pdf_out import _panel_corners_world, build_pdf
from fastapi.testclient import TestClient
from app.main import app
import app.main as main_module


def _sample_assembly():
    """Простая сцена для тестов PDF: 2 панели, пара крепежей, 2 шага — шаги
    строим руками прямо в тесте (алгоритм сборки теперь считает фронтенд,
    engine/assembly.ts, бэкенд только вёрстка PDF по готовым шагам)."""
    panels = [
        {
            "id": "p1",
            "actual": {"length": 500, "width": 400},
            "thickness": 16,
            "position": {"x": 0, "y": 8, "z": 0},
            "rotation": {"x": 0, "y": 0, "z": 0, "w": 1},
        },
        {
            "id": "p2",
            "actual": {"length": 400, "width": 400},
            "thickness": 16,
            "position": {"x": -258, "y": 223, "z": 0},
            "rotation": {"x": 0.5, "y": 0.5, "z": 0.5, "w": 0.5},
        },
    ]
    joints = [
        {
            "id": "j1",
            "type": "L",
            "position": {"x": -119, "y": 58, "z": 148.98},
            "rotation": {"x": 0, "y": 0, "z": 1, "w": 0},
            "plane": "XZ",
            "hostEdgeKey": "p1:e1",
            "edgeT": 361.4,
            "slots": {
                "A": {"id": "A", "occupiedBy": {"panelId": "p1", "edge": 1}},
                "B": {"id": "B", "occupiedBy": {"panelId": "p2", "edge": 3}},
            },
        },
        {
            "id": "j2",
            "type": "T",
            "position": {"x": 100, "y": 58, "z": 0},
            "rotation": {"x": 0, "y": 0, "z": 0, "w": 1},
            "plane": "XZ",
            "hostEdgeKey": "p1:e3",
            "edgeT": 100.0,
            "slots": {
                "L": {"id": "L", "occupiedBy": {"panelId": "p1", "edge": 3}},
                "B": {"id": "B", "occupiedBy": None},
            },
        },
    ]
    steps = [
        {
            "step": 1,
            "kind": "panel",
            "text": "Установите панель p1 (500×400). Крепежи шага: j1, j2 (оранжевые).",
            "newPanels": ["p1"],
            "newJoints": ["j1", "j2"],
            "greenSlots": [],
        },
        {
            "step": 2,
            "kind": "panel",
            "text": "Установите панель p2 (400×400).",
            "newPanels": ["p2"],
            "newJoints": [],
            "greenSlots": [],
        },
    ]
    return panels, joints, steps


def test_library_crud(monkeypatch, tmp_path):
    monkeypatch.setattr(main_module, "LIBRARY_FILE", str(tmp_path / "library.json"))
    client = TestClient(app)
    assert client.get("/api/v1/library").json() == []

    r = client.post(
        "/api/v1/library",
        json={
            "name": "Стеллаж",
            "description": "",
            "panels": [
                {
                    "id": "p1",
                    "actual": {"length": 500, "width": 400},
                    "thickness": 16,
                    "position": {"x": 0, "y": 8, "z": 0},
                    "rotation": {"x": 0, "y": 0, "z": 0, "w": 1},
                }
            ],
            "joints": [],
        },
    )
    assert r.status_code == 200
    item = r.json()
    assert item["id"]
    assert item["name"] == "Стеллаж"
    assert len(item["panels"]) == 1

    lst = client.get("/api/v1/library").json()
    assert len(lst) == 1
    assert lst[0]["id"] == item["id"]

    assert client.delete(f"/api/v1/library/{item['id']}").json()["ok"] is True
    assert client.get("/api/v1/library").json() == []


def _sample_item(name: str) -> dict:
    return {
        "name": name,
        "description": "",
        "panels": [
            {
                "id": "p1",
                "actual": {"length": 500, "width": 400},
                "thickness": 16,
                "position": {"x": 0, "y": 8, "z": 0},
                "rotation": {"x": 0, "y": 0, "z": 0, "w": 1},
            }
        ],
        "joints": [],
    }


def test_library_export_download(monkeypatch, tmp_path):
    monkeypatch.setattr(main_module, "LIBRARY_FILE", str(tmp_path / "library.json"))
    client = TestClient(app)
    client.post("/api/v1/library", json=_sample_item("Полка"))

    res = client.get("/api/v1/library/export")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/json")
    assert "attachment" in res.headers.get("content-disposition", "")
    data = res.json()
    assert isinstance(data, list) and len(data) == 1
    assert data[0]["name"] == "Полка"


def test_library_import_new_ids_and_name_suffix(monkeypatch, tmp_path):
    monkeypatch.setattr(main_module, "LIBRARY_FILE", str(tmp_path / "library.json"))
    client = TestClient(app)
    original = client.post("/api/v1/library", json=_sample_item("Тумба")).json()

    res = client.post(
        "/api/v1/library/import",
        json={"items": [_sample_item("Тумба"), _sample_item("Стол")]},
    )
    assert res.status_code == 200
    assert res.json() == {"ok": True, "imported": 2}

    lst = client.get("/api/v1/library").json()
    assert len(lst) == 3
    ids = {i["id"] for i in lst}
    assert len(ids) == 3, "импорт обязан выдавать новые id"
    imported = next(i for i in lst if i["id"] != original["id"] and i["name"].startswith("Тумба"))
    assert imported["name"] != original["name"], "дубликат имени получает суффикс"
    assert any(i["name"] == "Стол" for i in lst)

    # пустой импорт — ничего не меняется
    assert client.post("/api/v1/library/import", json={"items": []}).json()["imported"] == 0
    assert len(client.get("/api/v1/library").json()) == 3


def test_pack_cutlist_fits_and_keeps_kerf():
    panels = [
        {"id": "p1", "length": 400, "width": 100, "qty": 2},
        {"id": "p2", "length": 300, "width": 200, "qty": 1},
    ]
    sheets = pack_cutlist(panels, 2800, 2070, 4)
    items = [it for lst in sheets.values() for it in lst]
    assert len(items) == 3
    # керф добавляется к габариту на раскрое, из ответа вычитается
    for it in items:
        assert 0 <= it["x"] and it["x"] + it["w"] <= 2800
        assert 0 <= it["y"] and it["y"] + it["h"] <= 2070
    for it in items:
        if it["panelId"] == "p1":
            assert {it["w"], it["h"]} == {400, 100}
        else:
            assert {it["w"], it["h"]} == {300, 200}


def test_pack_cutlist_multiple_sheets():
    # 200 деталей 2000x1000 в лист 2800x2070 не влезают в один — должно быть несколько листов
    panels = [{"id": "p1", "length": 2000, "width": 1000, "qty": 200}]
    sheets = pack_cutlist(panels, 2800, 2070, 4)
    total = sum(len(lst) for lst in sheets.values())
    assert total == 200
    assert len(sheets) > 1


def test_svg_cutlist_contains_labels():
    svgs = svg_cutlist(
        {0: [{"rid": "p1#0", "panelId": "p1", "x": 0, "y": 0, "w": 400, "h": 100, "rotated": False}]},
        2800,
        2070,
    )
    assert isinstance(svgs, list) and len(svgs) == 1
    assert "<svg" in svgs[0]
    assert "p1" in svgs[0]
    assert "400" in svgs[0]


def test_panel_corners_follow_engine_axes():
    # движок: X=длина, Y=ширина, Z=толщина
    panel = {
        "position": {"x": 0, "y": 0, "z": 0},
        "rotation": {"x": 0, "y": 0, "z": 0, "w": 1},
        "actual": {"length": 500, "width": 400},
        "thickness": 16,
    }
    corners = _panel_corners_world(panel)
    xs = [c[0] for c in corners]
    ys = [c[1] for c in corners]
    zs = [c[2] for c in corners]
    assert max(xs) - min(xs) == 500
    assert max(ys) - min(ys) == 400
    assert max(zs) - min(zs) == 16


def test_cyrillic_font_found():
    import pytest

    from app.pdf_out import _find_cyrillic_font

    reg, bold = _find_cyrillic_font()
    if not reg:
        pytest.skip("В системе нет TTF с кириллицей")
    import os

    assert os.path.isfile(reg) and os.path.isfile(bold)


def test_pdf_builds_bytes_and_page_count():
    """PDF валиден; число страниц = титул + шаги (шаги приходят готовыми)."""
    panels, joints, steps = _sample_assembly()
    pdf = build_pdf(panels, joints, steps)
    assert pdf.startswith(b"%PDF")
    # "/Type /Pages" (корень дерева) содержит подстроку "/Type /Page" — вычитаем
    pages = pdf.count(b"/Type /Page") - pdf.count(b"/Type /Pages")
    assert pages == len(steps) + 1, f"титул + шаги, получено {pages}"


def test_step_scene_grows_monotonically():
    """Сцена страницы i = панели шагов 1..i: растёт и покрывает всё к финалу."""
    from app.pdf_out import _step_scene_ids

    steps = [
        {"step": 1, "kind": "panel", "text": "…", "newPanels": ["p1"], "newJoints": [], "greenSlots": []},
        {"step": 2, "kind": "panel", "text": "…", "newPanels": ["p2"], "newJoints": [], "greenSlots": []},
        {"step": 3, "kind": "panel", "text": "…", "newPanels": ["p3"], "newJoints": [], "greenSlots": []},
    ]

    s1 = _step_scene_ids(steps, 0)
    s2 = _step_scene_ids(steps, 1)
    s3 = _step_scene_ids(steps, 2)
    assert set(s1) == {"p1"}
    assert set(s2) == {"p1", "p2"}
    assert set(s3) == {"p1", "p2", "p3"}, "к последнему шагу собраны все панели"
    assert len(s3) > len(s2) > len(s1) >= 1


# минимальный валидный PNG 1×1 (для теста встраивания кадров в PDF)
TINY_PNG = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk"
    "YPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)


def test_pdf_with_frames_embeds_images():
    """Кадры (титул + шаги) встраиваются в PDF без векторного рендера."""
    panels, joints, steps = _sample_assembly()
    # [0] титул, [1]/[2] шаги — все три картинки мини-PNG
    frames = [TINY_PNG, TINY_PNG, TINY_PNG]
    pdf = build_pdf(panels, joints, steps, frames)
    assert pdf.startswith(b"%PDF")
    pages = pdf.count(b"/Type /Page") - pdf.count(b"/Type /Pages")
    assert pages == len(steps) + 1
    assert len(pdf) > 500

    # без кадров — прежний векторный путь тоже работает
    pdf2 = build_pdf(panels, joints, steps)
    assert pdf2.startswith(b"%PDF")


def test_instructions_endpoint_with_frames():
    """Эндпоинт /instructions: шаги строит фронтенд и присылает в теле запроса —
    здесь простая сцена (2 панели, пара крепежей, 2 шага руками), проверяем
    число страниц (титул + шаги) и валидность PDF."""
    client = TestClient(app)
    panels, joints, steps = _sample_assembly()
    res = client.post(
        "/api/v1/instructions",
        json={
            "panels": panels,
            "joints": joints,
            "steps": steps,
            "frames": [TINY_PNG, TINY_PNG, TINY_PNG],
        },
    )
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert res.content.startswith(b"%PDF")
    pages = res.content.count(b"/Type /Page") - res.content.count(b"/Type /Pages")
    assert pages == len(steps) + 1


def test_joint_profile_outline_areas():
    """Контур профиля крепежа = габарит минус каналы пазов (по чертежам img/)."""
    from app.pdf_out import JOINT_SIZE, _profile_outline

    def shoelace(poly):
        s = 0.0
        n = len(poly)
        for i in range(n):
            x1, y1 = poly[i]
            x2, y2 = poly[(i + 1) % n]
            s += x1 * y2 - x2 * y1
        return abs(s) / 2

    # ожидаемые площади: 66×66−16·(35+31); 64×100−16·(35+35+33); 96×96−16·4·33
    expected = {"L": 66 * 66 - 16 * (35 + 31), "T": 64 * 100 - 16 * (35 + 35 + 33), "X": 96 * 96 - 16 * 4 * 33}
    for jtype in ("L", "T", "X"):
        poly = _profile_outline(jtype)
        # замкнутый: первая и последняя точки совпадают (угол 0,0 повторяется)
        assert poly[0] == poly[-1]
        # все точки в пределах габарита
        w, h, _t = JOINT_SIZE[jtype]
        assert all(0 <= x <= w and 0 <= y <= h for x, y in poly)
        assert round(shoelace(poly), 3) == expected[jtype], f"{jtype}: {shoelace(poly)}"


def test_ids_summary_cuts_on_comma_boundary():
    """Длинный список ID не режется посередине идентификатора — обрезка по
    запятой с хвостом «и ещё N» (титул, спецификация панелей)."""
    from app.pdf_out import _ids_summary

    ids = [f"p{100 + i}" for i in range(20)]  # заведомо шире любой разумной колонки
    out = _ids_summary(ids, "Helvetica", 10.5, 80)
    assert out.endswith(f"и ещё {20 - len(out.split(' и ещё')[0].split(', '))}")
    for part in out.split(" и ещё")[0].split(", "):
        assert part in ids, f"обрезка порвала идентификатор: {part!r}"

    # всё влезает — без хвоста
    short = _ids_summary(["p1", "p2"], "Helvetica", 10.5, 1000)
    assert short == "p1, p2"


def test_cutlist_endpoint():
    client = TestClient(app)
    res = client.post(
        "/api/v1/cutlist",
        json={
            "sheet": {"width": 2800, "height": 2070, "kerf": 4},
            "panels": [{"id": "p1", "length": 400, "width": 100, "qty": 1}],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["totalSheets"] >= 1
    assert isinstance(body["svg"], list) and len(body["svg"]) == body["totalSheets"]
    assert all("<svg" in s for s in body["svg"])
    assert body["usage"] > 0


def test_library_falls_back_to_seed(monkeypatch, tmp_path):
    """Живой базы нет — отдаём стартовый seed из git (library.seed.json рядом с library.json)."""
    monkeypatch.setattr(main_module, "LIBRARY_FILE", str(tmp_path / "library.json"))
    (tmp_path / "library.seed.json").write_text(
        json.dumps([_sample_item("Из seed")], ensure_ascii=False), encoding="utf-8"
    )

    items = TestClient(app).get("/api/v1/library").json()
    assert [i["name"] for i in items] == ["Из seed"]

    # первое сохранение создаёт живой файл, seed больше не при чём
    TestClient(app).post("/api/v1/library", json=_sample_item("Своё"))
    assert (tmp_path / "library.json").exists()
    assert sorted(i["name"] for i in TestClient(app).get("/api/v1/library").json()) == ["Из seed", "Своё"]
