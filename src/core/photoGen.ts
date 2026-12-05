// ============================================================
// 程序化生成“试验室实测照片”（测试数据自造）
// 用与仿真同一套 2D 投影绘制火焰，再施加相机成像处理：
// 轻微虚化、传感器颗粒（固定种子）、暗角、色调、比例尺与取景角标。
// 种子记录的照片与仿真快照严格同源，可用于叠加对比评分演示。
// ============================================================
import { paintFullScene } from '../render/flame2d';
import type { BurnerSpec, GasSpec, ProjectParams, SimResult } from '../core/types';

export const PHOTO_W = 960;
export const PHOTO_H = 600;

/** 固定种子的伪随机（照片颗粒可复现） */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 渲染带相机效果的照片画布 */
export function renderPhotoCanvas(
  snapshot: { params: ProjectParams; burner: BurnerSpec; gas: GasSpec },
  result: SimResult,
  seedKey: string,
): HTMLCanvasElement {
  const { burner } = snapshot;
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_W;
  canvas.height = PHOTO_H;
  const ctx = canvas.getContext('2d')!;

  // 1) 同源场景（静态 time=0）
  paintFullScene(ctx, PHOTO_W, PHOTO_H, burner, result, 0, true);

  // 2) 轻微镜头虚化（离屏复制后 filter 绘制）
  const sharp = document.createElement('canvas');
  sharp.width = PHOTO_W;
  sharp.height = PHOTO_H;
  sharp.getContext('2d')!.drawImage(canvas, 0, 0);
  ctx.clearRect(0, 0, PHOTO_W, PHOTO_H);
  ctx.filter = 'blur(0.55px)';
  ctx.drawImage(sharp, 0, 0);
  ctx.filter = 'none';

  // 3) 传感器颗粒（固定种子）
  const rnd = mulberry32(hashString(seedKey));
  const img = ctx.getImageData(0, 0, PHOTO_W, PHOTO_H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 22;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  // 4) 色调（轻微冷/暖按工况）
  const warm = result.regime === 'yellow' ? 10 : result.regime === 'flashback' ? 6 : 0;
  if (warm) {
    ctx.fillStyle = `rgba(255,150,60,${warm / 255})`;
    ctx.fillRect(0, 0, PHOTO_W, PHOTO_H);
  }
  ctx.fillStyle = 'rgba(40,80,160,0.05)';
  ctx.fillRect(0, 0, PHOTO_W, PHOTO_H);

  // 5) 暗角
  const vg = ctx.createRadialGradient(PHOTO_W / 2, PHOTO_H * 0.46, PHOTO_H * 0.32, PHOTO_W / 2, PHOTO_H * 0.5, PHOTO_H * 0.85);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, PHOTO_W, PHOTO_H);

  // 6) 测量相机取景角标
  ctx.strokeStyle = 'rgba(230,240,255,0.8)';
  ctx.lineWidth = 2;
  const m = 22;
  const L = 26;
  const corners: Array<[number, number, number, number]> = [
    [m, m, 1, 1],
    [PHOTO_W - m, m, -1, 1],
    [m, PHOTO_H - m, 1, -1],
    [PHOTO_W - m, PHOTO_H - m, -1, -1],
  ];
  for (const [x, y, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + sx * L, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * L);
    ctx.stroke();
  }

  // 7) 比例尺：视图 scale = min(960/330, 600/175) ≈ 2.909 px/mm；50mm
  const pxPerMM = Math.min(PHOTO_W / 330, PHOTO_H / 175);
  const barMM = 50;
  const barPx = barMM * pxPerMM;
  const bx = 40;
  const by = PHOTO_H - 44;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + barPx, by);
  ctx.stroke();
  ctx.lineWidth = 2;
  for (const tick of [0, 0.5, 1]) {
    const tx = bx + barPx * tick;
    ctx.beginPath();
    ctx.moveTo(tx, by - 7);
    ctx.lineTo(tx, by + 7);
    ctx.stroke();
  }
  ctx.font = '600 15px ui-monospace, Consolas, monospace';
  ctx.fillText(`${barMM} mm`, bx, by + 24);

  // 8) 相机信息条
  ctx.font = '12px ui-monospace, Consolas, monospace';
  ctx.fillStyle = 'rgba(200,215,235,0.75)';
  ctx.fillText('LAB-CAM 02  |  f/2.8  1/1000s  ISO 800  |  侧视 90°', 40, 34);

  return canvas;
}

export function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = 0.88): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('照片编码失败'))),
      'image/jpeg',
      quality,
    );
  });
}

/** 用户上传图片 -> 压缩/标准化为 JPEG Blob（限制最长边 1280） */
export async function imageFileToPhotoBlob(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1280;
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * k);
  const h = Math.round(bitmap.height * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob = await canvasToJpegBlob(canvas, 0.9);
  bitmap.close?.();
  return { blob, width: w, height: h };
}
