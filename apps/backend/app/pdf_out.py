import io
import math

from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas as rl_canvas

ISO_COS = 0.866
ISO_SIN = 0.5
LIGHT = (0.45, 0.55, 0.7)
WOOD = (0.80, 0.63, 0.40)
HIGHLIGHT = (1.0, 0.82, 0.30)
GRAY = (0.76, 0.78, 0.81)
JOINT_COLOR = (0.25, 0.3, 0.4)

CORNERS = [
    (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
    (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
]
FACES = [
    (1, 2, 6, 5), (0, 3, 7, 4), (2, 3, 7, 6), (0, 1, 5, 4), (4, 5, 6, 7), (0, 1, 2, 3),
]
FACE_NORMALS = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _rot(q, v):
    u = (q[0], q[1], q[2])
    t = _cross(u, v)
    return (
        v[0] + 2 * t[0] * q[3] + 2 * (u[1] * t[2] - u[2] * t[1]),
        v[1] + 2 * t[1] * q[3] + 2 * (u[2] * t[0] - u[0] * t[2]),
        v[2] + 2 * t[2] * q[3] + 2 * (u[0] * t[1] - u[1] * t[0]),
    )


def _q(panel):
    r = panel.get("rotation", {})
    return (r.get("x", 0), r.get("y", 0), r.get("z", 0), r.get("w", 1))


def _p(panel):
    pos = panel.get("position", {})
    return (pos.get("x", 0), pos.get("y", 0), pos.get("z", 0))


def _project(x, y, z):
    return (x - y) * ISO_COS, (x + y) * ISO_SIN - z


def _panel_corners_world(panel):
    q = _q(panel)
    pos = _p(panel)
    dims = panel.get("actual", {})
    hl = dims.get("length", 0) / 2
    hw = dims.get("width", 0) / 2
    ht = panel.get("thickness", 16) / 2
    out = []
    for cx, cy, cz in CORNERS:
        # локальный кадр панели как в движке: X=длина, Y=ширина, Z=толщина
        local = (cx * hl, cy * hw, cz * ht)
        w = _rot(q, local)
        out.append((pos[0] + w[0], pos[1] + w[1], pos[2] + w[2]))
    return out


def build_steps(panels, joints):
    jlist = sorted(joints, key=lambda j: j.get("position", {}).get("y", 0))
    installed = set()
    steps = []
    for j in jlist:
        host = None
        guests = []
        slots = j.get("slots", {})
        for sid, s in slots.items():
            occ = s.get("occupiedBy")
            if not occ:
                continue
            if sid == "L" or sid == "A" or sid == "PX":
                host = occ
            else:
                guests.append(occ)
        new_panels = []
        for occ in ([host] if host else []) + guests:
            if occ and occ.get("panelId") not in installed:
                installed.add(occ["panelId"])
                new_panels.append(occ["panelId"])
        parts = ([host] if host else []) + guests
        steps.append(
            {
                "joint": j,
                "parts": parts,
                "newPanels": new_panels,
                "text": "",
            }
        )
    return steps


def _draw_panel(c, panel, color, projected_cache, depth_cache):
    corners = _panel_corners_world(panel)
    proj = [_project(*w) for w in corners]
    q = _q(panel)
    faces = []
    for fi, face in enumerate(FACES):
        n = _rot(q, FACE_NORMALS[fi])
        depth = sum(corners[face[i]][0] + corners[face[i]][1] + corners[face[i]][2] for i in range(4)) / 4
        shade = 0.45 + 0.55 * max(0.0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])
        faces.append((depth, face, shade))
    faces.sort(key=lambda f: f[0])
    for _, face, shade in faces:
        pts = [proj[i] for i in face]
        col = (min(1, color[0] * shade), min(1, color[1] * shade), min(1, color[2] * shade))
        path = c.beginPath()
        path.moveTo(*pts[0])
        for pt in pts[1:]:
            path.lineTo(*pt)
        path.close()
        c.setFillColorRGB(*col)
        c.setStrokeColorRGB(*col)
        c.setLineWidth(0.3)
        c.drawPath(path, fill=1, stroke=1)


def build_pdf(panels, joints):
    steps = build_steps(panels, joints)
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=landscape(A4))
    page_w, page_h = landscape(A4)
    c.setTitle("Инструкция по сборке")

    def draw_scene(highlight_ids, note=""):
        xs = []
        ys = []
        for panel in panels:
            corners = _panel_corners_world(panel)
            for w in corners:
                px, py = _project(*w)
                xs.append(px)
                ys.append(py)
        if not xs:
            return
        min_x, max_x = min(xs), max(xs)
        min_y, max_y = min(ys), max(ys)
        scale = min((page_w - 120) / max(max_x - min_x, 1), (page_h - 140) / max(max_y - min_y, 1))
        cx0 = page_w / 2 - (min_x + max_x) / 2 * scale
        cy0 = page_h / 2 - (min_y + max_y) / 2 * scale

        c.saveState()
        c.translate(cx0, cy0)
        c.scale(scale, scale)
        c.translate(-min_x, -min_y)

        ordered = sorted(panels, key=lambda p: -(p.get("position", {}).get("x", 0) + p.get("position", {}).get("y", 0) + p.get("position", {}).get("z", 0)))
        for panel in ordered:
            if panel.get("id") in highlight_ids:
                col = HIGHLIGHT
            else:
                col = WOOD
            _draw_panel(c, panel, col, None, None)

        for j in joints:
            pos = j.get("position", {})
            px, py = _project(pos.get("x", 0), pos.get("y", 0), pos.get("z", 0))
            c.setFillColorRGB(*JOINT_COLOR)
            c.circle(px, py, 14, fill=1, stroke=0)
        c.restoreState()

    for step in steps:
        hl = [p.get("panelId") for p in step["parts"] if p]
        draw_scene(hl)
        c.setFillColorRGB(0.06, 0.09, 0.16)
        c.setFont("Helvetica-Bold", 13)
        c.drawString(40, page_h - 40, f"Шаг {steps.index(step) + 1} из {len(steps)}")
        c.setFont("Helvetica", 10.5)
        c.drawString(40, page_h - 58, _step_text(step, panels))
        c.showPage()

    c.save()
    buf.seek(0)
    return buf.getvalue()


def _step_text(step, panels):
    j = step["joint"]
    host = step["parts"][0] if step["parts"] else None
    guests = step["parts"][1:] if len(step["parts"]) > 1 else []
    host_txt = _name(host, panels) if host else ""
    guest_txt = ", ".join(_name(g, panels) for g in guests if g)
    new_txt = ", ".join(_name({"panelId": pid}, panels) for pid in step["newPanels"])
    s = f"Установите {j.get('type')}-крепеж"
    if host_txt:
        s += f" на торец панели {host_txt}"
    if guest_txt:
        s += f", вставьте в пазы панели: {guest_txt}"
    s += "."
    if new_txt:
        s += f" Возьмите детали: {new_txt}."
    return s


def _name(occ, panels):
    if not occ:
        return ""
    for p in panels:
        if p.get("id") == occ.get("panelId"):
            return f'{p.get("id", "")} ({p.get("actual", {}).get("length", "?")}×{p.get("actual", {}).get("width", "?")} мм)'
    return occ.get("panelId", "?")
