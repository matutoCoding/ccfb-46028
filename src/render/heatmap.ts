// ============================================================
// 锅底热流场热力图绘制（Canvas2D ImageData 着色 + 叠加层）
// 色标：黑蓝 -> 蓝 -> 青 -> 绿 -> 黄 -> 橙 -> 红 -> 白热
// ============================================================
import type { HeatField } from '../core/types';

/** inferno 近似色标 t∈[0,1] -> [r,g,b] 0..255 */
export function heatColor(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t));
  // 分段控制点
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [6, 8, 24]],
    [0.18, [20, 40, 110]],
    [0.36, [20, 110, 200]],
    [0.52, [0, 200, 210]],
    [0.66, [60, 220, 120]],
    [0.78, [240, 220, 60]],
    [0.9, [240, 110, 20]],
    [1.0, [255, 245, 220]],
  ];
  for (let k = 0; k < stops.length - 1; k++) {
    const [t0, c0] = stops[k];
    const [t1, c1] = stops[k + 1];
    if (x >= t0 && x <= t1) {
      const f = (x - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

export interface HeatDrawOpts {
  /** 归一化上限 W/m²（默认取 max 的 95 分位附近由调用方给） */
  maxQ?: number;
  showPotCircle?: boolean;
  showRings?: boolean;
  ringRadii?: number[];
  windAngle?: number;
  windSpeed?: number;
}

/**
 * 把 HeatField 画到 canvas（canvas 尺寸由调用方设定，CSS 拉伸即可）。
 * 热场网格为 N×N，坐标范围 [-extent, extent]。
 */
export function drawHeatmap(canvas: HTMLCanvasElement, heat: HeatField, opts: HeatDrawOpts = {}): void {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const N = heat.grid;
  const extent = heat.extent;
  const maxQ = opts.maxQ ?? heat.max;

  // 离屏低分辨率 ImageData 着色后放大（平滑）
  const off = document.createElement('canvas');
  off.width = N;
  off.height = N;
  const octx = off.getContext('2d')!;
  const img = octx.createImageData(N, N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const q = heat.values[j * N + i];
      const t = maxQ > 0 ? Math.pow(Math.min(1, q / maxQ), 0.75) : 0;
      const [r, g, b] = heatColor(t);
      const k = (j * N + i) * 4;
      img.data[k] = r;
      img.data[k + 1] = g;
      img.data[k + 2] = b;
      // 锅外透明
      const x = -extent + (i + 0.5) * ((2 * extent) / N);
      const z = -extent + (j + 0.5) * ((2 * extent) / N);
      img.data[k + 3] = Math.hypot(x, z) <= extent ? 255 : 0;
    }
  }
  octx.putImageData(img, 0, 0);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // 方形区域居中绘制
  const side = Math.min(W, H);
  const ox = (W - side) / 2;
  const oy = (H - side) / 2;
  ctx.drawImage(off, ox, oy, side, side);
  ctx.restore();

  const mmToPx = side / (2 * extent);
  const cx = ox + side / 2;
  const cy = oy + side / 2;
  const toX = (xMM: number) => cx + xMM * mmToPx;
  const toY = (zMM: number) => cy + zMM * mmToPx;

  // 锅底圆边界
  if (opts.showPotCircle !== false) {
    ctx.strokeStyle = 'rgba(220,235,255,0.75)';
    ctx.lineWidth = Math.max(1.5, W / 300);
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, extent * mmToPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 环冲击半径
  if (opts.showRings && opts.ringRadii) {
    for (const r of opts.ringRadii) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = Math.max(1, W / 500);
      ctx.beginPath();
      ctx.arc(cx, cy, r * mmToPx, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 风向箭头（俯视）
  if (opts.windSpeed && opts.windSpeed > 0.2) {
    const a = ((opts.windAngle ?? 0) * Math.PI) / 180;
    const len = Math.min(extent * 0.5, 26 + opts.windSpeed * 6) * mmToPx;
    const ax = Math.cos(a);
    const az = Math.sin(a);
    const x0 = cx - ax * len * 0.5;
    const y0 = cy - az * len * 0.5;
    const x1 = cx + ax * len * 0.5;
    const y1 = cy + az * len * 0.5;
    ctx.strokeStyle = 'rgba(126,240,212,0.95)';
    ctx.fillStyle = 'rgba(126,240,212,0.95)';
    ctx.lineWidth = Math.max(2, W / 260);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    const head = 8 + opts.windSpeed;
    const ha = Math.atan2(y1 - y0, x1 - x0);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - head * Math.cos(ha - 0.4), y1 - head * Math.sin(ha - 0.4));
    ctx.lineTo(x1 - head * Math.cos(ha + 0.4), y1 - head * Math.sin(ha + 0.4));
    ctx.closePath();
    ctx.fill();
  }

  // 中心十字
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy);
  ctx.lineTo(cx + 8, cy);
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx, cy + 8);
  ctx.stroke();
  void toX;
  void toY;
}

/** 绘制径向剖面折线图到 canvas（r 轴 mm，q 轴 W/m²） */
export function drawRadialProfile(canvas: HTMLCanvasElement, heat: HeatField): void {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const padL = 56;
  const padR = 12;
  const padT = 14;
  const padB = 30;
  const pw = W - padL - padR;
  const ph = H - padT - padB;

  const qMax = Math.max(1, heat.max);
  const rMax = heat.extent;

  // 网格 + y 轴刻度
  ctx.strokeStyle = 'rgba(140,170,210,0.18)';
  ctx.fillStyle = 'rgba(170,195,225,0.75)';
  ctx.font = '11px ui-monospace, Consolas, monospace';
  ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const y = padT + ph - (k / 4) * ph;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    const qv = (qMax * k) / 4;
    ctx.fillText(qv >= 1000 ? `${(qv / 1000).toFixed(1)}k` : qv.toFixed(0), 6, y + 4);
  }
  // x 轴刻度
  for (let k = 0; k <= 4; k++) {
    const r = (rMax * k) / 4;
    const x = padL + (k / 4) * pw;
    ctx.fillText(`${r.toFixed(0)}`, x - 8, H - 10);
  }
  // 轴标题
  ctx.fillStyle = 'rgba(170,195,225,0.9)';
  ctx.fillText('热流密度 W/m²', 8, 12);
  ctx.fillText('半径 r / mm', W - padR - 70, H - 12);

  // 面积填充 + 线
  const pts = heat.radial;
  const xAt = (r: number) => padL + (r / rMax) * pw;
  const yAt = (q: number) => padT + ph - (q / qMax) * ph;
  const grad = ctx.createLinearGradient(0, padT, 0, padT + ph);
  grad.addColorStop(0, 'rgba(255,150,40,0.55)');
  grad.addColorStop(1, 'rgba(255,150,40,0.02)');
  ctx.beginPath();
  ctx.moveTo(xAt(pts[0].r), padT + ph);
  for (const p of pts) ctx.lineTo(xAt(p.r), yAt(p.q));
  ctx.lineTo(xAt(pts[pts.length - 1].r), padT + ph);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xAt(p.r);
    const y = yAt(p.q);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#ffb63d';
  ctx.lineWidth = 2;
  ctx.stroke();
}
