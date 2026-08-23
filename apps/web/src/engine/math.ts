export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const qID = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

export const quatDot = (a: Quat, b: Quat): number => a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;

export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mulS = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const neg = (a: V3): V3 => ({ x: -a.x, y: -a.y, z: -a.z });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len = (a: V3): number => Math.hypot(a.x, a.y, a.z);
export const dist = (a: V3, b: V3): number => len(sub(a, b));
export const norm = (a: V3): V3 => {
  const l = len(a);
  return l < 1e-9 ? v3() : mulS(a, 1 / l);
};
export const lerp = (a: V3, b: V3, t: number): V3 => add(mulS(a, 1 - t), mulS(b, t));

export const X_AXIS = v3(1, 0, 0);
export const Y_AXIS = v3(0, 1, 0);
export const Z_AXIS = v3(0, 0, 1);
export const CARDINALS: V3[] = [X_AXIS, Y_AXIS, Z_AXIS];

export function quantize(d: V3): V3 {
  let best = X_AXIS;
  let m = -Infinity;
  for (const c of CARDINALS) {
    const d0 = Math.abs(dot(d, c));
    if (d0 > m) {
      m = d0;
      best = c;
    }
  }
  const s = dot(d, best) >= 0 ? 1 : -1;
  return mulS(best, s);
}

export const axisName = (a: V3): string => {
  if (Math.abs(a.x) > 0.5) return a.x > 0 ? '+X' : '-X';
  if (Math.abs(a.y) > 0.5) return a.y > 0 ? '+Y' : '-Y';
  return a.z > 0 ? '+Z' : '-Z';
};

export const isParallel = (a: V3, b: V3): boolean => Math.abs(dot(norm(a), norm(b))) > 0.98;

export const EULER_90 = [
  [v3(1, 0, 0), 90],
  [v3(0, 1, 0), 90],
  [v3(0, 0, 1), 90],
] as const;

export function quatFromAxisAngle(axis: V3, deg: number): Quat {
  const rad = (deg * Math.PI) / 180;
  const s = Math.sin(rad / 2);
  const n = norm(axis);
  return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(rad / 2) };
}

export function quatMul(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function rotateV(q: Quat, v: V3): V3 {
  const u = { x: q.x, y: q.y, z: q.z };
  const t = mulS(cross(u, v), 2);
  return add(add(v, mulS(t, q.w)), cross(u, t));
}

export function quatFromBasis(sx: V3, sy: V3, sz: V3): Quat {
  const m11 = sx.x, m21 = sx.y, m31 = sx.z;
  const m12 = sy.x, m22 = sy.y, m32 = sy.z;
  const m13 = sz.x, m23 = sz.y, m33 = sz.z;
  const trace = m11 + m22 + m33;
  let x = 0, y = 0, z = 0, w = 1;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    w = 0.25 / s;
    x = (m32 - m23) * s;
    y = (m13 - m31) * s;
    z = (m21 - m12) * s;
  } else if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
    w = (m32 - m23) / s;
    x = 0.25 * s;
    y = (m12 + m21) / s;
    z = (m13 + m31) / s;
  } else if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
    w = (m13 - m31) / s;
    x = (m12 + m21) / s;
    y = 0.25 * s;
    z = (m23 + m32) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    w = (m21 - m12) / s;
    x = (m13 + m31) / s;
    y = (m23 + m32) / s;
    z = 0.25 * s;
  }
  return { x, y, z, w };
}

export function segSegDist(
  a1: V3,
  a2: V3,
  b1: V3,
  b2: V3,
): number {
  const d1 = sub(a2, a1);
  const d2 = sub(b2, b1);
  const r = sub(a1, b1);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;
  if (a <= 1e-9 && e <= 1e-9) {
    return dist(a1, b1);
  }
  if (a <= 1e-9) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= 1e-9) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      s = denom > 1e-9 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  return dist(add(a1, mulS(d1, s)), add(b1, mulS(d2, t)));
}

export function closestPointOnSeg(p: V3, a: V3, b: V3): V3 {
  const ab = sub(b, a);
  const t = clamp01(dot(sub(p, a), ab) / Math.max(len(ab) ** 2, 1e-9));
  return add(a, mulS(ab, t));
}

export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
export const clamp = (t: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, t));
export const round1 = (x: number): number => Math.round(x * 10) / 10;
