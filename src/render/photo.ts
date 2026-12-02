// 实测照片：合成标定照片生成、火焰颜色分割检测、仿真轮廓叠加绘制
import type { PhotoDetection, SimParams, SimulationResult } from '../core/types';
import { mulberry32 } from '../core/rng';
import { drawFlameScene, type CameraState, type RenderFrame } from './flame2d';

/** 合成照片与仿真叠加共用的相机/时间，保证种子照片与叠加轮廓对齐 */
export const PHOTO_W = 560;
export const PHOTO_H = 420;
export const PHOTO_CAMERA: CameraState = { yaw: 0.72, pitch: 0.3, zoom: 1.08 };
export const PHOTO_TIME = 2.37;
/** 仿真场景在照片坐标系中的 mm->px 尺度（与 makeProjector 一致） */
export const PHOTO_PX_PER_MM = Math.min(PHOTO_W / 330, PHOTO_H / 250) * PHOTO_CAMERA.zoom;

function drawLabBackground(ctx: CanvasRenderingContext2D, W: number, H: number, seed: number): void {
  // 实验室墙面
  const wall = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  wall.addColorStop(0, '#1a2233');
  wall.addColorStop(1, '#101728');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H * 0.72);
  // 背景设备剪影
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  ctx.fillStyle = 'rgba(8,12,22,0.85)';
  for (let i = 0; i < 5; i++) {
    const bw = 60 + rnd() * 120;
    const bh = 50 + rnd() * 110;
    const bx = rnd() * W;
    const by = H * 0.72 - bh - rnd() * 30;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = 'rgba(56,189,248,0.10)';
    ctx.fillRect(bx + 8, by + 10, bw * 0.4, 6);
    ctx.fillStyle = 'rgba(8,12,22,0.85)';
  }
  // 台面
  const bench = ctx.createLinearGradient(0, H * 0.7, 0, H);
  bench.addColorStop(0, '#2a3348');
  bench.addColorStop(0.25, '#1c2436');
  bench.addColorStop(1, '#0c111f');
  ctx.fillStyle = bench;
  ctx.fillRect(0, H * 0.7, W, H * 0.3);
  ctx.strokeStyle = 'rgba(160,180,220,0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.7);
  ctx.lineTo(W, H * 0.7);
  ctx.stroke();
  // 台面反光
  const refl = ctx.createRadialGradient(W / 2, H * 0.86, 10, W / 2, H * 0.86, W * 0.4);
  refl.addColorStop(0, 'rgba(120,160,230,0.10)');
  refl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = refl;
  ctx.fillRect(0, H * 0.7, W, H * 0.3);
}

function addCameraGrain(ctx: CanvasRenderingContext2D, W: number, H: number, seed: number): void {
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const rnd = mulberry32(seed + 12345);
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 22;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
  // 暗角
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

/** 生成一张“实验室相机实拍”风格的标定照片（PNG/JPEG Blob） */
export async function generateSyntheticPhotoBlob(
  params: SimParams,
  result: SimulationResult,
  seed: number,
  caption: string,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_W;
  canvas.height = PHOTO_H;
  const ctx = canvas.getContext('2d')!;
  drawLabBackground(ctx, PHOTO_W, PHOTO_H, seed);

  const frame: RenderFrame = {
    params,
    result,
    time: PHOTO_TIME,
    camera: PHOTO_CAMERA,
    showPot: false,
  };
  ctx.save();
  ctx.filter = 'blur(0.45px)';
  drawFlameScene(ctx, PHOTO_W, PHOTO_H, frame, { background: false });
  ctx.restore();

  addCameraGrain(ctx, PHOTO_W, PHOTO_H, seed);

  // 相机 OSD
  ctx.font = '700 13px Consolas,monospace';
  ctx.fillStyle = 'rgba(255,80,80,0.95)';
  ctx.beginPath();
  ctx.arc(20, 22, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(235,242,255,0.92)';
  ctx.textAlign = 'left';
  ctx.fillText('● REC  LAB-FLAME CAM-02', 32, 27);
  ctx.textAlign = 'right';
  ctx.fillText(caption, PHOTO_W - 14, 27);
  ctx.font = '11px Consolas,monospace';
  ctx.fillStyle = 'rgba(200,214,245,0.8)';
  ctx.textAlign = 'left';
  ctx.fillText('GAS-FLAME TEST RIG · 1/2000s ISO800', 14, PHOTO_H - 12);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('照片编码失败'))), 'image/jpeg', 0.86);
  });
}

