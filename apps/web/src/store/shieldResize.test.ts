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
// «повёрнутая»: len∥Y, wid∥−X, thk∥Z (как p231/p239/p258 — 90° вокруг Z)
const SHIELD_ROT90 = quatFromAxisAngle(v3(0, 0, 1), 90);

const XS = [-860, -430, 0];
const YS = [223, 653, 1083];

function buildGrid() {
  const s = useScene.getState();
  const ids: string[][] = [];
  for (let i = 0; i < 3; i++) {
    ids[i] = [];
    for (let j = 0; j < 3; j++) {
      // средняя колонна (i=1) — «повёрнутые» панели, как p231/p239/p258 в модели
      const rot = i === 1 ? SHIELD_ROT90 : SHIELD_ROT;
      ids[i][j] = s.addPanel(400, 400, v3(XS[i], YS[j], 215), rot);
    }
  }
  return ids;
}

describe('Ресайз щитов (задние стенки, плашмя в вертикальной плоскости)', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('изменение ДЛИНЫ тянет полосу яруса (та же высота), включая «повёрнутые» панели', () => {
    const ids = buildGrid();
    const s = useScene.getState();
    // p: щит len∥X в колонне 0, ярусе 1 — меняем длину (X) 400→500
    useScene.getState().resizePanel(ids[0][1], 500, 400);
    const st = useScene.getState();
    expect(st.panels[ids[0][1]].actual).toEqual({ length: 500, width: 400 });
    // «повёрнутая» панель того же яруса: мировые размеры X=500, Y=400 (len/wid местами)
    expect(st.panels[ids[1][1]].actual).toEqual({ length: 400, width: 500 });
    expect(st.panels[ids[2][1]].actual).toEqual({ length: 500, width: 400 });
    // другие ярусы и колонны не тронуты
    expect(st.panels[ids[0][0]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[ids[1][0]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[ids[2][2]].actual).toEqual({ length: 400, width: 400 });
  });

  it('изменение ШИРИНЫ тянет столбец колонны (та же X)', () => {
    const ids = buildGrid();
    useScene.getState().resizePanel(ids[0][1], 400, 500);
    const st = useScene.getState();
    expect(st.panels[ids[0][1]].actual).toEqual({ length: 400, width: 500 });
    expect(st.panels[ids[0][0]].actual).toEqual({ length: 400, width: 500 });
    expect(st.panels[ids[0][2]].actual).toEqual({ length: 400, width: 500 });
    // соседние колонны не тронуты
    expect(st.panels[ids[1][1]].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels[ids[2][1]].actual).toEqual({ length: 400, width: 400 });
  });

  it('изменение ОБЕИХ осей тянет объединение яруса и колонны (крест из 5)', () => {
    const ids = buildGrid();
    useScene.getState().resizePanel(ids[0][1], 500, 500);
    const st = useScene.getState();
    const changed = Object.entries(st.panels)
      .filter(([, p]) => p.actual.length === 500 && p.actual.width === 500)
      .map(([id]) => id);
    expect(changed).toHaveLength(5);
    // ярус YS[1] целиком + колонна XS[0] целиком
    const expectId = (i: number, j: number) => expect(st.panels[ids[i][j]].actual).toEqual({ length: 500, width: 500 });
    for (const j of [0, 1, 2]) expectId(0, j);
    for (const i of [1, 2]) expectId(i, 1);
  });

  it('откат (ресайз назад) возвращает всю сетку в исходное состояние — идемпотентность', () => {
    const ids = buildGrid();
    const s = useScene.getState();
    const before = ids.map((row) => row.map((id) => ({ ...s.panels[id].position })));

    useScene.getState().resizePanel(ids[0][1], 500, 400);
    useScene.getState().resizePanel(ids[0][1], 400, 400);
    const st = useScene.getState();
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const p = st.panels[ids[i][j]] as Panel;
        expect(p.actual).toEqual({ length: 400, width: 400 });
        expect(dist(p.position, before[i][j])).toBeLessThan(1);
      }
    }
  });

  it('undo откатывает полосу целиком (одна запись)', () => {
    const ids = buildGrid();
    const s = useScene.getState();
    const pastLen = s.past.length;
    useScene.getState().resizePanel(ids[0][1], 500, 400);
    const st = useScene.getState();
    // история капится на 50 — проверяем «ровно одну запись»
    const expectedPast = pastLen >= 50 ? 50 : pastLen + 1;
    expect(st.past.length).toBe(expectedPast);
    useScene.getState().undo();
    const back = useScene.getState();
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        expect(back.panels[ids[i][j]].actual).toEqual({ length: 400, width: 400 });
      }
    }
  });

  it('модель «Стеллаж_ЗХ3_Задняя стенка»: ресайз длины p225 тянет полосу яруса 223', () => {
    const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
    const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Стеллаж_ЗХ3_Задняя стенка');
    if (!item) return; // модели может не быть в старой фикстуре
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(item as never);
    // p225: задник len∥X, ярус Y=223; p231 — «повёрнутая» (len∥Y) в том же ярусе
    useScene.getState().resizePanel('p225', 500, 400);
    const st = useScene.getState();
    expect(st.panels['p225'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p226'].actual).toEqual({ length: 500, width: 400 });
    // повёрнутая p231: мировые размеры X=500, Y=400 (её длина — Y)
    expect(st.panels['p231'].actual).toEqual({ length: 400, width: 500 });
    // другие ярусы (колонны X=-350) не тронуты
    expect(st.panels['p257'].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels['p229'].actual).toEqual({ length: 400, width: 400 });
  });

  it('модель «Стеллаж_ЗХ3_Задняя стенка»: ресайз щита НЕ перекраивает полки-опоры', () => {
    const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
    const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Стеллаж_ЗХ3_Задняя стенка');
    if (!item) return;
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(item as never);
    // p225 — задник, опоры — полки p138 (нижняя) и p143 (стенка верхнего ряда)
    useScene.getState().resizePanel('p225', 400, 500); // высота (ширина щита) 400→500
    const st = useScene.getState();
    expect(st.panels['p225'].actual).toEqual({ length: 400, width: 500 });
    // полки и стенки основной мебели не меняют размер
    for (const id of ['p138', 'p143', 'p144', 'p145', 'p148']) {
      expect(st.panels[id].actual, id).toEqual({ length: 400, width: 400 });
    }
  });

  it('модель «Стеллаж_ЗХ3_Задняя стенка»: ресайз глубины полки НЕ меняет щиты', () => {
    const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
    const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Стеллаж_ЗХ3_Задняя стенка');
    if (!item) return;
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(item as never);
    // p138 — нижняя полка (400×400): меняем глубину (ширину) 400→500
    useScene.getState().resizePanel('p138', 400, 500);
    const st = useScene.getState();
    expect(st.panels['p138'].actual).toEqual({ length: 400, width: 500 });
    // задники не меняют размер
    for (const id of ['p225', 'p226', 'p231', 'p257', 'p258', 'p239', 'p229', 'p256', 'p228']) {
      expect(st.panels[id].actual, id).toEqual({ length: 400, width: 400 });
    }
  });
});