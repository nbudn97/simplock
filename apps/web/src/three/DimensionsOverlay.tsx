import { useEffect, useRef, useState } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { viewportState } from './viewportState';
import { buildDimSpecs, worldAabb } from './dimsGeometry';
import type { DimSpec } from './dimsGeometry';

/** Габаритные размеры изделия в стиле ЕСКД (ГОСТ 2.307), поверх 3D-сцены.
 *  Оверлей рендерится ВНЕ Canvas (обычный DOM-слой над сценой), камеру и размеры
 *  берёт из viewportState, который обновляет SyncViewport внутри Canvas.
 *  Числа размерных линий кликабельны: клик → ввод нового габарита (§73),
 *  панели изделия симметрично масштабируются вдоль оси с сохранением крепежей. */
export function DimensionsOverlay() {
  const visible = useUi((s) => s.dimsVisible);
  const [specs, setSpecs] = useState<DimSpec[] | null>(null);
  const lastRef = useRef('');
  const [editing, setEditing] = useState<{ key: string; draft: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!visible) {
      if (specs !== null) setSpecs(null);
      setEditing(null);
      return;
    }
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const vs = viewportState;
      const cam = vs.camera;
      const box = cam ? worldAabb(useScene.getState().panels) : null;
      if (!box || !cam) {
        if (specs !== null) setSpecs(null);
        return;
      }
      const next = buildDimSpecs(box, cam, vs.width, vs.height);
      const key = next
        .map((d) => d.key + d.label + d.line.join(',') + d.tx.toFixed(1) + d.ty.toFixed(1))
        .join('|');
      if (key !== lastRef.current) {
        lastRef.current = key;
        setSpecs(next);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible || !specs || !specs.length) return null;

  const apply = () => {
    if (!editing) return;
    const value = Number(editing.draft);
    if (Number.isFinite(value) && value > 0) {
      useScene.getState().resizeProductAxis(editing.key as 'X' | 'Y' | 'Z', value);
    }
    setEditing(null);
  };

  const editingSpec = editing ? specs.find((d) => d.key === editing.key) ?? null : null;

  return (
    <div className="dims-overlay">
      <svg width="100%" height="100%">
        <defs>
          <marker
            id="eskd-arrow"
            viewBox="0 0 12 7"
            refX="12"
            refY="3.5"
            markerWidth="12"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L12 3.5 L0 7 z" fill="var(--dims-ink)" />
          </marker>
        </defs>
        {specs.map((d) => (
          <g key={d.key}>
            {d.ext.map((e, i) => (
              <line
                key={i}
                x1={e[0]}
                y1={e[1]}
                x2={e[2]}
                y2={e[3]}
                stroke="var(--dims-muted)"
                strokeWidth={0.75}
              />
            ))}
            {d.anchors.map((a, i) => (
              <circle key={i} cx={a[0]} cy={a[1]} r={3} fill="var(--dims-ink)" />
            ))}
            <line
              x1={d.line[0]}
              y1={d.line[1]}
              x2={d.line[2]}
              y2={d.line[3]}
              stroke="var(--dims-ink)"
              strokeWidth={1}
              markerStart="url(#eskd-arrow)"
              markerEnd="url(#eskd-arrow)"
            />
            <text
              x={0}
              y={0}
              transform={`translate(${d.tx},${d.ty}) rotate(${d.rot})`}
              textAnchor="middle"
              className="dims-label"
              data-testid={`dims-label-${d.key}`}
              style={{
                font: '600 13px Arial, sans-serif',
                fill: 'var(--dims-ink)',
                paintOrder: 'stroke',
                stroke: 'var(--dims-halo)',
                strokeWidth: 3,
                cursor: 'pointer',
              }}
              onClick={() => {
                setEditing({ key: d.key, draft: d.label });
              }}
            >
              <tspan style={{ fontSize: 11, fill: 'var(--dims-muted)' }}>{d.key}</tspan>
              <tspan dx={5}>{d.label}</tspan>
            </text>
          </g>
        ))}
      </svg>
      {editing && editingSpec && (
        <input
          ref={inputRef}
          className="dims-input"
          data-testid="dims-input"
          type="number"
          min={80}
          autoFocus
          value={editing.draft}
          style={{
            left: editingSpec.tx,
            top: editingSpec.ty,
            transform: `translate(-50%, -50%) rotate(${editingSpec.rot}deg)`,
          }}
          onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
          onBlur={apply}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              apply();
            } else if (e.key === 'Escape') {
              setEditing(null);
            }
          }}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  );
}
