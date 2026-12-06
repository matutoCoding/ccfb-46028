/**
 * 合成实测照片 —— 用 2D Canvas 按仿真结果绘制带噪点/暗角的"试验照片",
 * 模拟试验室相机拍摄素材, 用于叠加对比演示。
 * 用户也可在页面上传真实照片替换。
 */
import type { SimResult } from '../sim/types';
import { mulberry32 } from '../sim/rng';

export function makeSyntheticPhoto(result: SimResult, wind: number, burnerRadiusMM: number): string {
  const W = 640;
  const H = 480;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(result.field.seed);

  // 深色试验室背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#14181d');
  bg.addColorStop(1, '#07090c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const cx = W / 2;
  const baseY = H * 0.78;
  const scale = (H * 0.62) / Math.max(result.field.sizeMM[1], 1);

  // 炉头金属盘(俯视透视简化为椭圆)
  ctx.save();
  ctx.translate(cx, baseY);
  const rPx = burnerRadiusMM * scale * 1.18;
  const grd = ctx.createRadialGradient(0, -6, 4, 0, 0, rPx);
  grd.addColorStop(0, '#3a3f46');
  grd.addColorStop(0.7, '#22262b');
  grd.addColorStop(1, '#111417');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.ellipse(0, 0, rPx, rPx * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#454c55';
  ctx.lineWidth = 2;
  ctx.stroke();
  // 内环盖
  ctx.fillStyle = '#2c3137';
  ctx.beginPath();
  ctx.ellipse(0, 0, rPx * 0.42, rPx * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 火焰: 每个环带一圈锥形火焰
  const drawFlameRing = (radiusMM: number, heightMM: number, color: string, width: number): void => {
    const r = radiusMM * scale;
    const h = heightMM * scale;
    const shift = wind * 26;
    const n = Math.max(12, Math.round((2 * Math.PI * radiusMM) / 7));
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < n; i++) {
      const theta = (i / n) * Math.PI * 2;
      const px = cx + r * Math.cos(theta) + shift * 0.35;
      const py = baseY + r * 0.32 * Math.sin(theta);
      const flick = 0.82 + rand() * 0.36;
      const fh = h * flick;
      const lean = shift * (0.5 + rand() * 0.5);
      const fg = ctx.createLinearGradient(px, py, px + lean, py - fh);
      fg.addColorStop(0, color);
      fg.addColorStop(0.55, color.replace('1)', '0.55)'));
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(px - width, py);
      ctx.quadraticCurveTo(px + lean * 0.5 - width * 0.6, py - fh * 0.55, px + lean - width * 0.2, py - fh);
      ctx.quadraticCurveTo(px + lean * 0.5 + width * 0.6, py - fh * 0.55, px + width, py);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const [cr, cg, cb] = result.flameColor;
  const rgb = (a: number): string => `rgba(${Math.round(cr * 255)},${Math.round(cg * 255)},${Math.round(cb * 255)},${a})`;
  const outerRing = result.rings.find((x) => x.zone === 'outer') ?? result.rings[0];
  const innerRing = result.rings.find((x) => x.zone === 'inner');
  if (outerRing) {
    drawFlameRing(
      outerRing.zone === 'outer' ? result.field.sizeMM[0] * 0.26 : result.field.sizeMM[0] * 0.12,
      outerRing.flameHeight,
      rgb(1),
      9,
    );
  }
  if (innerRing) {
    drawFlameRing(result.field.sizeMM[0] * 0.1, innerRing.flameHeight * 0.85, rgb(0.9), 6);
  }

  // 回火: 根部橙红辉光; 离焰: 火焰整体上抬 + 根部暗带
  if (result.regime === 'flashback') {
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(cx, baseY, 4, cx, baseY, rPx * 1.1);
    glow.addColorStop(0, 'rgba(255,90,40,0.5)');
    glow.addColorStop(1, 'rgba(255,90,40,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  // 相机噪点
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 22;
    img.data[i] = clamp255(img.data[i] + n);
    img.data[i + 1] = clamp255(img.data[i + 1] + n);
    img.data[i + 2] = clamp255(img.data[i + 2] + n);
  }
  ctx.putImageData(img, 0, 0);

  // 暗角
  const vig = ctx.createRadialGradient(cx, H / 2, H * 0.25, cx, H / 2, H * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // 时间戳水印(试验相机风格)
  ctx.font = '12px Consolas, monospace';
  ctx.fillStyle = 'rgba(220,230,240,0.75)';
  ctx.fillText('LAB CAM · 2026-12-07 · SYNTHETIC', 14, H - 14);

  return canvas.toDataURL('image/jpeg', 0.82);
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}
