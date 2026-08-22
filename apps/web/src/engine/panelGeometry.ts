import type { Panel, V3, EdgeKey } from './types';
import { add, closestPointOnSeg, dist, dot, mulS, rotateV, v3, quantize, isParallel } from './math';

export interface EdgeGeom {
  index: 0 | 1 | 2 | 3;
  start: V3;
  end: V3;
  mid: V3;
  length: number;
  axis: V3;
  slideDir: V3;
  isEnd: boolean;
}

export const panelAxes = (p: Panel) => ({
  len: rotateV(p.rotation, v3(1, 0, 0)),
  wid: rotateV(p.rotation, v3(0, 1, 0)),
  thk: rotateV(p.rotation, v3(0, 0, 1)),
});

export function edgeKey(panelId: string, edge: number): EdgeKey {
  return `${panelId}:e${edge as 0 | 1 | 2 | 3}`;
}

/** Точка q внутри бокса панели (OBB по локальным осям) с допуском tol (мм). */
export function panelContains(p: Panel, q: V3, tol = 1): boolean {
  const ax = panelAxes(p);
  const d = { x: q.x - p.position.x, y: q.y - p.position.y, z: q.z - p.position.z };
  return (
    Math.abs(dot(d, ax.len)) <= p.actual.length / 2 + tol &&
    Math.abs(dot(d, ax.wid)) <= p.actual.width / 2 + tol &&
    Math.abs(dot(d, ax.thk)) <= p.thickness / 2 + tol
  );
}

/** Ребро панели, ближайшее к точке q (установка крепежа кликом по ребру). */
export function nearestEdge(p: Panel, q: V3): EdgeGeom {
  let best: EdgeGeom | null = null;
  let bestD = Infinity;
  for (const eg of panelEdges(p)) {
    const d = dist(q, closestPointOnSeg(q, eg.start, eg.end));
    if (d < bestD) {
      bestD = d;
      best = eg;
    }
  }
  return best!;
}

/** Панели одной мировой ориентации (оси длины/ширины совпадают с учётом знака;
 *  поворот на 180° — та же ориентация). Используется для группового ресайза. */
export function sameOrientation(p: Panel, q: Panel): boolean {
  const a = panelAxes(p);
  const b = panelAxes(q);
  return (
    isParallel(quantize(a.len), quantize(b.len)) && isParallel(quantize(a.wid), quantize(b.wid))
  );
}

export function edgeEndPoint(p: Panel, edge: number): V3 {
  const { len, wid } = panelAxes(p);
  switch (edge) {
    case 0: return add(p.position, mulS(wid, -p.actual.width / 2));
    case 1: return add(p.position, mulS(len, p.actual.length / 2));
    case 2: return add(p.position, mulS(wid, p.actual.width / 2));
    case 3: return add(p.position, mulS(len, -p.actual.length / 2));
    default: return p.position;
  }
}

export function panelEdges(p: Panel): EdgeGeom[] {
  const { len, wid } = panelAxes(p);
  const hl = p.actual.length / 2;
  const hw = p.actual.width / 2;
  const c = p.position;
  const P = (dx: number, dy: number) => add(add(c, mulS(len, dx)), mulS(wid, dy));

  const mk = (
    index: 0 | 1 | 2 | 3,
    a: V3,
    b: V3,
    axis: V3,
    slide: V3,
    isEnd: boolean,
  ): EdgeGeom => ({
    index,
    start: a,
    end: b,
    mid: mulS(add(a, b), 0.5),
    length: Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z),
    axis,
    slideDir: slide,
    isEnd,
  });

  return [
    mk(0, P(-hl, -hw), P(hl, -hw), len, mulS(wid, -1), false),
    mk(1, P(hl, -hw), P(hl, hw), wid, len, true),
    mk(2, P(hl, hw), P(-hl, hw), mulS(len, -1), wid, false),
    mk(3, P(-hl, hw), P(-hl, -hw), mulS(wid, -1), mulS(len, -1), true),
  ];
}
