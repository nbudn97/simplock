import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { v3, quatFromBasis, quatFromAxisAngle, dist } from '../engine/math';
import type { Panel } from '../engine/types';

// щит: панель плашмя в вертикальной плоскости (thk∥Z), как задняя стенка
const UP = v3(0, 1, 0);
const FRONT = v3(1, 0, 0);
const BACK = v3(0, 0, 1);
const SHIELD_ROT = quatFromBasis(FRONT, UP, BACK); // len∥X, wid∥Y, thk∥Z
const SHIELD_ROT90 = quatFromAxisAngle(v3(0, 0, 1), 90); // «повёрнутая»: len∥Y, wid∥−X
const SHELF_ROT = quatFromAxisAngle(v3(1, 0, 0), 90); // горизонтальная полка
const WALL_ROT = quatFromBasis(UP, BACK, FRONT); // вертикальная стенка (len∥Y, wid∥Z)

const XS = [-860, -430, 0];
const YS = [223, 653, 1083];

/** Сетка щитов 3×3 + полки в столбцах + стенки в ярусах (без крепежей — только размеры). */
function buildGrid() {
  const s = useScene.getState();
  const ids: string[][] = [];
  for (let i = 0; i < 3; i++) {
    ids[i] = [];
    for (let j = 0; j < 3; j++) {
      const rot = i === 1 ? SHIELD_ROT90 : SHIELD_ROT;
      ids[i][j] = s.addPanel(400, 400, v3(XS[i], YS[j], 215), rot);
    }
  }
  const shelves: string[][] = [];
  for (let i = 0; i < 3; i++) {
    shelves[i] = [];
    for (let k = 0; k < 2; k++) {
      shelves[i][k] = s.addPanel(400, 400, v3(XS[i], 8 + k * 430, 0), SHELF_ROT);
    }
  }
  const walls: string[][] = [];
  for (let j = 0; j < 3; j++) {
    walls[j] = [];
    for (let k = 0; k < 2; k++) {
      walls[j][k] = s.addPanel(400, 400, v3(XS[k] + 170, YS[j], 0), WALL_ROT);
    }
  }
  return { ids, shelves, walls };
}

