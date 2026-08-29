from app.dxf_out import dxf_cutlist
from app.packing import pack_cutlist
from app.svg_out import svg_cutlist
from fastapi.testclient import TestClient
from app.main import app


def test_svg_cutlist_english_sheet_label():
    svgs = svg_cutlist(
        {0: [{"rid": "p1#0", "panelId": "p1", "x": 0, "y": 0, "w": 400, "h": 100, "rotated": False}]},
        2800,
        2070,
        lang="en",
    )
    assert "Sheet 1" in svgs[0]
    assert "2800×2070 mm" in svgs[0]
    svgs_ru = svg_cutlist(
        {0: [{"rid": "p1#0", "panelId": "p1", "x": 0, "y": 0, "w": 400, "h": 100, "rotated": False}]},
        2800,
        2070,
        lang="ru",
    )
    assert "Лист 1" in svgs_ru[0]


def test_svg_cutlist_one_svg_per_sheet():
    """Много листов — столько же SVG, в каждом свой номер листа."""
    sheets = {
        0: [{"rid": "p1#0", "panelId": "p1", "x": 0, "y": 0, "w": 400, "h": 100, "rotated": False}],
        1: [{"rid": "p2#0", "panelId": "p2", "x": 0, "y": 0, "w": 300, "h": 200, "rotated": False}],
    }
    svgs = svg_cutlist(sheets, 2800, 2070)
    assert len(svgs) == 2
    assert "Лист 1" in svgs[0] and "Лист 2" in svgs[1]
    assert "p1" in svgs[0] and "p2" in svgs[1]


def test_dxf_has_sheet_contour_and_panel_rects():
    panels = [
        {"id": "p1", "length": 400, "width": 100, "qty": 1},
        {"id": "p2", "length": 300, "width": 200, "qty": 1},
    ]
    sheets = pack_cutlist(panels, 2800, 2070, 4)
    dxf = dxf_cutlist(sheets, 2800, 2070, 4)

    assert dxf.startswith("0\nSECTION\n2\nHEADER")
    assert dxf.endswith("0\nEOF")
    assert "$ACADVER" in dxf
    assert "AC1009" in dxf
    assert "SHEET" in dxf and "PANELS" in dxf and "CUTS" in dxf
    assert "2800.00" in dxf and "2070.00" in dxf
    # подписи деталей и их габариты
    for it in [x for lst in sheets.values() for x in lst]:
        assert it["panelId"] in dxf
        assert f'{it["w"]:.0f}x{it["h"]:.0f}' in dxf


def test_dxf_y_flips_to_bottom_left():
    # деталь в углу (0,0) от левого ВЕРХНЕГО угла (rectpack/SVG)
    # в DXF должна лежать у левого НИЖНЕГО: y = 2070 - 100
    sheets = {0: [{"rid": "p1#0", "panelId": "p1", "x": 0, "y": 0, "w": 400, "h": 100, "rotated": False}]}
    dxf = dxf_cutlist(sheets, 2800, 2070, 4)
    assert "1970.00" in dxf
    assert "0.00" in dxf


def test_dxf_endpoint_returns_file():
    res = TestClient(app).post(
        "/api/v1/cutlist?format=dxf",
        json={
            "sheet": {"width": 2800, "height": 2070, "kerf": 4},
            "panels": [{"id": "p1", "length": 400, "width": 100, "qty": 1}],
        },
    )
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/dxf")
    assert "attachment" in res.headers.get("content-disposition", "")
    assert "p1" in res.text