// 锅底受热页：热流分布热图 + 效率估算，参数与仿真页 URL 联动
import { runSimulation } from '../core/physics';
import { findBurner, findGas, findLayout, getState } from '../state';
import type { ExperimentInput } from '../types';
import { fmt, h } from '../util';
import { btn, card, conditionBadge, emptyHint, field, numberInput, select } from '../ui';
import { drawHeatMap } from '../render/heatmap';
import { navigate } from '../router';

/** 热图网格上的面积加权平均热流（网格内每格面积相同，等价于算术平均） */
function avgFlux(result: ReturnType<typeof runSimulation>): number {
  if (result.heatMap.length === 0) return 0;
  return result.heatMap.reduce((a, s) => a + s.flux, 0) / result.heatMap.length;
}

export function renderHeat(params: Record<string, string>): HTMLElement {
  const s = getState();
  const page = h('div', { className: 'page' });
  if (s.burners.length === 0 || s.gases.length === 0) {
    page.appendChild(emptyHint('请先建立炉头与气源数据'));
    return page;
  }

  const burnerId = params.burner && findBurner(params.burner) ? params.burner : s.burners[0].id;
  const layouts = s.layouts.filter((l) => l.burnerId === burnerId);
  const input: ExperimentInput = {
    burnerId,
    gasId: params.gas && findGas(params.gas) ? params.gas : s.gases[0].id,
    layoutId: params.layout && findLayout(params.layout) ? params.layout : (layouts[0]?.id ?? ''),
    primaryAirRatio: Number(params.lam ?? 0.6),
    windSpeed: Number(params.wind ?? 0),
    windDirection: Number(params.wdir ?? 0),
    potDistance: Number(params.pot ?? 26),
  };

  page.appendChild(
    h('div', { className: 'page-head' },
      h('div', {}, h('h2', { text: '锅底受热分析' }),
        h('p', { text: '高斯核叠加模型估算锅底热流密度分布与热效率，与火焰仿真共用同一物理引擎与参数' })),
    ),
  );

  const burnerSel = select(s.burners.map((b) => ({ value: b.id, label: b.name })), input.burnerId);
  const gasSel = select(s.gases.map((g) => ({ value: g.id, label: g.name })), input.gasId);
  const layoutSel = select(layouts.map((l) => ({ value: l.id, label: l.name })), input.layoutId);
  const lamIn = numberInput(input.primaryAirRatio, 0.01, 0.05, 1.2);
  const windIn = numberInput(input.windSpeed, 0.1, 0, 8);
  const potIn = numberInput(input.potDistance, 1, 5, 80);

  const heatCanvas = h('canvas', { className: 'heat-canvas' }) as HTMLCanvasElement;
  const summaryBox = h('div', { className: 'metric-box' });
  const sliceBox = h('canvas', { className: 'slice-canvas' }) as HTMLCanvasElement;

  const heatCard = card('锅底热流分布（俯视）', heatCanvas, h('div', { className: 'slice-wrap' }, h('div', { className: 'slice-title', text: '中心剖面热流密度' }), sliceBox));
  const rightCol = h('div', { className: 'heat-right' },
    card('参数',
      field('炉头', burnerSel), field('气源', gasSel), field('火孔布置', layoutSel),
      field('一次空气系数 λ', lamIn), field('风速 (m/s)', windIn), field('锅距 (mm)', potIn),
    ),
    card('热工指标', summaryBox),
  );
  const split = h('div', { className: 'heat-split' }, heatCard, rightCol);
  page.appendChild(split);

  const toSim = btn('← 回到火焰仿真');
  toSim.addEventListener('click', () => navigate('simulation', { burner: input.burnerId, layout: input.layoutId }));
  page.appendChild(h('div', { className: 'page-actions' }, toSim));

  function drawSlice(result: ReturnType<typeof runSimulation>) {
    const ctx = sliceBox.getContext('2d')!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 520;
    const H = 150;
    sliceBox.style.width = '100%';
    sliceBox.style.height = `${H}px`;
    sliceBox.width = W * dpr;
    sliceBox.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // 取 y≈0 行的剖面
    const n = result.gridSize;
    const row = result.heatMap.filter((sm) => Math.abs(sm.y) < (2 * result.gridRadius) / n);
    const pts = row.sort((a, b) => a.x - b.x);
    const peak = Math.max(result.peakFlux, 1e-6);
    const pad = 30;
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    ctx.moveTo(pad, H - pad);
    ctx.lineTo(W - 8, H - pad);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '10px system-ui';
    ctx.fillText('0', 6, H - pad + 3);
    ctx.fillText(`${peak.toFixed(0)} kW/m²`, 6, 14);
    ctx.fillText(`-${result.gridRadius.toFixed(0)}`, pad, H - 8);
    ctx.fillText(`${result.gridRadius.toFixed(0)}mm`, W - 52, H - 8);

    const grad = ctx.createLinearGradient(pad, 0, W - 8, 0);
    grad.addColorStop(0, '#1e40c8');
    grad.addColorStop(0.5, '#f0d23c');
    grad.addColorStop(1, '#1e40c8');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = pad + ((p.x + result.gridRadius) / (2 * result.gridRadius)) * (W - pad - 8);
      const y = H - pad - (p.flux / peak) * (H - pad - 14);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function refresh() {
    input.burnerId = burnerSel.value;
    input.gasId = gasSel.value;
    input.layoutId = layoutSel.value;
    input.primaryAirRatio = Number(lamIn.value);
    input.windSpeed = Number(windIn.value);
    input.potDistance = Number(potIn.value);
    const burner = findBurner(input.burnerId);
    const gas = findGas(input.gasId);
    const layout = findLayout(input.layoutId);
    if (!burner || !gas || !layout) return;
    const result = runSimulation(input, burner, gas, layout);
    drawHeatMap(heatCanvas, result);
    drawSlice(result);

    summaryBox.innerHTML = '';
    const metric = (label: string, value: string) =>
      h('div', { className: 'metric' }, h('span', { className: 'metric-val', text: value }), h('span', { className: 'metric-label', text: label }));
    summaryBox.append(
      h('div', { className: 'verdict-head' }, h('span', { text: '对应工况' }), conditionBadge(result.condition)),
      metric('热输入', `${fmt(result.heatInput, 2)} kW`),
      metric('估算热效率', `${fmt(result.efficiency * 100, 1)}%`),
      metric('有效受热功率', `${fmt(result.usefulHeat, 2)} kW`),
      metric('峰值热流密度', `${fmt(result.peakFlux, 1)} kW/m²`),
      metric('面积加权平均热流', `${fmt(avgFlux(result), 1)} kW/m²`),
      metric('热损功率', `${fmt(result.heatInput - result.usefulHeat, 2)} kW`),
    );
  }

  for (const el of [lamIn, windIn, potIn]) el.addEventListener('input', refresh);
  gasSel.addEventListener('change', refresh);
  layoutSel.addEventListener('change', refresh);
  burnerSel.addEventListener('change', () => {
    const next = s.layouts.filter((l) => l.burnerId === burnerSel.value);
    layoutSel.innerHTML = '';
    for (const l of next) layoutSel.appendChild(h('option', { value: l.id, text: l.name }));
    refresh();
  });

  setTimeout(refresh, 30);
  return page;
}