/** 渲染与种子照片对齐的仿真火焰轮廓叠层（透明底、仅火焰，避免与照片中炉头重影） */
export function renderSimOverlayCanvas(params: SimParams, result: SimulationResult): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = PHOTO_W;
  c.height = PHOTO_H;
  const ctx = c.getContext('2d')!;
  drawFlameScene(
    ctx,
    PHOTO_W,
    PHOTO_H,
    { params, result, time: PHOTO_TIME, camera: PHOTO_CAMERA, showPot: false },
    { background: false, flameOnly: true },
  );
  return c;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max > 1e-6 ? d / max : 0;
  return [h, s, max];
}

/** 火焰颜色分割检测：返回掩膜、bbox、蓝/黄占比与工况颜色推断 */
export function detectFlame(source: HTMLImageElement | HTMLCanvasElement | ImageBitmap): PhotoDetection {
  const srcW = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const srcH = 'naturalHeight' in source ? source.naturalHeight : source.height;
  const maxW = 320;
  const scale = Math.min(1, maxW / srcW);
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source as CanvasImageSource, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const mask = new Uint8ClampedArray(w * h);
  const maskKind = new Uint8Array(w * h);
  let blue = 0;
  let yellow = 0;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let sumX = 0;
  let sumY = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const [hue, sat, val] = rgbToHsv(r, g, b);
      let kind = 0;
      // 黄/橙焰：暖色、高饱和、较亮
      if (hue <= 52 && sat > 0.48 && val > 0.34 && r > 140 && r > b + 45) kind = 2;
      // 蓝焰：色相 195~235、高饱和、蓝通道显著占优（排除冷灰金属/蓝灰台面）
      else if (hue >= 195 && hue <= 235 && sat > 0.5 && val > 0.25 && b > 80 && b > r + 35 && b > g + 8) kind = 1;
      if (kind !== 0) {
        mask[i] = 1;
        maskKind[i] = kind;
        if (kind === 1) blue++;
        else yellow++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        sumX += x;
        sumY += y;
      }
    }
  }
  const totalRaw = blue + yellow;
  // 连通域滤波：去除相机噪点 / JPEG 伪影 / 背景小色块，只保留面积足够大的火焰区域
  const keep = new Uint8Array(w * h);
  if (totalRaw > 30) {
    const labels = new Int32Array(w * h).fill(-1);
    const stack: number[] = [];
    const MIN_AREA = 24;
    let label = 0;
    for (let i = 0; i < w * h; i++) {
      if (!mask[i] || labels[i] !== -1) continue;
      let area = 0;
      const pixels: number[] = [];
      labels[i] = label;
      stack.length = 0;
      stack.push(i);
      while (stack.length) {
        const j = stack.pop()!;
        area++;
        pixels.push(j);
        const x = j % w;
        const y = (j / w) | 0;
        const neigh = [j - 1, j + 1, j - w, j + w];
        for (const n of neigh) {
          if (n < 0 || n >= w * h) continue;
          if (Math.abs((n % w) - x) > 1) continue; // 防止行尾跨行
          if (mask[n] && labels[n] === -1) {
            labels[n] = label;
            stack.push(n);
          }
        }
      }
      if (area >= MIN_AREA) for (const p of pixels) keep[p] = 1;
      label++;
    }
  }

  let blue2 = 0;
  let yellow2 = 0;
  let minX2 = w;
  let minY2 = h;
  let maxX2 = -1;
  let maxY2 = -1;
  let sumX2 = 0;
  let sumY2 = 0;
  for (let i = 0; i < w * h; i++) {
    if (!keep[i]) {
      mask[i] = 0;
      maskKind[i] = 0;
      continue;
    }
    const x = i % w;
    const y = (i / w) | 0;
    if (maskKind[i] === 1) blue2++;
    else yellow2++;
    if (x < minX2) minX2 = x;
    if (y < minY2) minY2 = y;
    if (x > maxX2) maxX2 = x;
    if (y > maxY2) maxY2 = y;
    sumX2 += x;
    sumY2 += y;
  }
  const total = blue2 + yellow2;
  const bbox = total > 30 ? { x: minX2, y: minY2, w: maxX2 - minX2 + 1, h: maxY2 - minY2 + 1 } : null;
  const inferredRegime: PhotoDetection['inferredRegime'] =
    total < 40 ? null : yellow2 / total > 0.5 ? 'yellow' : blue2 / total > 0.55 ? 'blue' : null;
  return {
    width: w,
    height: h,
    mask,
    maskKind,
    bbox,
    flamePixelCount: total,
    blueCount: blue2,
    yellowCount: yellow2,
    blueRatio: total ? blue2 / total : 0,
    yellowRatio: total ? yellow2 / total : 0,
    centroid: total ? { x: sumX2 / total, y: sumY2 / total } : null,
    inferredRegime,
  };
}

