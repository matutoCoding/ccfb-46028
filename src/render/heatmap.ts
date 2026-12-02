// 锅底热流密度热图 + 径向剖面曲线渲染
import type { HeatField, SimParams, SimulationResult } from '../core/types';
import { clamp, deg2rad } from '../core/rng';

type RGB = [number, number, number];
const CMAP: { t: number; c: RGB }[] = [
  { t: 0.0, c: [10, 26, 63] },
  { t: 0.18, c: [29, 78, 216] },
  { t: 0.38, c: [14, 165, 233] },
  { t: 0.55, c: [34, 197, 94] },
  { t: 0.72, c: [250, 204, 21] },
  { t: 0.86, c: [249, 115, 22] },
  { t: 1.0, c: [239, 68, 68] },
];

export function heatColor(t: number): RGB {
  const x = clamp(t, 0, 1);
  for (let i = 1; i < CMAP.length; i++) {
    if (x <= CMAP[i].t) {
      const a = CMAP[i - 1];
      const b = CMAP[i];
      const k = (x - a.t) / (b.t - a.t);
      return [
        Math.round(a.c[0] + (b.c[0] - a.c[0]) * k),
        Math.round(a.c[1] + (b.c[1] - a.c[1]) * k),
        Math.round(a.c[2] + (b.c[2] - a.c[2]) * k),
      ];
    }
  }
  return CMAP[CMAP.length - 1].c;
}

export interface HeatmapOverlay {
  params: SimParams;
  result: SimulationResult;
}

export function drawHeatmap(canvas: HTMLCanvasElement, heat: HeatField, overlay?: HeatmapOverlay): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(220, rect.width || 480);
  const H = Math.max(220, rect.height || W);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#070b15';
  ctx.fillRect(0, 0, W, H);

  const RES = heat.resolution;
  const extent = heat.extentMm;
  // 离屏低分辨率场 -> 放大平滑
  const off = document.createElement('canvas');
  off.width = RES;
  off.height = RES;
  const octx = off.getContext('2d')!;
  const img = octx.createImageData(RES, RES);
  const vMax = Math.max(heat.maxKwM2, 1);
  for (let iy = 0; iy < RES; iy++) {
    for (let ix = 0; ix < RES; ix++) {
      const i = iy * RES + ix;
      const x = -extent + ((ix + 0.5) / RES) * 2 * extent;
      const y = -extent + ((iy + 0.5) / RES) * 2 * extent;
      const inside = Math.hypot(x, y) <= extent;
      const p = i * 4;
      if (!inside) {
        img.data[p + 3] = 0;
        continue;
      }
      const t = Math.pow(clamp(heat.q[i] / vMax, 0, 1), 0.72);
      const [r, g, b] = heatColor(t);
      img.data[p] = r;
      img.data[p + 1] = g;
      img.data[p + 2] = b;
      img.data[p + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  const side = Math.min(W, H);
  const ox = (W - side) / 2;
  const oy = (H - side) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(off, ox, oy, side, side);

  const mm2px = side / (2 * extent);
  const cx = ox + side / 2;
  const cy = oy + side / 2;

  // 锅底边界
  ctx.strokeStyle = 'rgba(230,240,255,0.75)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.arc(cx, cy, extent * mm2px, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  if (overlay) {
    const { params, result } = overlay;
    // 内外环火孔圆（含倾角偏移后的落点半径）
    for (const r of result.rings) {
      if (!r.enabled) continue;
      const spec = r.id === 'outer' ? params.burner.outer : params.burner.inner;
      const rImp = spec.radiusMm + r.tiltOffsetMm;
      ctx.strokeStyle = r.regime === 'blue' ? 'rgba(125,211,252,0.85)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, rImp * mm2px, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(230,245,255,0.9)';
      ctx.font = '600 11px "Segoe UI","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${r.label} R${Math.round(rImp)}`, cx + rImp * mm2px + 5, cy - rImp * mm2px - 4);
    }
    // 风向箭头
    if (params.windSpeed > 0.05) {
      const a = deg2rad(params.windDirDeg);
      const len = clamp(26 + params.windSpeed * 9, 30, 90) * mm2px * 0.5;
      const ax = cx + Math.cos(a) * len;
      const ay = cy + Math.sin(a) * len;
      ctx.strokeStyle = '#7dd3fc';
      ctx.fillStyle = '#7dd3fc';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - Math.cos(a - 0.42) * 11, ay - Math.sin(a - 0.42) * 11);
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - Math.cos(a + 0.42) * 11, ay - Math.sin(a + 0.42) * 11);
      ctx.stroke();
      ctx.font = '700 12px Consolas,monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`风 ${params.windSpeed.toFixed(1)}m/s`, ax + Math.cos(a) * 26, ay + Math.sin(a) * 26 + 4);
    }
    // 峰值点
    if (heat.peakRadiusMm > 0) {
      // 峰值位置取径向剖面近似方向不可得，画中心热斑标记在峰值半径处不定位角度，改用最大网格点由调用方? 这里画环标记
    }
  }

  // 角标
  ctx.fillStyle = 'rgba(200,215,245,0.75)';
  ctx.font = '11px Consolas,monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`锅底半径 R=${extent}mm · 网格 ${RES}×${RES}`, 12, H - 12);
}

