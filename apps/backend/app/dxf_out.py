def _layer_table(layers):
    """Таблица слоёв: имя → (цвет, тип линии)."""
    parts = [
        "0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n%d" % len(layers),
    ]
    for name, (color, linetype) in layers.items():
        parts.append(
            f"0\nLAYER\n2\n{name}\n70\n0\n62\n{color}\n6\n{linetype}"
        )
    parts.append("0\nENDTAB\n0\nENDSEC")
    return "\n".join(parts)


def _line(layer, x1, y1, x2, y2):
    return (
        f"0\nLINE\n8\n{layer}\n10\n{x1:.2f}\n20\n{y1:.2f}\n"
        f"11\n{x2:.2f}\n21\n{y2:.2f}"
    )


def _rect(layer, x, y, w, h):
    return "\n".join(
        [
            _line(layer, x, y, x + w, y),
            _line(layer, x + w, y, x + w, y + h),
            _line(layer, x + w, y + h, x, y + h),
            _line(layer, x, y + h, x, y),
        ]
    )


def _text(layer, cx, cy, height, value):
    return (
        f"0\nTEXT\n8\n{layer}\n10\n{cx:.2f}\n20\n{cy:.2f}\n"
        f"40\n{height}\n1\n{value}"
    )


def dxf_cutlist(sheets: dict, sheet_w: float, sheet_h: float, kerf: float) -> str:
    """DXF R12 раскроя: контуры листов и деталей (фактические размеры), подписи id.

    Координаты — от левого нижнего угла листа (rectpack и SVG считают от левого
    верхнего, поэтому Y зеркалится). Слои: SHEET (контур листа), PANELS (детали),
    CUTS (траектория реза с учётом керфа), LABELS (подписи).
    """
    entities = []

    for idx in sorted(sheets.keys()):
        off = kerf / 2
        entities.append(_rect("SHEET", 0, 0, sheet_w, sheet_h))
        entities.append(
            _text("LABELS", sheet_w / 2, sheet_h + 8, 24, f"SHEET {idx + 1}")
        )
        for it in sheets[idx]:
            x = it["x"]
            y = sheet_h - (it["y"] + it["h"])
            entities.append(_rect("PANELS", x, y, it["w"], it["h"]))
            entities.append(
                _rect("CUTS", x - off, y - off, it["w"] + kerf, it["h"] + kerf)
            )
            entities.append(
                _text("LABELS", x + it["w"] / 2, y + it["h"] / 2 + 3, 20, it["panelId"])
            )
            entities.append(
                _text(
                    "LABELS",
                    x + it["w"] / 2,
                    y + it["h"] / 2 - 7,
                    14,
                    f'{it["w"]:.0f}x{it["h"]:.0f}{" R" if it["rotated"] else ""}',
                )
            )

    layers = {"0": (7, "CONTINUOUS"), "SHEET": (5, "CONTINUOUS"), "PANELS": (1, "CONTINUOUS"), "CUTS": (3, "CONTINUOUS"), "LABELS": (7, "CONTINUOUS")}
    body = "\n".join(entities)

    return "\n".join(
        [
            "0",
            "SECTION",
            "2",
            "HEADER",
            "9",
            "$ACADVER",
            "1",
            "AC1009",
            "0",
            "ENDSEC",
            _layer_table(layers),
            "0",
            "SECTION",
            "2",
            "ENTITIES",
            body,
            "0",
            "ENDSEC",
            "0",
            "EOF",
        ]
    )
