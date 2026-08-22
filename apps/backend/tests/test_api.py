from app.packing import pack_cutlist
from app.svg_out import svg_cutlist
from app.main import QuoteRequest, quote
from app.pdf_out import _panel_corners_world, build_pdf
from fastapi.testclient import TestClient
from app.main import app
import app.main as main_module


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
    svg = svg_cutlist(
        {0: [{"rid": "p1#0", "panelId": "p1", "x": 0, "y": 0, "w": 400, "h": 100, "rotated": False}]},
        2800,
        2070,
    )
    assert "<svg" in svg
    assert "p1" in svg
    assert "400" in svg


def test_quote_matches_formula():
    req = QuoteRequest(
        prices={"perSqm": 1000, "jointL": 100, "jointT": 150, "jointX": 200, "perCut": 40},
        panels=[{"id": "p1", "length": 500, "width": 400, "qty": 1}],
        joints={"L": 2, "T": 0, "X": 0},
        cuts=0,
    )
    out = quote(req)
    expected = round(0.2 * 1000 + 2 * 100 + 1 * 40, 2)
    assert out["total"] == expected
    assert out["breakdown"]["panels"] == round(0.2 * 1000, 2)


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


def test_pdf_builds_bytes():
    panels = [
        {
            "id": "p1",
            "actual": {"length": 500, "width": 400},
            "thickness": 16,
            "position": {"x": 0, "y": 8, "z": 0},
            "rotation": {"x": 0.7071067811865475, "y": 0, "z": 0, "w": 0.7071067811865476},
        }
    ]
    joints = [
        {
            "id": "j1",
            "type": "L",
            "position": {"x": 0, "y": 8, "z": 0},
            "slots": {
                "A": {"id": "A", "occupiedBy": {"panelId": "p1", "edge": 1}},
                "B": {"id": "B", "occupiedBy": None},
            },
        }
    ]
    pdf = build_pdf(panels, joints)
    assert pdf.startswith(b"%PDF")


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
    assert "<svg" in body["svg"]
    assert body["usage"] > 0


def test_quote_endpoint():
    client = TestClient(app)
    res = client.post(
        "/api/v1/quote",
        json={
            "prices": {"perSqm": 1000, "jointL": 100, "jointT": 150, "jointX": 200, "perCut": 40},
            "panels": [{"id": "p1", "length": 500, "width": 400, "qty": 1}],
            "joints": {"L": 1, "T": 0, "X": 0},
            "cuts": 0,
        },
    )
    assert res.status_code == 200
    assert res.json()["total"] == 340.0