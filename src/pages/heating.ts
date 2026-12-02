// 页面 5：锅底受热 —— 热流分布热图、峰值/均值/均匀度、热效率因子分解、径向剖面
import { h, icon } from '../ui/dom';
import { btn, card, sliderField, statCard, toast, promptModal } from '../ui/components';
import { store } from '../state/store';
import { evaluateParams } from '../core/physics';
import { saveDraftRecord } from '../core/record-service';
import { drawHeatmap, drawRadialProfile } from '../render/heatmap';

const POT_PRESETS = [
  { label: '小奶锅 R85', r: 85, h: 20 },
  { label: '汤锅 R110', r: 110, h: 26 },
  { label: '炒锅 R140', r: 140, h: 30 },
];

export function mountHeatingPage(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  page.appendChild(
    h('div', { class: 'page-head' },
      h('div', {},
        h('h2', { class: 'page-title' }, icon('heat', 24), '锅底受热与热效率'),
        h('p', { class: 'page-desc' }, '火焰在锅底平面形成环形热流分布（火孔角向瓣 + 湍流扩散核），热图与径向剖面由当前参数实时计算；热效率按工况、一次风、锅距、横风、覆盖度因子估计。'),
      ),
      h('div', { class: 'page-actions' },
        btn('保存受热工况记录', async () => {
          const name = await promptModal('保存试验记录', '试验名称', `${store.draft.burner.model}-锅底热图`);
          if (!name) return;
          await saveDraftRecord({ name, note: `锅 R${store.draft.potRadiusMm} / 高 ${store.draft.potHeightMm}mm` });
          toast('已保存到试验记录', 'success');
        }, { variant: 'primary', icon: 'save' }),
        btn('去火焰仿真', () => store.navigate('simulate'), { icon: 'flame' }),
      ),
    ),
  );

  const heatCanvas = h('canvas', { class: 'heat-canvas' }) as HTMLCanvasElement;
  const radialCanvas = h('canvas', { class: 'chart-canvas', style: { height: '240px' } }) as HTMLCanvasElement;

  const potRSlider = sliderField({
    label: '锅底半径', value: store.draft.potRadiusMm, min: 70, max: 150, step: 5, unit: 'mm',
    onChange: (v) => { store.draft.potRadiusMm = v; store.commit(); },
  });
  const potHSlider = sliderField({
    label: '锅底距火孔高度', value: store.draft.potHeightMm, min: 15, max: 60, step: 1, unit: 'mm',
    onChange: (v) => { store.draft.potHeightMm = v; store.commit(); },
  });
  const presetRow = h('div', { class: 'flex gap-8 flex-wrap mb-12' },
    ...POT_PRESETS.map((p) => btn(p.label, () => {
      store.draft.potRadiusMm = p.r;
      store.draft.potHeightMm = p.h;
      potRSlider.setValue(p.r);
      potHSlider.setValue(p.h);
      store.commit();
    }, { size: 'sm', variant: 'subtle' })),
  );

  const statsHost = h('div', { class: 'grid grid-3' });
  const factorHost = h('div');

  const heatCard = card('锅底热流密度分布（俯视，kW/m²）',
    h('div', { class: 'heat-wrap' }, heatCanvas),
    h('div', { class: 'heat-legend-bar' }),
    h('div', { class: 'heat-legend-labels' }, h('span', {}, '0'), h('span', {}, '低'), h('span', {}, '热流'), h('span', {}, '高'), h('span', {}, '峰值')),
  );

  const controlCard = card('锅具与距离', presetRow, potRSlider.root, potHSlider.root,
    h('p', { class: 'field-hint' }, '锅距影响火焰撞击与换热：约 26~30mm 最佳；锅径需覆盖内外环火焰落点，否则热流溢出。'),
  );

  const factorCard = card('热效率因子分解（估计）', factorHost);

  const radialCard = card('径向热流剖面', radialCanvas);

  const topGrid = h('div', { class: 'grid grid-2 mb-16' },
    h('div', { class: 'sim-col' }, heatCard),
    h('div', { class: 'sim-col' }, h('div', { class: 'mb-16' }, statsHost), controlCard, factorCard),
  );
  page.appendChild(topGrid);
  page.appendChild(radialCard);

  function factorRow(label: string, value: number, hint: string): HTMLElement {
    const pct = Math.round(value * 100);
    return h('div', { class: 'risk-row' },
      h('div', { class: 'risk-head' }, h('span', {}, label), h('span', { class: 'risk-detail' }, `${pct}% · ${hint}`)),
      h('div', { class: 'risk-track' }, h('div', { class: 'risk-fill', style: { width: `${pct}%`, background: 'linear-gradient(90deg,#0e7490,#34d399)' } })),
    );
  }

  function refresh(): void {
    const result = evaluateParams(store.draft);
    const heat = result.heat;
    drawHeatmap(heatCanvas, heat, { params: store.draft, result });
    drawRadialProfile(radialCanvas, heat);

    statsHost.innerHTML = '';
    statsHost.appendChild(statCard('输入热功率', result.totalPowerKw.toFixed(2), 'kW', 'accent'));
    statsHost.appendChild(statCard('锅底接收功率', heat.potPowerKw.toFixed(2), 'kW', 'good'));
    statsHost.appendChild(statCard('估计热效率', (result.efficiency.eta * 100).toFixed(1), '%', result.efficiency.eta > 0.55 ? 'good' : result.efficiency.eta > 0.4 ? 'warn' : 'bad'));
    statsHost.appendChild(statCard('峰值热流', heat.maxKwM2.toFixed(0), 'kW/m²', 'warn'));
    statsHost.appendChild(statCard('平均热流', heat.meanKwM2.toFixed(0), 'kW/m²'));
    statsHost.appendChild(statCard('分布不均匀度 CV', heat.uniformityCv.toFixed(2), '', heat.uniformityCv > 0.9 ? 'warn' : 'default', `峰值半径 ${heat.peakRadiusMm}mm`));

    const e = result.efficiency;
    factorHost.innerHTML = '';
    factorHost.appendChild(factorRow('基准换热效率', e.base, '标称灶具'));
    factorHost.appendChild(factorRow('工况因子', e.regimeFactor, result.regime));
    factorHost.appendChild(factorRow('一次风因子', e.airFactor, `α=${store.draft.primaryAir.toFixed(2)}`));
    factorHost.appendChild(factorRow('锅距因子', e.distanceFactor, `${store.draft.potHeightMm}mm`));
    factorHost.appendChild(factorRow('横风因子', e.windFactor, `${store.draft.windSpeed.toFixed(1)}m/s`));
    factorHost.appendChild(factorRow('覆盖因子', e.coverageFactor, `R锅=${store.draft.potRadiusMm}mm`));
    factorHost.appendChild(h('div', { class: 'verdict-box mt-12' },
      `综合热效率 η ≈ ${(e.eta * 100).toFixed(1)}%（基准 ${(e.base * 100).toFixed(0)}% × 各因子）。黄焰/离焰/回火工况下燃烧与换热同时恶化，效率显著下降。`,
    ));
  }

  const ro = new ResizeObserver(() => refresh());
  ro.observe(heatCanvas);
  ro.observe(radialCanvas);

  const unsub = store.subscribe(() => {
    if (document.activeElement !== potRSlider.input) potRSlider.setValue(store.draft.potRadiusMm);
    if (document.activeElement !== potHSlider.input) potHSlider.setValue(store.draft.potHeightMm);
    refresh();
  });

  refresh();

  return () => {
    ro.disconnect();
    unsub();
  };
}
