// ============================================================
// 合成"实测照片"：试验室没有真相机时的测试照片数据。
// 用与仿真一致的正立面火焰绘制，再叠加实验室背景、标尺、
// 相机颗粒与暗角，编码为 JPEG Blob 存入 IndexedDB photos 表。
// 每张照片由结果指纹决定种子，重复生成内容一致。
// ============================================================
import type { SimResult } from '../core/types';
import { hashSeed, mulberry32 } from '../core/rng';
import { paintFlameElevation } from '../render/flame2d';

export interface SynthPhoto {
  blob: Blob;
  width: number;
  height: number;
}

export async function synthesizePhoto(result: SimResult): Promise<SynthPhoto> {
  const W = 960;
  const H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas2D 不可用');

  const rnd = mulberry32(hashSeed(result.fingerprint + ':photo'));

  // ---- 实验室背景：深色台面 + 背景设备轮廓 + 墙面 ----
  const wall = ctx.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#1a2233');
  wall.addColorStop(0.62, '#121826');
  wall.addColorStop(1, '#0c111c');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);

  // 背景模糊设备块（通风柜/管路剪影）
  ctx.save();
  ctx.filter = 'blur(6px)';
  ctx.fillStyle = 'rgba(30,41,59,0.8)';
  ctx.fillRect(60, 90, 150, 330);
  ctx.fillRect(W - 210, 60, 150, 360);
  ctx.fillStyle = 'rgba(51,65,85,0.7)';
  ctx.fillRect(250, 120, 90, 260);
  ctx.strokeStyle = 'rgba(100,116,139,0.5)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(0, 150);
  ctx.lineTo(260, 150);
  ctx.stroke();
  ctx.restore();

  // 台面
  const bench = ctx.createLinearGradient(0, H * 0.72, 0, H);
  bench.addColorStop(0, '#232c3d');
  bench.addColorStop(1, '#10151f');
  ctx.fillStyle = bench;
  ctx.fillRect(0, H * 0.72, W, H * 0.28);
  ctx.strokeStyle = 'rgba(148,163,184,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.72);
  ctx.lineTo(W, H * 0.72);
  ctx.stroke();

  // ---- 火焰（带一点相机取景偏差，供叠加对齐演示）----
  paintFlameElevation(ctx, W, H, result, {
    time: 2.1 + rnd() * 0.4,
    align: { dx: (rnd() - 0.5) * 0.03, dy: (rnd() - 0.5) * 0.02, scaleMul: 1.04 + rnd() * 0.04 },
    drawBurner: true,
  });

  // ---- 底部标尺 ----
  const rulerY = H - 26;
  ctx.fillStyle = 'rgba(226,232,240,0.85)';
  ctx.fillRect(120, rulerY, W - 240, 3);
  ctx.strokeStyle = 'rgba(226,232,240,0.85)';
  ctx.fillStyle = 'rgba(226,232,240,0.9)';
  ctx.font = '12px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i <= 20; i++) {
    const x = 120 + ((W - 240) * i) / 20;
    const tall = i % 5 === 0 ? 12 : 7;
    ctx.beginPath();
    ctx.moveTo(x, rulerY);
    ctx.lineTo(x, rulerY + tall);
    ctx.stroke();
    if (i % 5 === 0) ctx.fillText(`${i * 10}`, x, rulerY + 26);
  }

  // ---- 相机颗粒 ----
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 22;
    d[i] = clamp255(d[i] + n);
    d[i + 1] = clamp255(d[i + 1] + n);
    d[i + 2] = clamp255(d[i + 2] + n);
  }
  ctx.putImageData(img, 0, 0);

  // ---- 暗角 ----
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.85);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // ---- 顶部拍摄信息条（模拟试验相机 OSD）----
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, 0, W, 34);
  ctx.fillStyle = 'rgba(248,113,113,0.95)';
  ctx.beginPath();
  ctx.arc(22, 17, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(226,232,240,0.92)';
  ctx.font = '14px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  const t = new Date(result.computedAt ?? Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  ctx.fillText(
    `LAB-CAM 01  ${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}  ${result.verdict.label}`,
    40,
    22,
  );

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('照片编码失败');
  return { blob, width: W, height: H };
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}
