/** 锅底受热页: 热流分布热图(2D Canvas) + 效率估算, 数据取自最近一次仿真 */
import { REGIME_BADGE_CLASS, REGIME_LABEL } from '../sim/types';
import { getLastSimulation } from '../ui/store';
import { h, mount, fmt } from '../ui/dom';
import { navigate } from '../ui/router';

const view = (): HTMLElement => document.querySelector<HTMLElement>('#view')!;

/** 热图配色: 深蓝 → 蓝 → 绿 → 黄 → 红 */
const RAMP: [number, number, number][] = [
  [16, 24, 40],
  [29, 78, 216],
  [34, 197, 94],
  [234, 179, 8],
  [239, 68, 68],
];

function rampColor(t: number): [number, number, number] {
  const x = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = RAMP[i];
  const b = RAMP[Math.min(i + 1, RAMP.length - 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function renderHeatPage(): void {
  const last = getLastSimulation();
  const head = h('div', { class: 'page-head' },
    h('h2', {}, '锅底受热分析'),
    h('p', {}, '基于火焰冲击的高斯环带模型计算锅底热流密度分布, 并估算热效率'),
  );

  if (!last) {
    mount(view(), head, h('div', { class: 'empty' },
      '尚无仿真结果, 请先到 ',
      h('button', { class: 'small', style: 'display:inline-block;margin:0 6px', onClick: () => navigate('sim') }, '火焰仿真'),
      ' 页运行一次',
    ));
    return;
  }

  const { input, result } = last;
  const heat = result.heat;
  const canvas = document.createElement('canvas');
  const N = 480;
  canvas.width = N;
  canvas.height = N;
  canvas.style.width = '100%';
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const peak = Math.max(heat.peakFlux, 1e-6);

  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const gx = Math.floor((px / N) * heat.grid);
      const gy = Math.floor((py / N) * heat.grid);
      const v = heat.flux[gy * heat.grid + gx];
      const [r, g, b] = rampColor(v / peak);
      const o = (py * N + px) * 4;
      img.data[o] = r;
      img.data[o + 1] = g;
      img.data[o + 2] = b;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // 同心圆辅助线 + 风向标记
  ctx.strokeStyle = 'rgba(255,255,255,.25)';
  for (const frac of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.arc(N / 2, N / 2, (N / 2) * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (input.windSpeed > 0) {
    const a = (input.windDirection * Math.PI) / 180;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(N / 2, N / 2);
    ctx.lineTo(N / 2 + Math.cos(a) * N * 0.4, N / 2 + Math.sin(a) * N * 0.4);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '13px Segoe UI';
    ctx.fillText(`风 ${input.windSpeed}m/s`, 12, 22);
  }

  const effPct = (heat.efficiency * 100).toFixed(1);
  const effClass = heat.efficiency >= 0.5 ? 'ok' : heat.efficiency >= 0.4 ? 'warn-text' : 'danger-text';

  mount(view(), head,
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card heatmap-wrap' },
        h('h3', {}, '锅底热流密度分布', h('span', { class: 'sub' }, `锅径 Ø${heat.diameterMM}mm · 锅高 ${input.potHeight}mm`)),
        canvas,
        h('div', { class: 'legend' }),
        h('div', { class: 'legend-scale' },
          h('span', {}, '0'),
          h('span', {}, `峰值 ${fmt(heat.peakFlux, 1)} kW/m²`),
        ),
      ),
      h('div', { class: 'grid' },
        h('div', { class: 'card' },
          h('h3', {}, '热效率估算'),
          h('div', { style: 'font-size:34px;font-weight:700' }, h('span', { class: effClass }, `${effPct}%`)),
          h('dl', { class: 'kv', style: 'margin-top:12px' },
            h('dt', {}, '输入热负荷'), h('dd', {}, `${fmt(input.heatInput, 2)} kW`),
            h('dt', {}, '有效受热功率'), h('dd', {}, `${fmt(heat.absorbedKW, 2)} kW`),
            h('dt', {}, '平均热流密度'), h('dd', {}, `${fmt(heat.meanFlux, 2)} kW/m²`),
            h('dt', {}, '峰值热流密度'), h('dd', {}, `${fmt(heat.peakFlux, 2)} kW/m²`),
            h('dt', {}, '当前工况'), h('dd', {}, h('span', { class: `badge ${REGIME_BADGE_CLASS[result.regime]}` }, REGIME_LABEL[result.regime])),
          ),
          h('p', { class: 'muted' }, '大气式台式灶典型热效率区间 50%–62%; 离焰/回火时燃烧不稳, 模型按工况系数折减'),
        ),
        h('div', { class: 'card' },
          h('h3', {}, '径向热流剖面'),
          radialProfileCanvas(heat),
        ),
      ),
    ),
  );
}

function radialProfileCanvas(heat: { grid: number; flux: number[]; diameterMM: number; peakFlux: number }): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 460;
  c.height = 220;
  c.style.width = '100%';
  const ctx = c.getContext('2d')!;
  const g = heat.grid;
  const half = g / 2;
  const bins = 24;
  const profile = new Array<number>(bins).fill(0);
  const counts = new Array<number>(bins).fill(0);
  for (let y = 0; y < g; y++) {
    for (let x = 0; x < g; x++) {
      const dx = x + 0.5 - half;
      const dy = y + 0.5 - half;
      const r = Math.hypot(dx, dy) / half; // 0..1
      const bin = Math.min(bins - 1, Math.floor(r * bins));
      profile[bin] += heat.flux[y * g + x];
      counts[bin]++;
    }
  }
  const vals = profile.map((v, i) => v / Math.max(counts[i], 1));
  const maxV = Math.max(...vals, 1e-6);

  ctx.strokeStyle = '#2a3340';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = 20 + i * 42;
    ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(440, y); ctx.stroke();
  }
  ctx.strokeStyle = '#4f9cff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  vals.forEach((v, i) => {
    const x = 40 + (i / (bins - 1)) * 400;
    const y = 190 - (v / maxV) * 160;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  // 填充
  ctx.lineTo(440, 190);
  ctx.lineTo(40, 190);
  ctx.closePath();
  ctx.fillStyle = 'rgba(79,156,255,.15)';
  ctx.fill();

  ctx.fillStyle = '#6b7785';
  ctx.font = '11px Segoe UI';
  ctx.fillText('中心', 40, 212);
  ctx.fillText(`锅沿 Ø${heat.diameterMM}mm`, 370, 212);
  ctx.fillText(`峰值 ${heat.peakFlux.toFixed(1)} kW/m²`, 40, 14);
  return c;
}
