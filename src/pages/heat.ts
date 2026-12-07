/** 锅底受热页面：径向热流热图 + 热效率估算 */
import { getState } from '../store';
import { h, clear, labelRow, numInput, slider, pct } from '../dom';
import { getParams, getResult, initSessionFor, onSessionChange, updateParams } from '../session';

const HEAT_COLORS: [number, number, number][] = [
  [18, 32, 90],
  [40, 110, 190],
  [40, 180, 160],
  [200, 200, 70],
  [235, 120, 40],
  [220, 50, 30],
];

function heatColor(t: number): string {
  const x = Math.min(0.9999, Math.max(0, t)) * (HEAT_COLORS.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = HEAT_COLORS[i];
  const b = HEAT_COLORS[Math.min(i + 1, HEAT_COLORS.length - 1)];
  const r = Math.round(a[0] + (b[0] - a[0]) * f);
  const g = Math.round(a[1] + (b[1] - a[1]) * f);
  const bl = Math.round(a[2] + (b[2] - a[2]) * f);
  return `rgb(${r},${g},${bl})`;
}

export function renderHeatPage(root: HTMLElement): void {
  const s = getState();
  if (!getParams()) initSessionFor(s.selectedBurnerId, s.selectedGasId);
  clear(root);

  const wrap = h('div', { class: 'heat-wrap' });
  const draw = (): void => {
    clear(wrap);
    const params = getParams()!;
    const result = getResult()!;

    const controls = h('div', { class: 'card controls-card' },
      h('h2', {}, '锅具与工况'),
      h('div', { class: 'grid-2' },
        labelRow('锅底高度 (mm，0=无锅)', numInput(params.potHeight, 1, 0, 160,
          (v) => updateParams({ potHeight: v }))),
        labelRow('锅底直径 (mm)', numInput(params.potDiameter, 5, 80, 420,
          (v) => updateParams({ potDiameter: v }))),
        labelRow('一次空气比 α', slider(params.primaryAirRatio, 0.2, 1.6, 0.01,
          (v) => updateParams({ primaryAirRatio: v }))),
        labelRow('环境风速 (m/s)', slider(params.windSpeed, 0, 3, 0.05,
          (v) => updateParams({ windSpeed: v }))),
      ),
      h('div', { class: 'info-box' },
        h('strong', {}, '热效率模型'),
        h('p', { class: 'muted' },
          '以各火孔环为高斯热流斑，按面积分配吸收功率；效率受工况惩罚（黄焰 0.82 / 离焰 0.60 / 回火 0.45）、锅高匹配度与风损共同决定。'),
      ),
      h('h3', {}, '估算结果'),
      h('div', { class: 'metric-grid' },
        metricBox('估算热效率', pct(result.thermalEfficiency), result.thermalEfficiency < 0.4),
        metricBox('有效受热功率', `${result.absorbedPower.toFixed(2)} kW`),
        metricBox('平均热流密度', `${result.avgHeatFlux.toFixed(1)} kW/m²`),
        metricBox('峰值热流密度', `${result.peakHeatFlux.toFixed(1)} kW/m²`, result.peakHeatFlux > 120),
      ),
    );

    const view = h('div', { class: 'card visual-card' },
      h('h2', {}, '锅底热流分布'),
      params.potHeight <= 0
        ? h('div', { class: 'empty-tip' }, '当前未放置锅（锅底高度=0），调高锅底高度查看热流分布。')
        : h('div', { class: 'heat-visuals' },
          heatmapCanvas(result.heatProfile, params.potDiameter),
          profileSvg(result.heatProfile),
          legendBar(),
        ),
      ringHeatTable(result),
    );

    wrap.append(controls, view);
  };
  root.append(wrap);
  draw();
  onSessionChange(draw);
}

function metricBox(label: string, value: string, alarm = false): HTMLElement {
  return h('div', { class: `metric-box ${alarm ? 'alarm' : ''}` },
    h('div', { class: 'metric-value' }, value),
    h('div', { class: 'metric-label' }, label),
  );
}

/** 俯视热图：同心圆径向填色（64 个径向采样） */
function heatmapCanvas(profile: number[], potDiameter: number): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'heatmap' }) as HTMLCanvasElement;
  const size = 320;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const maxR = c - 8;
  let peak = 1;
  for (const v of profile) peak = Math.max(peak, v);
  // 从外缘向内画圆，内层覆盖外层
  for (let i = profile.length - 1; i >= 0; i--) {
    const r = maxR * (i / (profile.length - 1)) + (i === 0 ? 0.01 : 0);
    ctx.beginPath();
    ctx.arc(c, c, Math.max(0.5, r), 0, Math.PI * 2);
    ctx.fillStyle = heatColor(profile[i] / peak);
    ctx.fill();
  }
  // 锅沿
  ctx.beginPath();
  ctx.arc(c, c, maxR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(230,235,245,0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // 十字刻度
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(c - maxR, c); ctx.lineTo(c + maxR, c);
  ctx.moveTo(c, c - maxR); ctx.lineTo(c, c + maxR);
  ctx.stroke();
  ctx.fillStyle = 'rgba(230,235,245,0.85)';
  ctx.font = '12px system-ui';
  ctx.fillText(`锅底 Ø${potDiameter}mm`, 10, size - 10);
  return canvas;
}

/** 径向剖面折线 */
function profileSvg(profile: number[]): SVGSVGElement {
  const w = 340;
  const hgt = 240;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  svg.setAttribute('class', 'profile-svg');
  const pad = 34;
  const peak = Math.max(...profile, 1);
  const pts = profile.map((v, i) => {
    const x = pad + (i / (profile.length - 1)) * (w - pad * 2);
    const y = hgt - pad - (v / peak) * (hgt - pad * 2);
    return [x, y] as const;
  });
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `${path} L${pts[pts.length - 1][0].toFixed(1)},${hgt - pad} L${pts[0][0].toFixed(1)},${hgt - pad} Z`;

  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.innerHTML = `<linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="rgba(235,120,40,0.55)"/><stop offset="1" stop-color="rgba(40,110,190,0.08)"/></linearGradient>`;
  svg.append(defs);

  const areaPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  areaPath.setAttribute('d', area);
  areaPath.setAttribute('fill', 'url(#pg)');
  svg.append(areaPath);

  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  line.setAttribute('d', path);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', '#ffb066');
  line.setAttribute('stroke-width', '2.2');
  svg.append(line);

  const text = (x: number, y: number, str: string, anchor = 'middle') => {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', String(x));
    t.setAttribute('y', String(y));
    t.setAttribute('fill', '#9aa6ba');
    t.setAttribute('font-size', '11');
    t.setAttribute('text-anchor', anchor);
    t.textContent = str;
    svg.append(t);
  };
  text(w / 2, hgt - 8, '归一化半径（中心 → 锅沿）');
  text(12, hgt / 2, `峰值 ${peak.toFixed(1)}`, 'start');
  text(12, hgt - pad, '0', 'start');
  return svg;
}

function legendBar(): HTMLElement {
  return h('div', { class: 'legend' },
    h('span', { class: 'muted' }, '低'),
    ...HEAT_COLORS.map((c) => h('span', {
      class: 'legend-cell',
      style: `background:rgb(${c[0]},${c[1]},${c[2]})`,
    })),
    h('span', { class: 'muted' }, '高（kW/m²）'),
  );
}

function ringHeatTable(result: ReturnType<typeof getResult>): HTMLElement {
  if (!result) return h('div');
  return h('table', { class: 'data-table' },
    h('thead', {}, h('tr', {},
      h('th', {}, '环'), h('th', {}, '出口流速 m/s'), h('th', {}, '内锥高 mm'), h('th', {}, '工况'),
    )),
    h('tbody', {},
      ...result.rings.map((d) =>
        h('tr', {},
          h('td', {}, d.ringName),
          h('td', {}, d.exitVelocity.toFixed(3)),
          h('td', {}, d.innerConeHeight.toFixed(1)),
          h('td', {}, d.regime),
        ),
      ),
    ),
  );
}