/** 径向热流剖面折线图 */
export function drawRadialProfile(canvas: HTMLCanvasElement, heat: HeatField): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(260, rect.width || 520);
  const H = Math.max(160, rect.height || 220);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const padL = 52;
  const padR = 14;
  const padT = 14;
  const padB = 30;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const data = heat.radial;
  const xMax = heat.extentMm;
  const yMax = Math.max(heat.maxKwM2 * 1.08, 10);

  // 网格
  ctx.strokeStyle = 'rgba(120,150,210,0.12)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#7482a6';
  ctx.font = '10.5px Consolas,monospace';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = padT + ph - (i / 4) * ph;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    ctx.fillText((yMax * i) / 4 >= 100 ? `${Math.round((yMax * i) / 4)}` : ((yMax * i) / 4).toFixed(0), padL - 8, y + 3);
  }
  ctx.textAlign = 'center';
  for (let i = 0; i <= 5; i++) {
    const x = padL + (i / 5) * pw;
    const r = (xMax * i) / 5;
    ctx.fillText(`${Math.round(r)}`, x, H - padB + 16);
  }
  // 轴标签
  ctx.fillStyle = '#aab6d4';
  ctx.font = '11px "Segoe UI","Microsoft YaHei",sans-serif';
  ctx.fillText('距锅底中心半径 mm', padL + pw / 2, H - 4);
  ctx.save();
  ctx.translate(14, padT + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('热流密度 kW/m²', 0, 0);
  ctx.restore();

  // 面积填充 + 线
  const pts = data.map((d) => ({
    x: padL + (d.rMm / xMax) * pw,
    y: padT + ph - clamp(d.qKwM2 / yMax, 0, 1) * ph,
  }));
  const grad = ctx.createLinearGradient(0, padT, 0, padT + ph);
  grad.addColorStop(0, 'rgba(251,146,60,0.45)');
  grad.addColorStop(1, 'rgba(251,146,60,0.02)');
  ctx.beginPath();
  ctx.moveTo(pts[0].x, padT + ph);
  pts.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.lineTo(pts[pts.length - 1].x, padT + ph);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // 峰点
  const peak = data.reduce((a, b) => (b.qKwM2 > a.qKwM2 ? b : a), data[0]);
  const px = padL + (peak.rMm / xMax) * pw;
  const py = padT + ph - clamp(peak.qKwM2 / yMax, 0, 1) * ph;
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(px, py, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fde68a';
  ctx.font = '600 11px Consolas,monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`峰 ${peak.qKwM2}`, px + 8, py - 8);
}

export interface BarItem {
  label: string;
  value: number;
  color?: string;
  display?: string;
}

/** 通用柱状图（对比报告用） */
export function drawBarChart(canvas: HTMLCanvasElement, items: BarItem[], opts: { unit?: string; color?: string; max?: number } = {}): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(260, rect.width || 420);
  const H = Math.max(180, rect.height || 240);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const padL = 44;
  const padR = 12;
  const padT = 18;
  const padB = 58;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const max = opts.max ?? Math.max(...items.map((i) => i.value), 1) * 1.15;
  ctx.strokeStyle = 'rgba(120,150,210,0.12)';
  ctx.fillStyle = '#7482a6';
  ctx.font = '10.5px Consolas,monospace';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = padT + ph - (i / 4) * ph;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    ctx.fillText((max * i) / 4 >= 100 ? Math.round((max * i) / 4).toString() : ((max * i) / 4).toFixed(1), padL - 7, y + 3);
  }
  const n = items.length;
  const slot = pw / Math.max(n, 1);
  const bw = Math.min(46, slot * 0.56);
  items.forEach((it, i) => {
    const x = padL + slot * i + slot / 2;
    const h = clamp(it.value / max, 0, 1) * ph;
    const y = padT + ph - h;
    const color = it.color ?? opts.color ?? '#38bdf8';
    const g = ctx.createLinearGradient(0, y, 0, padT + ph);
    g.addColorStop(0, color);
    g.addColorStop(1, color + '33');
    ctx.fillStyle = g;
    const r = 5;
    ctx.beginPath();
    ctx.roundRect(x - bw / 2, y, bw, h, [r, r, 0, 0]);
    ctx.fill();
    ctx.fillStyle = '#e8eefc';
    ctx.font = '700 11.5px Consolas,monospace';
    ctx.textAlign = 'center';
    ctx.fillText(it.display ?? it.value.toFixed(1), x, y - 6);
    // 标签（可能长，换行/截断）
    ctx.fillStyle = '#aab6d4';
    ctx.font = '11px "Segoe UI","Microsoft YaHei",sans-serif';
    const label = it.label.length > 8 ? it.label.slice(0, 7) + '…' : it.label;
    ctx.save();
    ctx.translate(x, padT + ph + 8);
    ctx.rotate(-0.32);
    ctx.textAlign = 'right';
    ctx.fillText(label, 0, 10);
    ctx.restore();
  });
}
