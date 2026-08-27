# -*- coding: utf-8 -*-
"""PDF-инструкция по сборке (reportlab).

Титульный лист (габариты, спецификация деталей, изометрия изделия) +
двухколоночные страницы шагов: слева «кадр сборки» — только уже собранные к
этому шагу панели и крепежи (новые детали жёлтым, устанавливаемый крепёж
оранжевым корпусом на ребре), справа текст шага, таблица деталей, прогресс.

Проекция повторяет рабочее окно сайта: ортографическая камера из Viewport.tsx
(eye 1400,1100,-1400 → target 0,350,0, worldUp = +Y). Экранные оси — базисные
векторы камеры, глубина для painter's algorithm — вдоль направления взгляда
(дальние грани рисуются первыми). Крепежи рисуются реальными корпусами:
L 66×66×25, T 64×100×25, X 96×96×25 в локальном кадре движка (профиль XY,
выдавливание вдоль ребра по Z).

Кириллица требует TTF-шрифт: системные Segoe UI/Arial/Tahoma/DejaVu.
"""

import base64
import datetime
import io
import math
import os

from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as rl_canvas

PAGE_W, PAGE_H = landscape(A4)
MARGIN = 34

LIGHT = (0.45, 0.55, 0.7)
WOOD = (0.80, 0.63, 0.40)
INSTALLED = (0.83, 0.82, 0.86)    # уже установленные панели
JOINT_BODY = (0.33, 0.32, 0.38)   # установленные крепежи
JOINT_STEP = (0.94, 0.50, 0.10)   # новые детали шага (панели и крепежи) — #ef7f1a, цвет кадров stepFrames.ts (PANEL_HL/JOINT_STEP)
INK = (0.13, 0.13, 0.16)
MUTED = (0.42, 0.41, 0.47)

