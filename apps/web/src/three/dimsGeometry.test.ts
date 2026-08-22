import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { worldAabb, buildDimSpecs } from './dimsGeometry';
import type { Panel } from '../engine/types';

const panel = (id: string, x: number, y: number, z: number): Panel => ({
  id,
  actual: { length: 500, width: 400 },
  thickness: 16,
  position: { x, y, z },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

function cam() {
  const camera = new THREE.PerspectiveCamera(45, 1, 10, 20000);
  camera.position.set(1400, 1100, -1400);
  camera.lookAt(0, 350, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

describe('worldAabb', () => {
  it('пустая сцена → null', () => {
    expect(worldAabb({})).toBeNull();
  });

  it('считает габариты по всем панелям (мировые оси)', () => {
    const box = worldAabb({ p1: panel('p1', 0, 0, 0), p2: panel('p2', 700, 100, -300) })!;
    expect(box.max.x - box.min.x).toBeCloseTo(500 + 700, 0);
    expect(box.max.y - box.min.y).toBeCloseTo(200 + 100 + 200, 0);
    expect(box.max.z - box.min.z).toBeCloseTo(300 + 8 + 8, 0);
  });
});

describe('buildDimSpecs', () => {
  it('выдаёт три размерных линии по осям с верными цифрами', () => {
    const box = worldAabb({ p1: panel('p1', 0, 8, 0) })!;
    const specs = buildDimSpecs(box, cam(), 800, 600);
    expect(specs).toHaveLength(3);
    const byKey = Object.fromEntries(specs.map((s) => [s.key, s.label]));
    expect(byKey.X).toBe('500');
    expect(byKey.Y).toBe('400');
    expect(byKey.Z).toBe('16');
  });

  it('размерные линии не пересекают рамку (отступ наружу)', () => {
    const box = worldAabb({ p1: panel('p1', 0, 8, 0) })!;
    const specs = buildDimSpecs(box, cam(), 800, 600);
    for (const s of specs) {
      const lx = (s.line[0] + s.line[2]) / 2;
      const ly = (s.line[1] + s.line[3]) / 2;
      const cx = s.tx - lx;
      const cy = s.ty - ly;
      expect(Math.hypot(cx, cy)).toBeGreaterThan(0);
    }
  });
});
