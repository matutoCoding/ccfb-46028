// ============================================================
// Canvas 图表：锅底热流热图（turbo 风格 LUT）、径向剖面曲线、
// 多系列分组柱状对比。全部为确定性绘制。
// ============================================================
import type { HeatResult, RadialProfile } from '../core/types';
import { clamp } from '../core/rng';

/** turbo 近似色带（0..1 → rgb） */
export function turbo(t: number): [number, number, number] {
  t = clamp(t, 0, 1);
  // 分段控制点（近似 Google turbo）
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [30, 12, 120]],
    [0.15, [40, 80, 220]],
    [0.35, [20, 180, 230]],
    [0.5, [30, 220, 140]],
    [0.62, [160, 230, 60]],
    [0.75, [250, 200, 40]],
    [0.88, [240, 110, 30]],
    [1.0, [120, 10, 20]],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t >= t0 && t <= t1) {
      const k = (t - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * k),
        Math.round(c0[1] + (c1[1] - c0[1]) * k),
        Math.round(c0[2] + (c1[2] - c0[2]) * k),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

export interface HeatmapOptions {
  /** 风向量（画风向箭头） */
  windVec?: [number, number];
  windSpeed?: number;
  showRingMarkers?: boolean;
  ringRadii?: number[];
  ringColors?: string[];
}

export function drawHeatmap(canvas: HTMLCanvasElement, heat: HeatResult, opts: HeatmapOptions = {}): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 600;
  const cssH = canvas.clientHeight || cssW;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = cssW;
  const H = cssH;
  ctx.clearRect(0, 0, W, H);

  const N = heat.grid.size;
  const D = heat.grid.domainMm;
  const margin = 34;
  const plot = Math.min(W, H) - margin * 2;
  const ox = (W - plot) / 2;
  const oy = (H - plot) / 2;
  const toX = (mm: number) => ox + ((mm + D / 2) / D) * plot;
  const toY = (mm: number) => oy + ((mm + D / 2) / D) * plot;

  // 热图离屏 ImageData（N×N），放大平滑
  const off = document.createElement('canvas');
  off.width = N;
  off.height = N;
  const octx = off.getContext('2d');
  if (!octx) return;
  const img = octx.createImageData(N, N);
  const max = heat.maxFlux || 1;
  // 用 0.92 分位做色标上限，避免单点压扁整体
  const sorted = Array.from(heat.grid.flux).sort((a, b) => a - b);
  const p92 = sorted[Math.floor(sorted.length * 0.92)] || max;
  const scaleMax = Math.max(p92, max * 0.25);
  for (let i = 0; i < N * N; i++) {
    const v = heat.grid.flux[i];
    const t = Math.pow(clamp(v / scaleMax, 0, 1), 0.85);
    const [r, g, b] = turbo(t);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(off, ox, oy, plot, plot);

  // 锅底圆盘边界
  const potR = plot / 2;
  ctx.strokeStyle = 'rgba(226,232,240,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ox + plot / 2, oy + plot / 2, potR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(226,232,240,0.25)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(ox, oy, plot, plot);
  ctx.setLineDash([]);

  // 环标记
  if (opts.showRingMarkers && opts.ringRadii) {
    opts.ringRadii.forEach((r, i) => {
      const rr = (r / D) * plot;
      ctx.strokeStyle = opts.ringColors?.[i] ?? 'rgba(125,211,252,0.7)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(ox + plot / 2, oy + plot / 2, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  // 中心十字
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1;
  const cxp = ox + plot / 2;
  const cyp = oy + plot / 2;
  ctx.beginPath();
  ctx.moveTo(cxp - 7, cyp); ctx.lineTo(cxp + 7, cyp);
  ctx.moveTo(cxp, cyp - 7); ctx.lineTo(cxp, cyp + 7);
  ctx.stroke();

  // 热点
  // hotSpotOffset 只有模长，方向用质心不可得时退化为风偏移方向；这里用网格质心重算方向
  let sx = 0, sz = 0, sw = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = heat.grid.flux[j * N + i];
    if (q > 0) { sx += heat.grid.coords[i] * q; sz += heat.grid.coords[j] * q; sw += q; }
  }
  if (sw > 0) {
    const hx = sx / sw;
    const hz = sz / sw;
    const px = toX(hx);
    const py = toY(hz);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '11px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`热点 ${heat.hotSpotOffset.toFixed(1)}mm`, px + 9, py - 8);
  }

  // 风向箭头
  if (opts.windVec && (opts.windSpeed ?? 0) > 0.3) {
    const [wx, wz] = opts.windVec;
    const ax = ox + plot - 18;
    const ay = oy + 20;
    const len = 26 + (opts.windSpeed ?? 0) * 3;
    ctx.strokeStyle = '#7dd3fc';
    ctx.fillStyle = '#7dd3fc';
    ctx.lineWidth = 2;
    // 屏幕坐标：世界 z → canvas y 同向（toY 中 mm+D/2 映射，z 增大→y 增大）
    const ex = ax + wx * len;
    const ey = ay + wz * len;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.stroke();
    const ang = Math.atan2(ey - ay, ex - ax);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - 8 * Math.cos(ang - 0.4), ey - 8 * Math.sin(ang - 0.4));
    ctx.lineTo(ex - 8 * Math.cos(ang + 0.4), ey - 8 * Math.sin(ang + 0.4));
    ctx.closePath(); ctx.fill();
    ctx.font = '11px "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`风 ${(opts.windSpeed ?? 0).toFixed(1)}m/s`, ax - 8, ay + 4);
  }

  // 色标条
  const barW = 12;
  const barH = plot * 0.5;
  const bx = W - margin + 8;
  const by = oy + plot - barH;
  for (let y = 0; y < barH; y++) {
    const t = 1 - y / barH;
    const [r, g, b] = turbo(t);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(bx, by + y, barW, 1);
  }
  ctx.strokeStyle = 'rgba(226,232,240,0.5)';
  ctx.strokeRect(bx, by, barW, barH);
  ctx.fillStyle = '#9fb0c7';
  ctx.font = '10.5px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${scaleMax.toFixed(0)}`, bx + barW + 4, by + 4);
  ctx.fillText('0', bx + barW + 4, by + barH);
  ctx.save();
  ctx.translate(bx + barW + 26, by + barH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText('热流密度 kW/m²', 0, 0);
  ctx.restore();

  // 尺寸标注
  ctx.fillStyle = '#9fb0c7';
  ctx.font = '11px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`锅底 Φ${D.toFixed(0)} mm`, ox + plot / 2, H - 10);
}

export function drawRadialChart(canvas: HTMLCanvasElement, p: RadialProfile): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.clientWidth || 600;
  const H = canvas.clientHeight || 240;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const padL = 52, padR = 16, padT = 16, padB = 34;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const rMax = p.r[p.r.length - 1] || 1;
  const all = [...p.mean, ...p.upwind, ...p.downwind];
  const yMax = Math.max(...all, 1) * 1.12;

  const X = (r: number) => padL + (r / rMax) * pw;
  const Y = (q: number) => padT + ph - (q / yMax) * ph;

  // 网格 + Y 轴刻度
  ctx.strokeStyle = 'rgba(148,163,184,0.14)';
  ctx.fillStyle = '#7d8da6';
  ctx.font = '10.5px Consolas, monospace';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const q = (yMax * i) / 4;
    const y = Y(q);
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(q >= 100 ? q.toFixed(0) : q.toFixed(1), padL - 7, y + 3);
  }
  // X 刻度
  ctx.textAlign = 'center';
  for (let i = 0; i <= 5; i++) {
    const r = (rMax * i) / 5;
    const x = X(r);
    ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + ph);
    ctx.strokeStyle = 'rgba(148,163,184,0.08)';
    ctx.stroke();
    ctx.fillStyle = '#7d8da6';
    ctx.fillText(r.toFixed(0), x, H - padB + 16);
  }
  // 轴标题
  ctx.fillStyle = '#9fb0c7';
  ctx.font = '11px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('距锅底中心半径 r (mm)', padL + pw / 2, H - 6);
  ctx.save();
  ctx.translate(14, padT + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('热流 kW/m²', 0, 0);
  ctx.restore();

  const series: Array<{ data: number[]; color: string; label: string; width: number }> = [
    { data: p.downwind, color: '#fb923c', label: '下风侧', width: 1.6 },
    { data: p.upwind, color: '#60a5fa', label: '迎风侧', width: 1.6 },
    { data: p.mean, color: '#38bdf8', label: '周向平均', width: 2.4 },
  ];
  for (const s of series) {
    ctx.beginPath();
    s.data.forEach((q, i) => {
      const x = X(p.r[i]);
      const y = Y(q);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // 图例
  let lx = padL + 8;
  const ly = padT + 12;
  ctx.font = '11px "Segoe UI", sans-serif';
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 16, ly); ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText(s.label, lx + 21, ly + 4);
    lx += 21 + ctx.measureText(s.label).width + 18;
  }
}

export interface BarSeries {
  name: string;
  color: string;
  values: number[];
}

/** 分组柱状对比：categories × series */
export function drawBarGroups(canvas: HTMLCanvasElement, categories: string[], series: BarSeries[], opts: { unit?: string; normalize?: boolean } = {}): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.clientWidth || 800;
  const H = canvas.clientHeight || 260;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const padL = 46, padR = 14, padT = 26, padB = 56;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const maxV = Math.max(...series.flatMap((s) => s.values), 1) * 1.12;
  const Y = (v: number) => padT + ph - (v / maxV) * ph;

  ctx.strokeStyle = 'rgba(148,163,184,0.14)';
  ctx.fillStyle = '#7d8da6';
  ctx.font = '10.5px Consolas, monospace';
  for (let i = 0; i <= 4; i++) {
    const v = (maxV * i) / 4;
    const y = Y(v);
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(v >= 100 ? v.toFixed(0) : v.toFixed(1), padL - 6, y + 3);
  }

  const groupW = pw / categories.length;
  const barW = Math.min(26, (groupW * 0.7) / Math.max(1, series.length));
  categories.forEach((cat, ci) => {
    const gx = padL + groupW * ci + groupW / 2;
    series.forEach((s, si) => {
      const v = s.values[ci] ?? 0;
      const bx = gx - (series.length * barW) / 2 + si * barW + 1;
      const by = Y(v);
      const grad = ctx.createLinearGradient(0, by, 0, padT + ph);
      grad.addColorStop(0, s.color);
      grad.addColorStop(1, s.color + '55');
      ctx.fillStyle = grad;
      const r = 3;
      ctx.beginPath();
      ctx.roundRect?.(bx, by, barW - 2, padT + ph - by, [r, r, 0, 0]);
      if (!ctx.roundRect) ctx.rect(bx, by, barW - 2, padT + ph - by);
      ctx.fill();
      // 数值
      ctx.fillStyle = '#dbe7f5';
      ctx.font = '10px Consolas, monospace';
      ctx.textAlign = 'center';
      const label = opts.normalize ? `${(v * 100).toFixed(0)}` : v.toFixed(v < 10 ? 1 : 0);
      ctx.fillText(label, bx + (barW - 2) / 2, by - 4);
    });
    // 类别标签（可能较长，换行/旋转）
    ctx.fillStyle = '#9fb0c7';
    ctx.font = '11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    const label = cat.length > 10 ? cat.slice(0, 9) + '…' : cat;
    ctx.fillText(label, gx, H - padB + 16);
    if (cat.length > 10) {
      ctx.fillStyle = '#64748b';
      ctx.fillText(cat.slice(9, 18), gx, H - padB + 30);
    }
  });

  // 图例
  let lx = padL + 4;
  const ly = 12;
  ctx.font = '11px "Segoe UI", sans-serif';
  for (const s of series) {
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, ly - 8, 12, 12);
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText(s.name, lx + 17, ly + 2);
    lx += 24 + ctx.measureText(s.name).width + 16;
  }
}