describe('Ресайз по мировым осям (задние стенки/щиты, полки, стенки)', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('изменение ДЛИНЫ щита тянет СТОЛБЕЦ: щиты колонны + полки столбца', () => {
    const { ids, shelves, walls } = buildGrid();
    useScene.getState().resizePanel(ids[0][1], 500, 400); // длина (X) 400→500
    const st = useScene.getState();
    // щиты колонны X=XS[0]
    expect(st.panels[ids[0][1]].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[ids[0][0]].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[ids[0][2]].actual).toEqual({ length: 500, width: 400 });
    // полки столбца — длина 500
    expect(st.panels[shelves[0][0]].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[shelves[0][1]].actual).toEqual({ length: 500, width: 400 });
    // другие столбцы и стенки не тронуты
    expect(st.panels[ids[1][1]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[ids[2][1]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[shelves[1][0]].actual).toEqual({ length: 400, width: 400 });
    for (const w of walls.flat()) expect(st.panels[w].actual).toEqual({ length: 400, width: 400 });
  });

  it('изменение ШИРИНЫ щита тянет СТРОКУ: щиты строки + стенки яруса (стенки меняют длину)', () => {
    const { ids, shelves, walls } = buildGrid();
    useScene.getState().resizePanel(ids[0][1], 400, 500); // ширина (Y) 400→500
    const st = useScene.getState();
    // щиты строки Y=YS[1]
    expect(st.panels[ids[0][1]].actual).toEqual({ length: 400, width: 500 });
    // «повёрнутая» панель (len∥Y): её Y-размер — длина
    expect(st.panels[ids[1][1]].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[ids[2][1]].actual).toEqual({ length: 400, width: 500 });
    // стенки яруса — длина (высота) 500
    for (const w of walls[1]) expect(st.panels[w].actual).toEqual({ length: 500, width: 400 });
    // полки и другие строки не тронуты
    for (const sh of shelves.flat()) expect(st.panels[sh].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[ids[0][0]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[ids[0][2]].actual).toEqual({ length: 400, width: 400 });
    for (const w of [walls[0][0], walls[2][0]]) expect(st.panels[w].actual).toEqual({ length: 400, width: 400 });
  });

  it('изменение ОБЕИХ осей тянет объединение X-столбца и Y-строки', () => {
    const { ids, shelves, walls } = buildGrid();
    useScene.getState().resizePanel(ids[0][1], 500, 500);
    const st = useScene.getState();
    // X-столбец меняет X-размер, Y-строка — Y-размер; пересечение (0,1) — оба
    const expected: Record<string, { length: number; width: number }> = {
      [ids[0][0]]: { length: 500, width: 400 },
      [ids[0][1]]: { length: 500, width: 500 },
      [ids[0][2]]: { length: 500, width: 400 },
      [ids[1][1]]: { length: 500, width: 400 }, // «повёрнутая» в строке: Y-размер = длина
      [ids[2][1]]: { length: 400, width: 500 },
    };
    for (const i of [0, 1, 2]) {
      for (const j of [0, 1, 2]) {
        const id = ids[i][j];
        expect(st.panels[id].actual, `щит ${i},${j}`).toEqual(expected[id] ?? { length: 400, width: 400 });
      }
    }
    for (const sh of shelves[0]) expect(st.panels[sh].actual).toEqual({ length: 500, width: 400 });
    for (const w of walls[1]) expect(st.panels[w].actual).toEqual({ length: 500, width: 400 });
  });

  it('симметрия: ресайз ДЛИНЫ полки тянет щиты её столбца и полки столбца', () => {
    const { ids, shelves } = buildGrid();
    useScene.getState().resizePanel(shelves[0][0], 500, 400);
    const st = useScene.getState();
    expect(st.panels[shelves[0][0]].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[shelves[0][1]].actual).toEqual({ length: 500, width: 400 });
    for (const i of [0, 1, 2]) expect(st.panels[ids[0][i]].actual).toEqual({ length: 500, width: 400 });
    // другие столбцы не тронуты
    expect(st.panels[ids[1][1]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[shelves[1][0]].actual).toEqual({ length: 400, width: 400 });
  });

  it('симметрия: ресайз ДЛИНЫ стенки тянет щиты её строки и стенки яруса', () => {
    const { ids, walls } = buildGrid();
    useScene.getState().resizePanel(walls[1][0], 500, 400);
    const st = useScene.getState();
    expect(st.panels[walls[1][0]].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[walls[1][1]].actual).toEqual({ length: 500, width: 400 });
    // щиты строки: Y-размер 500 (у «повёрнутой» — длина)
    expect(st.panels[ids[0][1]].actual).toEqual({ length: 400, width: 500 });
    expect(st.panels[ids[1][1]].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[ids[2][1]].actual).toEqual({ length: 400, width: 500 });
    // другие ярусы не тронуты
    expect(st.panels[walls[0][0]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[ids[1][0]].actual).toEqual({ length: 400, width: 400 });
  });

  it('ресайз ГЛУБИНЫ полки не тянет щиты (только полки секции)', () => {
    const { ids, shelves } = buildGrid();
    useScene.getState().resizePanel(shelves[0][0], 400, 500); // глубина (Z) 400→500
    const st = useScene.getState();
    expect(st.panels[shelves[0][0]].actual).toEqual({ length: 400, width: 500 });
    expect(st.panels[shelves[0][1]].actual).toEqual({ length: 400, width: 500 });
    for (const i of [0, 1, 2]) {
      for (const j of [0, 1, 2]) {
        expect(st.panels[ids[i][j]].actual, `щит ${i},${j}`).toEqual({ length: 400, width: 400 });
      }
    }
  });

  it('откат (ресайз назад) возвращает всю сетку в исходное состояние — идемпотентность', () => {
    const { ids, shelves, walls } = buildGrid();
    const s = useScene.getState();
    const before = [...ids.flat(), ...shelves.flat(), ...walls.flat()].map((id) => ({ id, pos: { ...s.panels[id].position } }));

    useScene.getState().resizePanel(ids[0][1], 500, 500);
    useScene.getState().resizePanel(ids[0][1], 400, 400);
    const st = useScene.getState();
    for (const b of before) {
      const p = st.panels[b.id] as Panel;
      expect(p.actual).toEqual({ length: 400, width: 400 });
      expect(dist(p.position, b.pos)).toBeLessThan(1);
    }
  });

  it('undo откатывает секцию целиком (одна запись)', () => {
    const { ids, shelves } = buildGrid();
    const s = useScene.getState();
    const pastLen = s.past.length;
    useScene.getState().resizePanel(ids[0][1], 500, 400);
    const st = useScene.getState();
    const expectedPast = pastLen >= 50 ? 50 : pastLen + 1;
    expect(st.past.length).toBe(expectedPast);
    useScene.getState().undo();
    const back = useScene.getState();
    for (const id of [ids[0][1], ids[0][0], ids[0][2], shelves[0][0], shelves[0][1]]) {
      expect(back.panels[id].actual).toEqual({ length: 400, width: 400 });
    }
  });

  it('модель «Стеллаж_3х3_ЗС2»: длина p225 тянет столбец X=-350 (щиты + полки)', () => {
    const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
    const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Стеллаж_3х3_ЗС2');
    if (!item) return;
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(item as never);
    useScene.getState().resizePanel('p225', 500, 400);
    const st = useScene.getState();
    // столбец X=-350: щиты p225/p257/p229
    expect(st.panels['p225'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p257'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p229'].actual).toEqual({ length: 500, width: 400 });
    // полки столбца: p138/p165/p175/p181
    for (const id of ['p138', 'p165', 'p175', 'p181']) {
      expect(st.panels[id].actual, id).toEqual({ length: 500, width: 400 });
    }
    // соседний столбец щитов и стенки не тронуты
    expect(st.panels['p226'].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels['p256'].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels['p143'].actual).toEqual({ length: 400, width: 400 });
  });

  it('модель «Стеллаж_3х3_ЗС2»: ширина p225 тянет строку Y=223 (щиты + стенки)', () => {
    const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
    const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Стеллаж_3х3_ЗС2');
    if (!item) return;
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(item as never);
    useScene.getState().resizePanel('p225', 400, 500); // ширина (Y) 400→500
    const st = useScene.getState();
    // щиты строки Y=223: p225/p226 — ширина 500
    expect(st.panels['p225'].actual).toEqual({ length: 400, width: 500 });
    expect(st.panels['p226'].actual).toEqual({ length: 400, width: 500 });
    // стенки яруса 223 — длина (высота) 500
    for (const id of ['p143', 'p145', 'p149', 'p152']) {
      expect(st.panels[id].actual, id).toEqual({ length: 500, width: 400 });
    }
    // полки и другие строки не тронуты
    expect(st.panels['p138'].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels['p257'].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels['p229'].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels['p160'].actual).toEqual({ length: 400, width: 400 });
  });

  it('модель «Стеллаж_3х3_ЗС2»: щит нижнего яруса встаёт на упор полки, вышестоящие панели +100', () => {
    const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
    const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Стеллаж_3х3_ЗС2');
    if (!item) return;
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(item as never);
    const before = Object.fromEntries(Object.entries(useScene.getState().panels).map(([id, p]) => [id, p.position.y]));
    useScene.getState().resizePanel('p225', 400, 500);
    const st = useScene.getState();
    // щит 400×500: низ на упоре полки y=23 (центр 273), верх 523 — не «уходит вниз»
    expect(st.panels['p225'].position.y).toBeCloseTo(273, 1);
    expect(st.panels['p225'].position.y - st.panels['p225'].actual.width / 2).toBeCloseTo(23, 1);
    expect(st.panels['p226'].position.y).toBeCloseTo(273, 1);
    // стенки нижнего яруса: низ на упоре полок
    for (const id of ['p143', 'p145', 'p149', 'p152']) {
      expect(st.panels[id].position.y - st.panels[id].actual.length / 2).toBeCloseTo(23, 1);
    }
    // вышестоящие панели смещаются ровно на +100
    for (const id of ['p165', 'p161', 'p159', 'p160', 'p162', 'p166', 'p191', 'p257', 'p256', 'p175', 'p173', 'p174', 'p228', 'p229']) {
      expect(st.panels[id].position.y - before[id], id).toBeCloseTo(100, 0);
    }
    // нижние полки неподвижны
    for (const id of ['p138', 'p144', 'p148']) {
      expect(st.panels[id].position.y - before[id], id).toBeCloseTo(0, 1);
      expect(st.panels[id].actual, id).toEqual({ length: 400, width: 400 });
    }
    // откат возвращает всё
    useScene.getState().resizePanel('p225', 400, 400);
    const back = useScene.getState();
    expect(back.panels['p225'].position.y).toBeCloseTo(223, 1);
    for (const id of ['p165', 'p160', 'p175', 'p174']) {
      expect(back.panels[id].position.y - before[id], id).toBeCloseTo(0, 1);
    }
  });

  it('модель «Стеллаж_3х3_ЗС2»: длина стенки p143 даёт ту же согласованную геометрию', () => {
    const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
    const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Стеллаж_3х3_ЗС2');
    if (!item) return;
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(item as never);
    const before = Object.fromEntries(Object.entries(useScene.getState().panels).map(([id, p]) => [id, p.position.y]));
    useScene.getState().resizePanel('p143', 500, 400); // длина стенки (Y) 400→500
    const st = useScene.getState();
    expect(st.panels['p143'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p225'].actual).toEqual({ length: 400, width: 500 });
    // щит и стенки нижнего яруса стоят низом на упоре полки
    expect(st.panels['p225'].position.y - st.panels['p225'].actual.width / 2).toBeCloseTo(23, 1);
    for (const id of ['p143', 'p145', 'p149', 'p152']) {
      expect(st.panels[id].position.y - st.panels[id].actual.length / 2, id).toBeCloseTo(23, 1);
    }
    // вышестоящие панели +100, нижние полки неподвижны
    for (const id of ['p165', 'p160', 'p257', 'p175', 'p174']) {
      expect(st.panels[id].position.y - before[id], id).toBeCloseTo(100, 0);
    }
    for (const id of ['p138', 'p144', 'p148']) {
      expect(st.panels[id].position.y - before[id], id).toBeCloseTo(0, 1);
    }
  });
});