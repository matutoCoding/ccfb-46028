// ============================================================
// 页面 5：锅底受热
//  锅径/锅高调整 → 重算仿真 → 热流分布热图（turbo 色带）、
//  径向/迎风下风剖面、接收功率、热效率与能效等级、均匀性。
// ============================================================
import { store } from '../../state';
import { el, slider, button, card, statCard, toast, fmt } from '../dom';
import { drawHeatmap, drawRadialChart } from '../charts';
import type { SimResult } from '../../core/types';

export function mountHeatPage(root: HTMLElement): () => void {
  root.innerHTML = '';

  const potDSlider = slider({
    label: '锅底直径',
    min: 180, max: 360, step: 5, value: store.session.input.potDiameter,
    accent: '#fb923c', format: (v) => `Φ${v.toFixed(0)} mm`,
    onChange: (v) => { store.patchInput({ potDiameter: v }); schedule(); },
  });
  const gapSlider = slider({
    label: '锅底距火孔平面高度',
    min: 20, max: 120, step: 1, value: store.session.input.potGap,
    accent: '#34d399', format: (v) => `${v.toFixed(0)} mm`,
    onChange: (v) => { store.patchInput({ potGap: v }); schedule(); },
  });

  const presetRow = el('div.row', { style: { marginBottom: '12px' } },
    button('小汤锅 Φ220', () => { applyPot(220, 45); }, 'ghost', ''),
    button('标准炒锅 Φ280', () => { applyPot(280, 60); }, 'ghost', ''),
    button('大炒锅 Φ320', () => { applyPot(320, 70); }, 'ghost', ''),
  );
  function applyPot(d: number, g: number): void {
    store.patchInput({ potDiameter: d, potGap: g });
    potDSlider.setValue(d);
    gapSlider.setValue(g);
    schedule();
  }

  const windInfo = el('p.tiny.muted', { style: { margin: '0 0 12px' } },
    `当前风况来自仿真页：${store.session.input.windSpeed.toFixed(1)} m/s · 风向 ${store.session.input.windDirection}°；` +
    '热图会显示风导致的热点偏移与迎风/下风差异。');

  const controlCard = card('锅底几何与位置',
    presetRow,
    potDSlider,
    gapSlider,
    windInfo,
    el('div.card-actions',
      button(`${'↻'} 重新计算受热`, () => run(), 'primary'),
      button('去火焰仿真调工况', () => { location.hash = '#/sim'; }, 'ghost', ''),
    ),
    el('p.tiny.muted', { style: { marginTop: '10px', marginBottom: 0 } },
      '热流模型：各环火焰按高斯环核投影到锅底平面，环半径含倾角外扩、中心随风弯曲偏移；' +
      '热效率由到达热流 × 换热系数 × 燃烧完全度 × 锅高匹配 × 风损估计。'),
  );

  const heatCanvas = el('canvas', { style: { width: '100%', display: 'block' } }) as HTMLCanvasElement;
  const heatBox = el('div.canvas-box.tall', { style: { aspectRatio: '1 / 1' } }, heatCanvas);
  const chartCanvas = el('canvas') as HTMLCanvasElement;
  const chartBox = el('div.chart-box', { style: { marginTop: '14px' } }, chartCanvas);
  const statsHost = el('div');
  const depositHost = el('div');

  const heatCard = card(
    el('h3.card-title', '锅底热流分布热图', el('span.sub', '96×96 网格 · kW/m² · 白线为锅底圆盘')),
    heatBox,
  );
  const chartCard = card(el('h3.card-title', '径向热流剖面', el('span.sub', '周向平均 / 迎风侧 / 下风侧')), chartBox);
  const statsCard = card(el('h3.card-title', '受热与效率估计'), statsHost);
  const depositCard = card(el('h3.card-title', '各环沉积功率'), depositHost);

  const leftCol = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 } }, heatCard, chartCard);
  const rightCol = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 } }, controlCard, statsCard, depositCard);
  const layout = el('div.layout-detail', leftCol, rightCol);

  root.append(
    el('div.page-head',
      el('h2', '锅底受热'),
      el('p', '把火焰场投影到锅底平面，得到热流密度热图、径向剖面、热点偏移、热均匀性与热效率估计；' +
        '调整锅径/锅高可观察火焰撞击位置与效率变化。'),
    ),
    layout,
  );

  let current: SimResult | null = null;
  function render(r: SimResult): void {
    current = r;
    const q = r.heat;
    statsHost.innerHTML = '';
    statsHost.append(el('div.stat-grid',
      statCard('到达锅底功率', `${fmt(q.potReceivedPower, 2)} kW`, `总热负荷 ${fmt(r.heatPower, 2)} kW`, '#7dd3fc'),
      statCard('估计热效率', `${(q.efficiency * 100).toFixed(1)}%`, q.efficiencyGrade, q.efficiency >= 0.59 ? '#34d399' : q.efficiency >= 0.55 ? '#fbbf24' : '#f87171'),
      statCard('最高热流', `${fmt(q.maxFlux, 0)}`, 'kW/m² 峰值', '#f87171'),
      statCard('平均热流', `${fmt(q.meanFlux, 0)}`, '锅底圆盘内', '#fbbf24'),
      statCard('热点偏移', `${fmt(q.hotSpotOffset, 1)} mm`, '相对锅底中心', '#a78bfa'),
      statCard('热均匀性 CV', `${(q.uniformityCv * 100).toFixed(0)}%`, '越小越均匀', q.uniformityCv < 0.5 ? '#34d399' : '#fb923c'),
      statCard('燃烧完全度', `${(q.combustionEfficiency * 100).toFixed(0)}%`, '工况折减后', '#34d399'),
    ));

    depositHost.innerHTML = '';
    const maxDep = Math.max(...q.ringDeposit, 0.01);
    const bars = r.rings.map((rr, i) => {
      const dep = q.ringDeposit[i] ?? 0;
      const pct = Math.max(2, (dep / maxDep) * 100);
      return el('div', { style: { marginBottom: '10px' } },
        el('div.row', { style: { fontSize: '12.5px', marginBottom: '4px' } },
          el('span', null, `${rr.ringName}（R${rr.radius}）`),
          el('span.spacer'),
          el('b.mono', { style: { color: '#7dd3fc' } }, `${dep.toFixed(2)} kW`),
        ),
        el('div.sev-bar', { style: { height: '10px', borderRadius: '6px' } },
          el('i', { style: { width: `${pct}%`, background: i === 0 ? 'linear-gradient(90deg,#38bdf8,#2563eb)' : 'linear-gradient(90deg,#22d3ee,#0ea5e9)' } })),
      );
    });
    depositHost.append(...bars,
      el('p.tiny.muted', { style: { margin: '8px 0 0' } },
        '能效分级参考 GB 30720 家用燃气灶具：≥63% 一级、≥59% 二级、≥55% 三级；本页为仿真估计值。'));

    // 画布绘制（等布局完成）
    requestAnimationFrame(() => {
      drawHeatmap(heatCanvas, q, {
        windVec: r.visual.windVec,
        windSpeed: r.input.windSpeed,
        showRingMarkers: true,
        ringRadii: r.rings.map((x) => x.radius),
      });
      drawRadialChart(chartCanvas, q.profile);
    });
  }

  let timer: number | null = null;
  function schedule(): void {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(run, 120);
  }
  function run(): void {
    try {
      const r = store.runCurrent();
      render(r);
    } catch (err) {
      console.error(err);
      toast('受热计算失败：' + (err as Error).message, 'err');
    }
  }
  run();

  const ro = new ResizeObserver(() => {
    if (current) {
      drawHeatmap(heatCanvas, current.heat, {
        windVec: current.visual.windVec,
        windSpeed: current.input.windSpeed,
        showRingMarkers: true,
        ringRadii: current.rings.map((x) => x.radius),
      });
      drawRadialChart(chartCanvas, current.heat.profile);
    }
  });
  ro.observe(heatCanvas);
  ro.observe(chartCanvas);

  return () => {
    if (timer) window.clearTimeout(timer);
    ro.disconnect();
  };
}
