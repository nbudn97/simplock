import * as THREE from 'three';
import { loadJointModels } from './jointModels';
import { woodTexture } from './woodTexture';
import { fitPose, VIEW_DIRS } from './cameraCommands';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint, JointType, Panel } from '../engine/types';
import type { AssemblyStep, GreenSlot } from '../engine/assembly';
import { t } from '../i18n';

/**
 * Клиентский рендер «кадров» PDF-инструкции: реальные .glb-модели крепежей
 * и панели с текстурой дуба — тот же вид, что в рабочем окне конструктора.
 * Кадры строятся по данным шагов новой логики (engine/assembly):
 *  - [0] — полное изделие (титул);
 *  - [i+1] — кадр шага i: новые панели жёлтым, новые крепежи оранжевыми,
 *    зелёные конусы на свободных пазах целевых крепежей (greenSlots),
 *    остальное — уже собранное.
 * Скрытый WebGL-рендерер уничтожается после отдачи кадров.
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
const GREEN = new THREE.Color('#5b8c3e');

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
    for (const p of steps[k].newPanels) panelIds.add(p);
    for (const j of steps[k].newJoints) jointIds.add(j);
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
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
  dirLight.position.set(2000, 2500, 1500);
  scene.add(dirLight);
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
    if (!geo) throw new Error(t('frame.geoMissing', { type: j.type }));
    const m = new THREE.Mesh(geo, baseJointMat.clone());
    m.position.set(j.position.x, j.position.y, j.position.z);
    m.quaternion.set(j.rotation.x, j.rotation.y, j.rotation.z, j.rotation.w);
    m.visible = false;
    scene.add(m);
    jointMeshes[id] = m;
  }

  // зелёные конусы на свободных пазах целевых крепежей (по всем greenSlots шагов)
  const UP = new THREE.Vector3(0, 1, 0);
  const slotDir = new THREE.Vector3();
  const coneGeos = new Map<string, { mesh: THREE.Mesh; pos: THREE.Vector3; quat: THREE.Quaternion }>();
  for (const st of steps) {
    for (const gs of st.greenSlots as GreenSlot[]) {
      const key = `${gs.jointId}:${gs.slotId}`;
      if (coneGeos.has(key)) continue;
      const j = joints[gs.jointId];
      if (!j) continue;
      const sd = JOINT_DEFS[j.type].slots.find((x) => x.id === gs.slotId);
      if (!sd) continue;
      const q = new THREE.Quaternion(j.rotation.x, j.rotation.y, j.rotation.z, j.rotation.w);
      const stop = new THREE.Vector3(sd.snapPoint.x, sd.snapPoint.y, sd.snapPoint.z).applyQuaternion(q).add(new THREE.Vector3(j.position.x, j.position.y, j.position.z));
      const entry = new THREE.Vector3(sd.entry.x, sd.entry.y, sd.entry.z).applyQuaternion(q).normalize();
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(7, 16, 4),
        new THREE.MeshStandardMaterial({ color: GREEN, roughness: 0.5, emissive: '#2f4d20', emissiveIntensity: 0.6 }),
      );
      mesh.position.copy(stop);
      mesh.quaternion.setFromUnitVectors(UP, entry);
      mesh.visible = false;
      scene.add(mesh);
      coneGeos.set(key, { mesh, pos: stop, quat: mesh.quaternion.clone() });
    }
  }

  const sceneBounding = new THREE.Box3();
  const frame = (
    panelIds: Set<string>,
    jointIds: Set<string>,
    highlightPanels: Set<string>,
    highlightJoints: Set<string>,
    activeSlots: Set<string>,
  ): string => {
    sceneBounding.makeEmpty();
    for (const [id, m] of Object.entries(panelMeshes)) {
      const on = panelIds.has(id);
      setVisibleColor(m, on, highlightPanels.has(id) ? PANEL_HL : PANEL_BASE);
      if (on) sceneBounding.expandByObject(m);
    }
    for (const [id, m] of Object.entries(jointMeshes)) {
      const on = jointIds.has(id);
      setVisibleColor(m, on, highlightJoints.has(id) ? JOINT_STEP : JOINT_BASE);
      if (on) sceneBounding.expandByObject(m);
    }
    for (const [key, cone] of coneGeos) {
      cone.mesh.visible = activeSlots.has(key);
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
    frames.push(frame(allPanels, allJoints, new Set(), new Set(), new Set()));
    // шаги: накопительная подсборка + подсветки/маркеры шага
    for (let i = 0; i < steps.length; i++) {
      const { panelIds, jointIds } = cumulative(steps, i);
      const hlP = new Set(steps[i].newPanels ?? []);
      const hlJ = new Set(steps[i].newJoints ?? []);
      const slots = new Set((steps[i].greenSlots ?? []).map((g) => `${g.jointId}:${g.slotId}`));
      frames.push(frame(panelIds, jointIds, hlP, hlJ, slots));
    }
    return frames;
  } finally {
    // панели: геометрия и материал созданы только для этого рендера — dispose
    for (const m of Object.values(panelMeshes)) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    // крепежи: материал — клон только этого рендера, а геометрия — общий
    // кеш jointModels (переживает вызов), её не трогаем
    for (const m of Object.values(jointMeshes)) {
      (m.material as THREE.Material).dispose();
    }
    // зелёные конусы — геометрия и материал целиком свои
    for (const { mesh } of coneGeos.values()) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    // материалы-шаблоны для .clone(): wood.map — общий кеш woodTexture(),
    // сам текстурный объект не dispose'им, dispose материала его не трогает
    wood.dispose();
    baseJointMat.dispose();
    renderer.forceContextLoss();
    renderer.dispose();
  }
}
