from typing import List

from rectpack import newPacker, PackingMode, PackingBin, SORT_AREA, GuillotineBssfSas


def pack_cutlist(panels: List[dict], sheet_w: float, sheet_h: float, kerf: float):
    total = sum(int(p.get("qty", 1)) for p in panels)
    packer = newPacker(
        mode=PackingMode.Offline,
        bin_algo=PackingBin.Global,
        pack_algo=GuillotineBssfSas,
        sort_algo=SORT_AREA,
        rotation=True,
    )
    for _ in range(max(total, 1)):
        packer.add_bin(sheet_w, sheet_h, count=1)
    for p in panels:
        for i in range(int(p.get("qty", 1))):
            packer.add_rect(
                p["length"] + kerf,
                p["width"] + kerf,
                rid=f'{p["id"]}#{i}',
            )
    packer.pack()

    sheets = {}
    for b, x, y, w, h, rid in packer.rect_list():
        sheets.setdefault(b, []).append(
            {
                "rid": rid,
                "panelId": rid.rsplit("#", 1)[0],
                "x": round(x + kerf / 2, 2),
                "y": round(y + kerf / 2, 2),
                "w": round(w - kerf, 2),
                "h": round(h - kerf, 2),
                "rotated": round(w, 2) != round(h, 2),
            }
        )
    return sheets
