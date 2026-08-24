import * as THREE from 'three';
import { loadJointModels } from './jointModels';
import { woodTexture } from './woodTexture';
import { fitPose, VIEW_DIRS } from './cameraCommands';
import type { Joint, JointType, Panel } from '../engine/types';
import type { AssemblyStep } from '../engine/assembly';

/**
 * Клиентский рендер «кадров» PDF-инструкции: реальные .glb-модели крепежей
 * и панели с текстурой дуба — тот же вид, что в рабочем окне конструктора.
 * Возвращает массив base64-JPEG: [0] — полное изделие (титул), [i+1] — кадр
 * шага i (накопительная подсборка, текущий крепёж оранжевым, новые панели
 * тонированы). Скрытый WebGL-рендерер уничтожается после отдачи кадров.
 */

// Пропорция кадра близка к рамке картинки в PDF (~0.94): титул 0.91, шаги 0.98 —
// картинка заполняет рамку без широких пустых полей по бокам.
// Камера плотно (margin 1.05): изделие занимает ~95% высоты кадра, как в
// векторном рендере (§40–41), а не ~80% как с запасом по умолчанию 1.25.
const BASE_W = 1200;
const BASE_H = Math.round(1200 / 0.94);
const FRAME_MARGIN = 1.05;
const FOV = 45;

const JOINT_BASE = new THREE.Color('#5f5d6b');
const JOINT_STEP = new THREE.Color('#ef7f1a');
const PANEL_HL = new THREE.Color('#ef7f1a');
const PANEL_BASE = new THREE.Color('#ffffff'); // текстура дуба видна как есть

export interface FrameOptions {
  width?: number;
  height?: number;
  quality?: number;
}

function setVisibleColor(mesh: THREE.Mesh, visible: boolean, color: THREE.Color): void {
  mesh.visible = visible;
  const m = mesh.material as THREE.MeshStandardMaterial;
  m.color.copy(color);
}

function cumulative(steps: AssemblyStep[], i: number): { panelIds: Set<string>; jointIds: Set<string> } {
  const panelIds = new Set<string>();
  const jointIds = new Set<string>();
  for (let k = 0; k <= i; k++) {
    const s = steps[k];
    jointIds.add(s.jointId);
    for (const p of s.parts) if (p.panelId) panelIds.add(p.panelId);
  }
  return { panelIds, jointIds };
}

export async function renderAssemblyFrames(
  panels: Record<string, Panel>,
  joints: Record<string, Joint>,
  steps: AssemblyStep[],
  opts: FrameOptions = {},
): Promise<string[]> {
  const W = opts.width ?? BASE_W;
  const H = opts.height ?? BASE_H;
  const quality = opts.quality ?? 0.85;

  const geos = await loadJointModels();
  const jointGeos: Record<JointType, THREE.BufferGeometry | null> = geos;

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setClearColor('#ffffff', 1);
  renderer.setSize(W, H, false);
  renderer.setPixelRatio(1);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const dir = new THREE.DirectionalLight(0xffffff, 1.4);
  dir.position.set(2000, 2500, 1500);
  scene.add(dir);
  const camera = new THREE.PerspectiveCamera(FOV, W / H, 1, 60000);

  // материалы на каждый меш — цвет красим по-кадрово
  const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.65, metalness: 0.03 });
  const baseJointMat = new THREE.MeshStandardMaterial({ color: JOINT_BASE, roughness: 0.6, metalness: 0.02, side: THREE.DoubleSide });

  const panelMeshes: Record<string, THREE.Mesh> = {};
  for (const [id, p] of Object.entries(panels)) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wood.clone());
    m.position.set(p.position.x, p.position.y, p.position.z);
    m.quaternion.set(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w);
    m.scale.set(p.actual.length, p.actual.width, p.thickness);
    m.visible = false;
    scene.add(m);
    panelMeshes[id] = m;
  }

  const jointMeshes: Record<string, THREE.Mesh> = {};
  for (const [id, j] of Object.entries(joints)) {
    const geo = jointGeos[j.type];
    if (!geo) throw new Error(`модель крепежа ${j.type} не загрузилась`);
    const m = new THREE.Mesh(geo, baseJointMat.clone());
    m.position.set(j.position.x, j.position.y, j.position.z);
    m.quaternion.set(j.rotation.x, j.rotation.y, j.rotation.z, j.rotation.w);
    m.visible = false;
    scene.add(m);
    jointMeshes[id] = m;
  }

  const sceneBounding = new THREE.Box3();
  const frame = (
    panelIds: Set<string>,
    jointIds: Set<string>,
    highlightPanels: Set<string>,
    currentJoint: string | null,
  ): string => {
    sceneBounding.makeEmpty();
    for (const [id, m] of Object.entries(panelMeshes)) {
      const on = panelIds.has(id);
      setVisibleColor(m, on, highlightPanels.has(id) ? PANEL_HL : PANEL_BASE);
      if (on) sceneBounding.expandByObject(m);
    }
    for (const [id, m] of Object.entries(jointMeshes)) {
      const on = jointIds.has(id);
      setVisibleColor(m, on, currentJoint === id ? JOINT_STEP : JOINT_BASE);
      if (on) sceneBounding.expandByObject(m);
    }
    const box: { min: THREE.Vector3; max: THREE.Vector3 } = sceneBounding.isEmpty()
      ? { min: new THREE.Vector3(-300, -16, -300), max: new THREE.Vector3(300, 400, 300) }
      : { min: sceneBounding.min.clone(), max: sceneBounding.max.clone() };
    const pose = fitPose(box, VIEW_DIRS.iso, FOV, W / H, FRAME_MARGIN);
    camera.position.copy(pose.position);
    camera.lookAt(pose.target);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/jpeg', quality).replace(/^data:image\/jpeg;base64,/, '');
  };

  try {
    const frames: string[] = [];
    const allPanels = new Set(Object.keys(panels));
    const allJoints = new Set(Object.keys(joints));
    // титул: полное изделие
    frames.push(frame(allPanels, allJoints, new Set(), null));
    // шаги: накопительная подсборка
    for (let i = 0; i < steps.length; i++) {
      const { panelIds, jointIds } = cumulative(steps, i);
      const hl = new Set(steps[i].newPanels ?? []);
      frames.push(frame(panelIds, jointIds, hl, steps[i].jointId));
    }
    return frames;
  } finally {
    renderer.dispose();
  }
}
