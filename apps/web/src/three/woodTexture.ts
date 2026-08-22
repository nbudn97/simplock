import * as THREE from 'three';

let cached: THREE.CanvasTexture | null = null;

/**
 * Процедурная текстура светлого дуба: тёплый фон + продольные волокна
 * с лёгким шумом и параболическими «глазками». Генерируется один раз
 * и кэшируется; UV у BoxGeometry — 0..1 на грань, поэтому волокна
 * масштабируются repeat-ом под реальный размер панели в три плане.
 */
export function woodTexture(): THREE.CanvasTexture {
  if (cached) return cached;

  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // фон — светлый дуб
  const base = ctx.createLinearGradient(0, 0, W, 0);
  base.addColorStop(0, '#e6d2ae');
  base.addColorStop(0.5, '#ddc49c');
  base.addColorStop(1, '#e9d6b4');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // продольные волокна (вдоль X) с разной толщиной и прозрачностью
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const fibers: { y: number; w: number; a: number; c: string }[] = [];
  for (let i = 0; i < 90; i++) {
    fibers.push({
      y: rnd() * H,
      w: 0.6 + rnd() * 2.6,
      a: 0.05 + rnd() * 0.12,
      c: rnd() > 0.5 ? '#b8956b' : '#caa87c',
    });
  }
  fibers.sort((a, b) => a.y - b.y);
  ctx.lineCap = 'round';
  for (const f of fibers) {
    ctx.strokeStyle = f.c;
    ctx.globalAlpha = f.a;
    ctx.lineWidth = f.w;
    ctx.beginPath();
    ctx.moveTo(-20, f.y);
    const bend = (rnd() - 0.5) * 8;
    ctx.bezierCurveTo(W * 0.3, f.y + bend, W * 0.7, f.y - bend, W + 20, f.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // параболические «глазки» дуба — тёмные овалы со светлой каймой
  for (let i = 0; i < 5; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const rw = 10 + rnd() * 26;
    const rh = rw * (0.5 + rnd() * 0.7);
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#8a6a45';
    ctx.beginPath();
    ctx.ellipse(x, y, rw, rh, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = '#7a5c3c';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(x, y, rw * 1.25, rh * 1.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // мелкий шум поверхности
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 14;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n * 0.8;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cached = tex;
  return tex;
}