export interface OverlayView {
  showMask: boolean;
  showBox: boolean;
  showSim: boolean;
  simOpacity: number;
  simScale: number;
  offsetX: number;
  offsetY: number;
}

/** 由检测结果构建彩色掩膜离屏画布 */
export function buildMaskCanvas(det: PhotoDetection): HTMLCanvasElement | null {
  if (!det.maskKind) return null;
  const c = document.createElement('canvas');
  c.width = det.width;
  c.height = det.height;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(det.width, det.height);
  for (let i = 0; i < det.maskKind.length; i++) {
    const k = det.maskKind[i];
    const p = i * 4;
    if (k === 1) {
      img.data[p] = 70; img.data[p + 1] = 150; img.data[p + 2] = 255; img.data[p + 3] = 90;
    } else if (k === 2) {
      img.data[p] = 255; img.data[p + 1] = 196; img.data[p + 2] = 40; img.data[p + 3] = 100;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** 在对比画布上绘制：照片 + 检测掩膜/框 + 仿真轮廓叠层 */
export function drawPhotoCompare(
  canvas: HTMLCanvasElement,
  source: HTMLImageElement | HTMLCanvasElement,
  det: PhotoDetection | null,
  simOverlay: HTMLCanvasElement | null,
  view: OverlayView,
  maskCanvas: HTMLCanvasElement | null = null,
): void {
  const srcW = 'naturalWidth' in source ? source.naturalWidth : (source as HTMLCanvasElement).width;
  const srcH = 'naturalHeight' in source ? source.naturalHeight : (source as HTMLCanvasElement).height;
  const VIEW_W = 760;
  const scale = Math.min(1, VIEW_W / srcW);
  const W = Math.round(srcW * scale);
  const H = Math.round(srcH * scale);
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(source as CanvasImageSource, 0, 0, W, H);

  // 检测掩膜（离屏彩色掩膜缩放绘制）
  if (det && view.showMask && maskCanvas) {
    ctx.drawImage(maskCanvas, 0, 0, W, H);
  }
  if (det?.bbox && view.showBox) {
    const mx = W / det.width;
    const my = H / det.height;
    const b = det.bbox;
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 4]);
    ctx.strokeRect(b.x * mx, b.y * my, b.w * mx, b.h * my);
    ctx.setLineDash([]);
    ctx.fillStyle = '#34d399';
    ctx.font = '700 12px Consolas,monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`实测焰高 ${Math.round(b.h * my)}px`, b.x * mx, Math.max(14, b.y * my - 6));
  }

  // 仿真轮廓叠层（仿真层原始 560×420，按 simScale 缩放、offset 平移）
  if (simOverlay && view.showSim) {
    const dw = PHOTO_W * view.simScale;
    const dh = PHOTO_H * view.simScale;
    ctx.save();
    ctx.globalAlpha = view.simOpacity;
    ctx.drawImage(simOverlay, view.offsetX, view.offsetY, dw, dh);
    ctx.restore();
  }
}

/** 从 Blob 加载为 HTMLImageElement */
export function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片加载失败'));
    };
    img.src = url;
  });
}

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return loadImageFromBlob(file);
}
