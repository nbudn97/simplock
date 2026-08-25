import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Grid } from '@react-three/drei';
import { useRef } from 'react';
import type * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { PanelInstances } from './PanelInstances';
import { JointInstances } from './JointInstances';
import { SnapPreview } from './SnapPreview';
import { PlacePreview } from './PlacePreview';
import { SlotMarkers } from './SlotMarkers';
import { DimensionsOverlay } from './DimensionsOverlay';
import { AssemblyPanel } from '../ui/AssemblyPanel';
import { viewportState, requestCamera } from './viewportState';
import { cameraPose } from './cameraCommands';
import { isDragging } from './dragController';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';

function LiveState() {
  const state = useThree();
  useFrame(() => {
    viewportState.camera = state.camera;
    viewportState.width = state.size.width;
    viewportState.height = state.size.height;
    viewportState.gl = state.gl;
    viewportState.scene = state.scene;
    if (import.meta.env.DEV) {
      (window as unknown as { __three?: unknown }).__three = state;
    }
  });
  return null;
}

function Controls() {
  const ref = useRef<OrbitControlsImpl>(null);
  const lastSeq = useRef(0);
  const { camera, size } = useThree();
  useFrame(() => {
    const c = ref.current;
    if (!c) return;
    c.enabled = !isDragging();
    // команды камеры из UI (пресеты вида / «Показать всё»)
    const cmd = viewportState.command;
    if (cmd && cmd.seq !== lastSeq.current) {
      lastSeq.current = cmd.seq;
      try {
        const fov = (camera as THREE.PerspectiveCamera).fov ?? 45;
        const aspect = size.width / Math.max(size.height, 1);
        const pose = cameraPose(cmd, useScene.getState().panels, fov, aspect);
        camera.position.copy(pose.position);
        c.target.copy(pose.target);
        c.update();
      } catch (err) {
        console.error('camera command failed', err);
      }
    }
  });
  return (
    <OrbitControls
      ref={ref}
      makeDefault
      enableDamping
      dampingFactor={0.12}
      target={[0, 350, 0]}
      minDistance={200}
      maxDistance={6000}
      maxPolarAngle={Math.PI * 0.55}
    />
  );
}

export function Viewport() {
  const selection = useScene((s) => s.selection);
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const hovered = useScene((s) => s.hovered);
  const placeMode = useUi((s) => s.placeMode);
  const productMode = useUi((s) => s.productMode);
  const explode = useUi((s) => s.explode);
  const setExplode = useUi((s) => s.setExplode);
  const empty = Object.keys(panels).length === 0 && Object.keys(joints).length === 0;

  // карточка состава наведённого крепежа: какие пазы заняты, какие свободны
  const hoverJoint = hovered && joints[hovered] ? joints[hovered] : null;
  const jointTip = (() => {
    if (!hoverJoint) return null;
    const parts: string[] = [];
    for (const [sid, sl] of Object.entries(hoverJoint.slots)) {
      parts.push(sl.occupiedBy ? `${sid}→${sl.occupiedBy.panelId}` : `${sid} свободен`);
    }
    return `${hoverJoint.type} ${hoverJoint.id} · ${parts.join(' · ')}`;
  })();

  return (
    <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <Canvas
        shadows
        camera={{ position: [1400, 1100, -1400], fov: 45, near: 10, far: 20000 }}
        onPointerMissed={() => useScene.getState().select(null)}
        onCreated={(state) => {
          if (import.meta.env.DEV) {
            (window as unknown as { __three?: unknown }).__three = state;
          }
        }}
      >
        <color attach="background" args={['#f4f3f8']} />
        <ambientLight intensity={0.75} />
        <directionalLight
          position={[2000, 2500, 1500]}
          intensity={1.4}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-2500}
          shadow-camera-right={2500}
          shadow-camera-top={2500}
          shadow-camera-bottom={-2500}
          shadow-camera-far={8000}
        />
        <Grid
          position={[0, 0, 0]}
          args={[10000, 10000]}
          cellSize={100}
          cellThickness={0.6}
          cellColor="#e2dfec"
          sectionSize={500}
          sectionThickness={1.2}
          sectionColor="#b9b3cf"
          fadeDistance={9000}
          fadeStrength={1}
          infiniteGrid
        />
        <PanelInstances />
        <JointInstances />
        <SlotMarkers />
        <SnapPreview />
        <PlacePreview />
        <LiveState />
        <Controls />
      </Canvas>
      <DimensionsOverlay />
      <AssemblyPanel />
      {jointTip && (
        <div className="joint-tip" style={{ pointerEvents: 'none' }}>
          {jointTip}
        </div>
      )}
      <div className="view-tools">
        <div className="tool-row">
          <span className="tool-label">Взрыв:</span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(explode * 100)}
            onChange={(e) => setExplode(Number(e.target.value) / 100)}
            style={{ width: 140 }}
          />
          {explode > 0 && (
            <button className="cam-btn" onClick={() => setExplode(0)}>✕</button>
          )}
        </div>
      </div>
      {empty && (
        <div className="empty-hint">
          <div className="empty-card">
            <h3>Сцена пуста</h3>
            <p className="hint">
              Начните с готового примера, добавьте первую панель или откройте библиотеку изделий.
            </p>
            <div className="empty-actions">
              <button
                className="btn primary"
                onClick={() => {
                  useScene.getState().loadDemo();
                }}
              >
                Демо: полка + стенки (сборка стеллажа)
              </button>
              <button className="btn" onClick={() => useScene.getState().addPanel(500, 400)}>
                + Добавить панель
              </button>
              <button className="btn" onClick={() => useUi.getState().setLibraryOpen(true)}>
                Библиотека
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="cam-buttons">
        <button onClick={() => requestCamera({ kind: 'preset', view: 'iso' })} title="Изометрия">
          Изо
        </button>
        <button onClick={() => requestCamera({ kind: 'preset', view: 'top' })} title="Вид сверху">
          Сверху
        </button>
        <button onClick={() => requestCamera({ kind: 'preset', view: 'front' })} title="Вид спереди">
          Спереди
        </button>
        <button onClick={() => requestCamera({ kind: 'fit' })} title="Показать всё изделие">
          Всё
        </button>
      </div>
      <div
        style={{
          position: 'absolute',
          top: 10,
          left: '50%',
          transform: 'translateX(-50%)',
          background: placeMode ? 'rgba(239,127,26,0.95)' : 'rgba(67,66,66,0.85)',
          color: '#fff',
          padding: '6px 14px',
          borderRadius: 8,
          fontSize: 13,
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        {placeMode
          ? `Кликните по ребру панели, чтобы поставить ${placeMode}-крепеж (Esc — отмена)`
          : productMode
            ? 'Режим изделия: перетаскивание двигает всё изделие целиком, R — повернуть на 90°. '
            : 'Перетаскивайте панель к торцу другой панели — крепеж поставится автоматически. ' +
              (selection ? 'Выбран объект: Del — удалить, R — повернуть.' : 'Клик по панели — выбрать.')}
      </div>
    </div>
  );
}
