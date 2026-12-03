// 锅底热流分布热图（Canvas2D，确定性渲染）
import type { SimulationResult } from '../types';
import { clamp } from '../util';

// 蓝 -> 青 -> 绿 -> 黄 -> 红 热力色带
const RAMP: [number, number, number][] = [
  [24, 48, 120],
  [30, 120, 200],
  [40, 185, 170],
  [120, 210, 90],
  [240, 210, 60],
  [235, 120, 40],
  [210, 40, 30],
];

function rampColor(t: number): [number, number, number] {
  const x = clamp(t, 0, 1) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  const a = RAMP[i];
  const b = RAMP[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function drawHeatMap(
  canvas: HTMLCanvasElement,
  result: SimulationResult,
  opts: { showScale?: boolean } = {},
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const size = Math.min(rect.width, rect.height);
  const px = Math.max(2, Math.floor(size * dpr));
  if (canvas.width !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = px / dpr;
  const n = result.gridSize;
  const cell = css / n;
  const peak = Math.max(result.peakFlux, 1e-6);

  // 底
  ctx.fillStyle = '#0c0f16';
  ctx.fillRect(0, 0, css, css);

  for (const s of result.heatMap) {
    const ix = Math.round((s.x + result.gridRadius) / (2 * result.gridRadius) * (n - 1));
    const iy = n - 1 - Math.round((s.y + result.gridRadius) / (2 * result.gridRadius) * (n - 1));
    const [rr, gg, bb] = rampColor(s.flux / peak);
    ctx.fillStyle = `rgb(${rr | 0},${gg | 0},${bb | 0})`;
    ctx.fillRect(ix * cell, iy * cell, cell + 0.5, cell + 0.5);
  }

  // 锅底轮廓
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(css / 2, css / 2, css * 0.46, 0, Math.PI * 2);
  ctx.stroke();

  // 中心十字
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.moveTo(css / 2, 4);
  ctx.lineTo(css / 2, css - 4);
  ctx.moveTo(4, css / 2);
  ctx.lineTo(css - 4, css / 2);
  ctx.stroke();

  // 坐标标注
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '10px system-ui';
  ctx.fillText(`±${result.gridRadius.toFixed(0)} mm`, 6, css - 6);

  if (opts.showScale !== false) {
    // 色带
    const barW = 12;
    const barH = css * 0.6;
    const bx = css - barW - 8;
    const by = (css - barH) / 2;
    for (let i = 0; i < 40; i++) {
      const t = 1 - i / 39;
      const [rr, gg, bb] = rampColor(t);
      ctx.fillStyle = `rgb(${rr | 0},${gg | 0},${bb | 0})`;
      ctx.fillRect(bx, by + (i * barH) / 40, barW, barH / 40 + 0.5);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.strokeRect(bx, by, barW, barH);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '10px system-ui';
    ctx.fillText(`${peak.toFixed(1)}`, bx - 4, by - 3);
    ctx.fillText('0', bx - 4, by + barH + 12);
    ctx.save();
    ctx.translate(bx + barW + 14, by + barH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText('kW/m²', 0, 0);
    ctx.restore();
  }
}
