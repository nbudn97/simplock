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
import { AxisGizmo, isGizmoDragging } from './AxisGizmo';
import { ResizeHandles, isResizeDragging } from './ResizeHandles';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { useT } from '../i18n';

const VIEWPORT_COLORS = {
  light: { bg: '#f4f3f8', cell: '#e2dfec', section: '#b9b3cf' },
  dark: { bg: '#232130', cell: '#3a3648', section: '#524d66' },
} as const;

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
    c.enabled = !isDragging() && !isGizmoDragging() && !isResizeDragging();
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
  const theme = useUi((s) => s.theme);
  const vpColors = VIEWPORT_COLORS[theme];
  const empty = Object.keys(panels).length === 0 && Object.keys(joints).length === 0;
  const t = useT();

  // карточка состава наведённого крепежа: какие пазы заняты, какие свободны
  const hoverJoint = hovered && joints[hovered] ? joints[hovered] : null;
  const jointTip = (() => {
    if (!hoverJoint) return null;
    const parts: string[] = [];
    for (const [sid, sl] of Object.entries(hoverJoint.slots)) {
      parts.push(sl.occupiedBy ? `${sid}→${sl.occupiedBy.panelId}` : `${sid} ${t('vp.jointFree')}`);
    }
    return `${hoverJoint.type} ${hoverJoint.id} · ${parts.join(' · ')}`;
  })();

  return (
    <div style={{ position: 'relative', flex: 1, minWidth: 0 }} data-tour="canvas-3d">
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
        <color attach="background" args={[vpColors.bg]} />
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
          cellColor={vpColors.cell}
          sectionSize={500}
          sectionThickness={1.2}
          sectionColor={vpColors.section}
          fadeDistance={9000}
          fadeStrength={1}
          infiniteGrid
        />
        <PanelInstances />
        <JointInstances />
        <SlotMarkers />
        <SnapPreview />
        <PlacePreview />
        <AxisGizmo />
        <ResizeHandles />
        <LiveState />
        <Controls />
      </Canvas>
      <DimensionsOverlay />
      <AssemblyPanel />
      {jointTip && <div className="joint-tip">{jointTip}</div>}
      <div className="view-tools">
        <div className="tool-row">
          <span className="tool-label">{t('vp.explode')}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(explode * 100)}
            onChange={(e) => setExplode(Number(e.target.value) / 100)}
            style={{ width: 140 }}
          />
          {explode > 0 && (
            <button className="btn small icon" onClick={() => setExplode(0)} title={t('vp.explodeReset')}>✕</button>
          )}
        </div>
      </div>
      {empty && (
        <div className="empty-hint">
          <div className="empty-card">
            <h3>{t('vp.empty')}</h3>
            <p className="hint">{t('vp.emptyHint')}</p>
            <div className="empty-actions">
              <button
                className="btn primary"
                onClick={() => {
                  useScene.getState().loadDemo();
                }}
              >
                {t('vp.demoBtn')}
              </button>
              <button className="btn" onClick={() => useScene.getState().addPanel(500, 400)}>
                {t('cat.addPanel')}
              </button>
              <button className="btn" onClick={() => useUi.getState().setLibraryOpen(true)}>
                {t('toolbar.library')}
              </button>
              <button
                className="btn"
                data-testid="empty-tour"
                onClick={() => useUi.getState().startTour()}
              >
                {t('vp.tourBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="cam-buttons" data-tour="view-controls">
        <button className="btn small" onClick={() => requestCamera({ kind: 'preset', view: 'iso' })} title={t('vp.iso')}>
          {t('vp.isoBtn')}
        </button>
        <button className="btn small" onClick={() => requestCamera({ kind: 'preset', view: 'top' })} title={t('vp.top')}>
          {t('vp.topBtn')}
        </button>
        <button className="btn small" onClick={() => requestCamera({ kind: 'preset', view: 'front' })} title={t('vp.front')}>
          {t('vp.frontBtn')}
        </button>
        <button className="btn small" onClick={() => requestCamera({ kind: 'preset', view: 'side' })} title={t('vp.side')}>
          {t('vp.sideBtn')}
        </button>
      </div>
      <div className={placeMode ? 'viewport-banner active' : 'viewport-banner'}>
        {placeMode
          ? t('vp.bannerPlace', { type: placeMode })
          : productMode
            ? t('vp.bannerProduct')
            : t('vp.bannerDefault') +
              (selection ? t('vp.bannerSelected') : t('vp.bannerNoSelection'))}
      </div>
    </div>
  );
}