CORNERS = [
    (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
    (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
]
FACES = [
    (1, 2, 6, 5), (0, 3, 7, 4), (2, 3, 7, 6), (0, 1, 5, 4), (4, 5, 6, 7), (0, 1, 2, 3),
]

"""Габарит корпуса крепежа (локальные оси движка: X×Y профиль, Z выдавливание)
и каналы пазов по чертежам img/: (кромка, начало, конец, глубина внутрь).
Кромки: B — нижняя (y=0), T — верхняя (y=H), L — левая (x=0), R — правая (x=W).
"""
JOINT_SIZE = {"L": (66, 66, 25), "T": (64, 100, 25), "X": (96, 96, 25)}
JOINT_NOTCHES = {
    # L: паз хозяина A x∈[8,24] от кромки y=0 до упора y=35;
    #    свободный B y∈[42,58] от кромки x=0 до упора x=31
    "L": {"B": [(8, 24, 35)], "L": [(42, 58, 31)]},
    # T: два соосных x∈[8,24] (упоры y=35/y=65, зазор 30) + полка y∈[42,58]
    #    от кромки x=64 до упора x=31 (глубина 33)
    "T": {"B": [(8, 24, 35)], "T": [(8, 24, 35)], "R": [(42, 58, 64 - 31)]},
    # X: крест x∈[40,56]/y∈[40,56], четыре рукава по 33 мм от кромок
    "X": {
        "B": [(40, 56, 33)],
        "T": [(40, 56, 33)],
        "L": [(40, 56, 33)],
        "R": [(40, 56, 33)],
    },
}


# ---------------------------------------------------------------- шрифты ----

def _edge_points(side, width, height, notches):
    """Точки кромки прямоугольника против часовой стрелки с врезами каналов.

    notches — кортежи (a, b, depth): a/b — границы канала вдоль кромки,
    depth — глубина внутрь от этой кромки.
    """
    pts = []
    if side == "B":    # (0,0) -> (W,0), внутрь +Y
        pts.append((0.0, 0.0))
        for a, b, d in sorted(notches):
            pts += [(float(a), 0.0), (float(a), float(d)), (float(b), float(d)), (float(b), 0.0)]
        pts.append((float(width), 0.0))
    elif side == "R":  # (W,0) -> (W,H), внутрь -X
        pts.append((float(width), 0.0))
        for a, b, d in sorted(notches):
            pts += [
                (float(width), float(a)),
                (float(width) - d, float(a)),
                (float(width) - d, float(b)),
                (float(width), float(b)),
            ]
        pts.append((float(width), float(height)))
    elif side == "T":  # (W,H) -> (0,H), внутрь -Y, идём справа налево: сначала x=b
        pts.append((float(width), float(height)))
        for a, b, d in sorted(notches, key=lambda nb: -nb[1]):
            pts += [
                (float(b), float(height)),
                (float(b), float(height) - d),
                (float(a), float(height) - d),
                (float(a), float(height)),
            ]
        pts.append((0.0, float(height)))
    else:              # L: (0,H) -> (0,0), внутрь +X, идём сверху вниз: сначала y=b
        pts.append((0.0, float(height)))
        for a, b, d in sorted(notches, key=lambda nb: -nb[1]):
            pts += [
                (0.0, float(b)),
                (float(d), float(b)),
                (float(d), float(a)),
                (0.0, float(a)),
            ]
        pts.append((0.0, 0.0))
    return pts


def _profile_outline(jtype):
    """Замкнутый контур профиля крепежа в локальных XY: габарит минус каналы пазов."""
    w, h, _t = JOINT_SIZE[jtype]
    spec = JOINT_NOTCHES[jtype]
    out = []
    for side in ("B", "R", "T", "L"):
        out.extend(_edge_points(side, w, h, spec.get(side, [])))
    return out


def _find_cyrillic_font():
    """Пара путей (regular, bold) к TTF с кириллицей или (None, None)."""
    pairs = [
        ("segoeui.ttf", "segoeuib.ttf"),
        ("arial.ttf", "arialbd.ttf"),
        ("tahoma.ttf", "tahomabd.ttf"),
        ("calibri.ttf", "calibrib.ttf"),
        ("DejaVuSans.ttf", "DejaVuSans-Bold.ttf"),
        ("LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"),
    ]
    dirs = [
        r"C:\Windows\Fonts",
        "/usr/share/fonts/truetype/dejavu",
        "/usr/share/fonts/truetype/liberation",
        "/usr/share/fonts/TTF",
        "/usr/local/share/fonts",
        "/Library/Fonts",
    ]
    for reg_name, bold_name in pairs:
        reg_path = bold_path = None
        for d in dirs:
            r = os.path.join(d, reg_name)
            b = os.path.join(d, bold_name)
            if reg_path is None and os.path.isfile(r):
                reg_path = r
            if bold_path is None and os.path.isfile(b):
                bold_path = b
        if reg_path and bold_path:
            return reg_path, bold_path
    return None, None


_FONT_NAMES = None


def _ensure_fonts():
    """Регистрирует TTF один раз; возвращает (regular, bold) имена."""
    global _FONT_NAMES
    if _FONT_NAMES is not None:
        return _FONT_NAMES
    reg, bold = _find_cyrillic_font()
    if reg and bold:
        try:
            pdfmetrics.registerFont(TTFont("Ru", reg))
            pdfmetrics.registerFont(TTFont("Ru-Bold", bold))
            _FONT_NAMES = ("Ru", "Ru-Bold")
            return _FONT_NAMES
        except Exception:
            pass
    # без TTF кириллица в стандартных шрифтах не отрисуется, но PDF соберётся
    _FONT_NAMES = ("Helvetica", "Helvetica-Bold")
    return _FONT_NAMES


# ------------------------------------------------------------- геометрия ----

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


def _q(obj):
    r = obj.get("rotation", {})
    return (r.get("x", 0), r.get("y", 0), r.get("z", 0), r.get("w", 1))


def _p(obj):
    pos = obj.get("position", {})
    return (pos.get("x", 0), pos.get("y", 0), pos.get("z", 0))


def _norm(v):
    ln = math.sqrt(sum(c * c for c in v)) or 1.0
    return (v[0] / ln, v[1] / ln, v[2] / ln)


# Камера рабочего окна сайта (three/Viewport.tsx): позиция и цель по умолчанию.
_EYE = (1400.0, 1100.0, -1400.0)
_TARGET = (0.0, 350.0, 0.0)
CAM_F = _norm((_TARGET[0] - _EYE[0], _TARGET[1] - _EYE[1], _TARGET[2] - _EYE[2]))
# worldUp = +Y: right = normalize(f × up), up = right × f — совпадает с осями камеры three.js
CAM_R = _norm(_cross(CAM_F, (0.0, 1.0, 0.0)))
CAM_U = _cross(CAM_R, CAM_F)


def _project(x, y, z):
    """Экранные координаты точки (ортографическая проекция камеры сайта)."""
    return (
        x * CAM_R[0] + y * CAM_R[1] + z * CAM_R[2],
        x * CAM_U[0] + y * CAM_U[1] + z * CAM_U[2],
    )


def _depth(x, y, z):
    """Расстояние вдоль направления взгляда: больше = дальше от зрителя."""
    return x * CAM_F[0] + y * CAM_F[1] + z * CAM_F[2]


def _box_item(position, rotation, length, width, thickness, item_id, kind):
    return {
        "id": item_id,
        "kind": kind,
        "position": {"x": position.get("x", 0), "y": position.get("y", 0), "z": position.get("z", 0)},
        "rotation": rotation,
        "actual": {"length": length, "width": width},
        "thickness": thickness,
    }


def _panel_box(panel):
    d = panel.get("actual", {})
    return _box_item(panel.get("position", {}), panel.get("rotation", {}), d.get("length", 0), d.get("width", 0), panel.get("thickness", 16), panel.get("id"), "panel")


def _joint_solid(joint):
    """Крепёж как экструдированный профиль: контур с пазами в локальных XY,
    выдавленный на толщину корпуса вдоль локальной Z (ось ребра/паза)."""
    jtype = joint.get("type", "L")
    sx, sy, sz = JOINT_SIZE.get(jtype, (66, 66, 25))
    pos = joint.get("position", {})
    rot = joint.get("rotation", {})
    return {
        "id": joint.get("id"),
        "kind": "joint",
        "position": {"x": pos.get("x", 0), "y": pos.get("y", 0), "z": pos.get("z", 0)},
        "rotation": rot,
        # габарит для автофита страницы; контур строго внутри него
        "actual": {"length": sx, "width": sy},
        "thickness": sz,
        "outline": _profile_outline(jtype),
    }


def _corners_world(item):
    q = _q(item)
    pos = _p(item)
    hl = item["actual"].get("length", 0) / 2
    hw = item["actual"].get("width", 0) / 2
    ht = item.get("thickness", 16) / 2
    out = []
    for cx, cy, cz in CORNERS:
        local = (cx * hl, cy * hw, cz * ht)
        w = _rot(q, local)
        out.append((pos[0] + w[0], pos[1] + w[1], pos[2] + w[2]))
    return out


def _panel_corners_world(panel):
    """Совместимость со старым API тестов: углы панели в мировых координатах."""
    return _corners_world(_panel_box(panel))


def _world_dims(panels):
    """Габариты изделия по мировым осям X/Y/Z, мм."""
    if not panels:
        return (0, 0, 0)
    mn = [math.inf] * 3
    mx = [-math.inf] * 3
    for panel in panels:
        for w in _corners_world(_panel_box(panel)):
            for k in range(3):
                mn[k] = min(mn[k], w[k])
                mx[k] = max(mx[k], w[k])
    return tuple(round(mx[k] - mn[k]) for k in range(3))


class _Mapper:
    """Проекция → точки страницы: автофит бокса без переворотов осей."""

    def __init__(self, items, box_x, box_y, box_w, box_h, pad=6.0):
        pxs, pys = [], []
        for it in items:
            for w in _corners_world(it):
                # рамка строго в экранных координатах: мировые дают неверный масштаб
                pr = _project(*w)
                pxs.append(pr[0])
                pys.append(pr[1])
        self.min_px = min(pxs) if pxs else 0.0
        self.max_px = max(pxs) if pxs else 1e-6
        self.min_py = min(pys) if pys else 0.0
        self.max_py = max(pys) if pys else 1e-6
        span_x = max(self.max_px - self.min_px, 1e-6)
        span_y = max(self.max_py - self.min_py, 1e-6)
        self.k = min((box_w - pad * 2) / span_x, (box_h - pad * 2) / span_y)
        self.ox = box_x + (box_w - span_x * self.k) / 2
        self.oy = box_y + (box_h - span_y * self.k) / 2

    def __call__(self, px, py):
        return (
            self.ox + (px - self.min_px) * self.k,
            self.oy + (py - self.min_py) * self.k,
        )

    def world(self, w):
        return self(*_project(*w))


def _shade(normal):
    return 0.45 + 0.55 * max(0.0, normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2])


def _avg_depth(cw):
    return sum(_depth(*w) for w in cw) / len(cw)


def _item_center(item):
    cs = _corners_world(item)
    return tuple(sum(w[k] for w in cs) / len(cs) for k in range(3))


def _face_outward_normal(cw, center):
    """Нормаль грани из геометрии (не зависит от обхода): наружу через центр."""
    a, b, c = cw[0], cw[1], cw[len(cw) // 2]
    n = _norm(
        _cross(
            (b[0] - a[0], b[1] - a[1], b[2] - a[2]),
            (c[0] - a[0], c[1] - a[1], c[2] - a[2]),
        )
    )
    mid = (
        sum(p[0] for p in cw) / len(cw),
        sum(p[1] for p in cw) / len(cw),
        sum(p[2] for p in cw) / len(cw),
    )
    if sum(n[k] * (mid[k] - center[k]) for k in range(3)) < 0:
        n = (-n[0], -n[1], -n[2])
    return n


def _item_faces(item):
    """Грани объекта: (глубина, мировые углы грани). Бокс или экструдированный
    профиль (у профиля «outline» — контур в локальных XY, выдавливание по Z)."""
    corners = _corners_world(item)
    if "outline" not in item:
        for face in FACES:
            cw = [corners[i] for i in face]
            yield _avg_depth(cw), cw
        return

    q = _q(item)
    pos = _p(item)
    t = item.get("thickness", 25)

    def world(lx, ly, lz):
        w = _rot(q, (lx, ly, lz))
        return (pos[0] + w[0], pos[1] + w[1], pos[2] + w[2])

    front = [world(px, py, t / 2) for px, py in item["outline"]]
    back = [world(px, py, -t / 2) for px, py in item["outline"]]
    yield _avg_depth(front), front
    yield _avg_depth(back), list(reversed(back))
    n = len(front)
    for i in range(n):
        j = (i + 1) % n
        yield _avg_depth([front[i], front[j], back[j], back[i]]), [front[i], front[j], back[j], back[i]]


def _draw_items(c, items, mapper, color_of):
    """Все грани всех объектов одним списком: дальние от зрителя рисуются первыми."""
    faces = []
    for item in items:
        base = color_of(item)
        center = _item_center(item)
        for depth, cw in _item_faces(item):
            sh = _shade(_face_outward_normal(cw, center))
            col = tuple(min(1.0, base[k] * sh) for k in range(3))
            faces.append((depth, [mapper.world(w) for w in cw], col))
    faces.sort(key=lambda f: f[0], reverse=True)
    for _, pts, col in faces:
        path = c.beginPath()
        path.moveTo(*pts[0])
        for pt in pts[1:]:
            path.lineTo(*pt)
        path.close()
        c.setFillColorRGB(*col)
        c.setStrokeColorRGB(*(col[k] * 0.55 for k in range(3)))
        c.setLineWidth(0.35)
        c.drawPath(path, fill=1, stroke=1)


# ------------------------------------------------------------------ шаги ----
# Шаги сборки строит фронтенд (engine/assembly.ts, buildAssembly) и присылает
# в запросе — единственный источник алгоритма, здесь только вёрстка PDF.

def _step_scene_ids(steps, i):
    """Панели, собранные к концу шага i (накопительно, без дублей)."""
    seen = []
    for s in steps[: i + 1]:
        for pid in s["newPanels"]:
            if pid not in seen:
                seen.append(pid)
    return seen


def _panel_label(pid, panels):
    for p in panels:
        if p.get("id") == pid:
            d = p.get("actual", {})
            return f"{pid} ({d.get('length', '?')}×{d.get('width', '?')})"
    return pid or "?"


# ------------------------------------------------------------------- PDF ----

PDF_LABELS_RU = {
    "title": "Инструкция по сборке",
    "subtitle": "SIMPLOCK · конструктор модульной мебели · {today}",
    "page": "стр. {n} / {total}",
    "dims": "Габариты изделия",
    "dimsSize": "Ш × Г × В: {w} × {d} × {h} мм",
    "contents": "Состав",
    "contentsLine": "панелей: {panels} · крепежей: {joints} (L: {l}, T: {t}, X: {x})",
    "spec": "Спецификация панелей",
    "size": "Размер, мм",
    "qty": "Кол-во",
    "ids": "ID панелей",
    "noPanels": "В изделии нет панелей",
    "newParts": "новые детали шага",
    "installed": "установлены ранее",
    "stepOf": "Шаг {n} из {total}",
    "stepParts": "Детали этого шага",
    "andMore": " и ещё {n}",
}

PDF_LABELS_EN = {
    "title": "Assembly instructions",
    "subtitle": "SIMPLOCK · modular furniture constructor · {today}",
    "page": "p. {n} / {total}",
    "dims": "Product dimensions",
    "dimsSize": "W × D × H: {w} × {d} × {h} mm",
    "contents": "Contents",
    "contentsLine": "panels: {panels} · fasteners: {joints} (L: {l}, T: {t}, X: {x})",
    "spec": "Panel specification",
    "size": "Size, mm",
    "qty": "Qty",
    "ids": "Panel IDs",
    "noPanels": "No panels in the product",
    "newParts": "new parts of the step",
    "installed": "installed earlier",
    "stepOf": "Step {n} of {total}",
    "stepParts": "Parts of this step",
    "andMore": " and {n} more",
}


def _pdf_label(lang, key, **params):
    d = PDF_LABELS_EN if lang == "en" else PDF_LABELS_RU
    return d[key].format(**params)


def _wrap(text, font, size, max_w):
    lines, cur = [], ""
    for word in text.split():
        trial = word if not cur else f"{cur} {word}"
        if pdfmetrics.stringWidth(trial, font, size) <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def _ids_summary(ids, font, size, max_w, lang="ru"):
    """ID через запятую, пока влезают в ширину; остаток — «и ещё N» (без
    обрезки посередине идентификатора)."""
    joined = ", ".join(ids)
    if pdfmetrics.stringWidth(joined, font, size) <= max_w:
        return joined
    shown = []
    for pid in ids:
        candidate = shown + [pid]
        remaining = len(ids) - len(candidate)
        tail = _pdf_label(lang, "andMore", n=remaining) if remaining else ""
        if pdfmetrics.stringWidth(", ".join(candidate) + tail, font, size) <= max_w:
            shown = candidate
        else:
            break
    if not shown:
        shown = [ids[0]]
    remaining = len(ids) - len(shown)
    tail = _pdf_label(lang, "andMore", n=remaining) if remaining else ""
    return ", ".join(shown) + tail


def _text(c, x, y, s, font, size, color=INK):
    c.setFont(font, size)
    c.setFillColorRGB(*color)
    c.drawString(x, y, s)


def _swatch(c, x, y, size, color, label, font):
    c.setFillColorRGB(*color)
    c.setStrokeColorRGB(0.3, 0.3, 0.33)
    c.setLineWidth(0.5)
    c.rect(x, y - size, size, size, fill=1, stroke=1)
    _text(c, x + size + 6, y - size + 2.5, label, font, 9.5, MUTED)


def _footer(c, page_no, total, font, lang="ru"):
    c.setStrokeColorRGB(0.85, 0.85, 0.88)
    c.setLineWidth(0.6)
    c.line(MARGIN, MARGIN - 8, PAGE_W - MARGIN, MARGIN - 8)
    _text(c, MARGIN, MARGIN - 22, f"{_pdf_label(lang, 'title')} — SIMPLOCK, {_pdf_label(lang, 'subtitle', today='')}", font, 9, MUTED)
    c.drawRightString(PAGE_W - MARGIN, MARGIN - 22, _pdf_label(lang, "page", n=page_no, total=total))


def build_pdf(panels, joints, steps, frames=None, lang="ru"):
    """steps — шаги сборки в формате AssemblyStep (engine/assembly.ts),
    построены фронтендом и присланы как есть."""
    font, font_b = _ensure_fonts()
    total_pages = len(steps) + 1
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=landscape(A4))
    c.setTitle(_pdf_label(lang, "title"))

    def frame_image(k):
        """ImageReader кадра k (base64-JPEG) или None вне диапазона."""
        if not frames or k < 0 or k >= len(frames):
            return None
        try:
            return ImageReader(io.BytesIO(base64.b64decode(frames[k])))
        except Exception:
            return None

    dims = _world_dims(panels)
    today = datetime.date.today().strftime("%d.%m.%Y")

    unique = {}
    for p in panels:
        d = p.get("actual", {})
        key = (round(d.get("length", 0)), round(d.get("width", 0)))
        unique.setdefault(key, []).append(p.get("id"))
    jc = {"L": 0, "T": 0, "X": 0}
    for j in joints:
        t = j.get("type")
        if t in jc:
            jc[t] += 1

    # ------------------------------------------------------------ титул ----
    _text(c, MARGIN, PAGE_H - 64, _pdf_label(lang, "title"), font_b, 24)
    _text(c, MARGIN, PAGE_H - 84, _pdf_label(lang, "subtitle", today=today), font, 11, MUTED)
    c.setStrokeColorRGB(1.0, 0.62, 0.10)
    c.setLineWidth(3)
    c.line(MARGIN, PAGE_H - 96, MARGIN + 120, PAGE_H - 96)

    info_x = MARGIN
    info_y = PAGE_H - 140
    _text(c, info_x, info_y, _pdf_label(lang, "dims"), font_b, 12.5)
    _text(c, info_x, info_y - 17, _pdf_label(lang, "dimsSize", w=dims[0], d=dims[1], h=dims[2]), font, 11)
    _text(c, info_x, info_y - 44, _pdf_label(lang, "contents"), font_b, 12.5)
    _text(
        c, info_x, info_y - 61,
        _pdf_label(lang, "contentsLine", panels=len(panels), joints=len(joints), l=jc['L'], t=jc['T'], x=jc['X']),
        font, 11,
    )

    spec_y = info_y - 92
    _text(c, info_x, spec_y, _pdf_label(lang, "spec"), font_b, 12.5)
    row_y = spec_y - 20
    if unique:
        _text(c, info_x + 6, row_y, _pdf_label(lang, "size"), font_b, 10, MUTED)
        _text(c, info_x + 150, row_y, _pdf_label(lang, "qty"), font_b, 10, MUTED)
        _text(c, info_x + 230, row_y, _pdf_label(lang, "ids"), font_b, 10, MUTED)
        row_y -= 16
        c.setStrokeColorRGB(0.87, 0.87, 0.9)
        c.setLineWidth(0.5)
        for (ln, wd), ids in sorted(unique.items(), key=lambda kv: (-kv[0][0] * kv[0][1], kv[0])):
            _text(c, info_x + 6, row_y, f"{ln} × {wd}", font, 10.5)
            _text(c, info_x + 150, row_y, str(len(ids)), font, 10.5)
            _text(c, info_x + 230, row_y, _ids_summary(ids, font, 10.5, 196, lang), font, 10.5)
            c.line(info_x, row_y - 5, info_x + 430, row_y - 5)
            row_y -= 17
    else:
        _text(c, info_x + 6, row_y, _pdf_label(lang, "noPanels"), font, 10.5, MUTED)

    hint_y = MARGIN + 46
    _swatch(c, info_x, hint_y, 10, JOINT_STEP, _pdf_label(lang, "newParts"), font)
    _swatch(c, info_x, hint_y - 18, 10, INSTALLED, _pdf_label(lang, "installed"), font)

    # изометрия изделия целиком справа: реальный кадр (если есть) или вектор
    cover = frame_image(0)
    if cover:
        c.drawImage(
            cover,
            PAGE_W * 0.52, MARGIN + 30, PAGE_W * 0.46, PAGE_H - 170,
            preserveAspectRatio=True,
            anchor="c",
        )
    elif panels:
        items = [_panel_box(p) for p in panels] + [_joint_solid(j) for j in joints]
        mapper = _Mapper(items, PAGE_W * 0.52, MARGIN + 30, PAGE_W * 0.46, PAGE_H - 170)
        _draw_items(c, items, mapper, lambda it: JOINT_BODY if it["kind"] == "joint" else WOOD)

    _footer(c, 1, total_pages, font, lang)
    c.showPage()

    # ------------------------------------------------------------- шаги ----
    scene_box = (MARGIN, MARGIN + 26, PAGE_W * 0.54, PAGE_H - 130)
    right_x = MARGIN + scene_box[2] + 24
    right_w = PAGE_W - right_x - MARGIN

    panels_by_id = {p.get("id"): p for p in panels}
    joints_by_id = {j.get("id"): j for j in joints}

    for idx, step in enumerate(steps):
        # кадр реальной 3D-модели (если прислали) — иначе векторная подсборка
        img = frame_image(idx + 1)
        if img:
            c.drawImage(
                img,
                scene_box[0], scene_box[1], scene_box[2], scene_box[3],
                preserveAspectRatio=True,
                anchor="c",
            )
        else:
            # накопительная сцена: всё, что собрано к концу этого шага
            placed_ids = _step_scene_ids(steps, idx)
            placed_panels = [_panel_box(panels_by_id[pid]) for pid in placed_ids if pid in panels_by_id]
            new_panels = set(step["newPanels"])
            orange_joints = set(step["newJoints"])
            placed_joint_ids = [jid for st in steps[: idx + 1] for jid in st["newJoints"]]
            placed_joints = [_joint_solid(joints_by_id[jid]) for jid in dict.fromkeys(placed_joint_ids) if jid in joints_by_id]

            def color_of(it):
                if it["kind"] == "joint":
                    return JOINT_STEP if it["id"] in orange_joints else JOINT_BODY
                return JOINT_STEP if it["id"] in new_panels else INSTALLED

            scene_items = placed_panels + placed_joints
            if scene_items:
                mapper = _Mapper(scene_items, *scene_box)
                _draw_items(c, scene_items, mapper, color_of)

        # правая колонка
        ty = PAGE_H - 70
        _text(c, right_x, ty, _pdf_label(lang, "stepOf", n=idx + 1, total=len(steps)), font_b, 17)
        c.setStrokeColorRGB(1.0, 0.62, 0.10)
        c.setLineWidth(2.5)
        c.line(right_x, ty - 8, right_x + 64, ty - 8)

        ty -= 30
        for line in _wrap(step["text"], font, 11, right_w):
            _text(c, right_x, ty, line, font, 11)
            ty -= 15.5

        if step["newPanels"]:
            ty -= 12
            _text(c, right_x, ty, _pdf_label(lang, "stepParts"), font_b, 12)
            ty -= 18
            for pid in step["newPanels"]:
                p = panels_by_id.get(pid)
                size_txt = f"{p['actual'].get('length', '?')}×{p['actual'].get('width', '?')}" if p else "?"
                _text(c, right_x, ty, f"• {_panel_label(pid, panels)}", font, 10.5)
                _text(c, right_x + 230, ty, size_txt, font, 10.5, MUTED)
                ty -= 15.5

        ty -= 14
        _swatch(c, right_x, ty, 10, JOINT_STEP, _pdf_label(lang, "newParts"), font)
        _swatch(c, right_x + 160, ty, 10, INSTALLED, _pdf_label(lang, "installed"), font)

        # прогресс
        bar_y = MARGIN + 8
        seg_w = min(14.0, (right_w - len(steps) * 3) / max(len(steps), 1))
        for i in range(len(steps)):
            c.setFillColorRGB(*(1.0, 0.62, 0.10) if i <= idx else (0.88, 0.88, 0.91))
            c.rect(right_x + i * (seg_w + 3), bar_y, seg_w, 4, fill=1, stroke=0)

        _footer(c, idx + 2, total_pages, font, lang)
        c.showPage()

    c.save()
    buf.seek(0)
    return buf.getvalue()
