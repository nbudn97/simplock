def svg_cutlist(sheets: dict, sheet_w: float, sheet_h: float, lang: str = "ru") -> str:
    sheet_label = "Sheet {n} ({w}×{h} mm)" if lang == "en" else "Лист {n} ({w}×{h} мм)"
    scale = 0.22
    sw = sheet_w * scale
    sh = sheet_h * scale
    total_h = sh * len(sheets) + 30 * len(sheets)

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {sw + 40:.1f} {total_h + 20:.1f}" '
        f'width="{sw + 40:.1f}" height="{total_h + 20:.1f}" font-family="Arial">',
        '<rect x="0" y="0" width="100%" height="100%" fill="#f8fafc"/>',
    ]

    for idx in sorted(sheets.keys()):
        off_y = idx * (sh + 30) + 15
        parts.append(
            f'<rect x="15" y="{off_y:.1f}" width="{sw:.1f}" height="{sh:.1f}" '
            f'fill="#ffffff" stroke="#0f172a" stroke-width="1.5"/>'
        )
        parts.append(
            f'<text x="15" y="{off_y - 4:.1f}" font-size="12" fill="#334155">'
            f'{sheet_label.format(n=idx + 1, w=round(sheet_w), h=round(sheet_h))}</text>'
        )
        for it in sheets[idx]:
            x = 15 + it["x"] * scale
            y = off_y + it["y"] * scale
            w = it["w"] * scale
            h = it["h"] * scale
            parts.append(
                f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" '
                f'fill="#e7c48f" stroke="#8a5a2b" stroke-width="1"/>'
            )
            cx = x + w / 2
            cy = y + h / 2
            parts.append(
                f'<text x="{cx:.1f}" y="{cy - 4:.1f}" font-size="10" text-anchor="middle" fill="#3f2d1d">'
                f'{it["panelId"]}</text>'
            )
            parts.append(
                f'<text x="{cx:.1f}" y="{cy + 8:.1f}" font-size="9" text-anchor="middle" fill="#3f2d1d">'
                f'{it["w"]:.0f}×{it["h"]:.0f}{" R" if it["rotated"] else ""}</text>'
            )

    parts.append("</svg>")
    return "".join(parts)
