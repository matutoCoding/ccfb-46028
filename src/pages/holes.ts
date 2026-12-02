// 页面 3：火孔布置 —— 内外环切换、孔数/孔径/孔距/倾角/排数编辑、布置预设、实时工况预判
import { h, icon } from '../ui/dom';
import { btn, card, segmented, sliderField, regimeBadge, riskBar, toast } from '../ui/components';
import { HOLE_LAYOUT_PRESETS } from '../core/data';
import { drawSchematic } from '../render/flame2d';
import { evaluateParams } from '../core/physics';
import { store } from '../state/store';
import { clamp } from '../core/rng';
import type { RingId } from '../core/types';

export function mountHolesPage(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  page.appendChild(
    h('div', { class: 'page-head' },
      h('div', {},
        h('h2', { class: 'page-title' }, icon('holes', 24), '火孔布置'),
        h('p', { class: 'page-desc' }, '在内外环上排布火孔：孔径、孔距（与孔数联动）、倾角、单/双排均可调。每次改动立即重新计算工况，可在仿真页查看 WebGPU 体渲染。'),
      ),
      h('div', { class: 'page-actions' },
        btn('前往火焰仿真', () => store.navigate('simulate'), { variant: 'primary', icon: 'flame' }),
      ),
    ),
  );

  let selectedRing: RingId = 'outer';
  const schematicCanvas = h('canvas', { class: 'schematic-canvas', style: { height: '460px' } }) as HTMLCanvasElement;

  // ---- 右侧控制 ----
  const ringSwitch = segmented<RingId>([
    { value: 'outer', label: '外环火孔', icon: 'burner' },
    { value: 'inner', label: '内环 / 中心盖', icon: 'burner' },
  ], selectedRing, (v) => {
    selectedRing = v;
    ringSwitch.querySelectorAll('.seg-btn').forEach((b, i) => b.classList.toggle('is-active', (['outer', 'inner'] as RingId[])[i] === v));
    syncControls();
    redraw();
    refreshPreview();
  });

  const countSlider = sliderField({
    label: '火孔数量（整环总孔数）', value: store.draft.burner.outer.holeCount, min: 6, max: 160, step: 1, unit: '个',
    onChange: (v) => { ring.holeCount = Math.round(v); store.commit(); syncPitch(); redraw(); refreshPreview(); },
  });
  const diamSlider = sliderField({
    label: '火孔直径', value: store.draft.burner.outer.holeDiameterMm, min: 0.8, max: 2.6, step: 0.05, unit: 'mm', digits: 2,
    onChange: (v) => { ring.holeDiameterMm = v; store.commit(); redraw(); refreshPreview(); },
  });
  const pitchSlider = sliderField({
    label: '孔距（相邻孔弧距）', value: 4, min: 1.5, max: 24, step: 0.1, unit: 'mm', digits: 1,
    hint: '孔距与孔数按周长联动：孔距 = 2πR / 孔数',
    onChange: (v) => {
      ring.holeCount = clamp(Math.round((2 * Math.PI * ring.radiusMm) / v), 6, 160);
      store.commit();
      countSlider.setValue(ring.holeCount);
      syncPitch();
      redraw();
      refreshPreview();
    },
  });
  const tiltSlider = sliderField({
    label: '火孔倾角（相对竖直向上）', value: 10, min: -25, max: 30, step: 1, unit: '°',
    hint: '正值向外倾（火焰外扩），负值向内倾（火焰聚中）',
    onChange: (v) => { ring.tiltDeg = v; store.commit(); redraw(); refreshPreview(); },
  });
  const rowsSwitch = segmented< '1' | '2'>([
    { value: '1', label: '单排' },
    { value: '2', label: '双排交错' },
  ], '1', (v) => { ring.rows = Number(v) as 1 | 2; store.commit(); redraw(); refreshPreview(); });

  const enableSwitch = h('label', { class: 'switch-row' },
    h('label', {}, '启用该环'),
    h('span', { class: 'switch' },
      h('input', { type: 'checkbox', checked: true, onChange: (e: Event) => { ring.enabled = (e.target as HTMLInputElement).checked; store.commit(); redraw(); refreshPreview(); } }),
      h('span', { class: 'switch-track' }),
    ),
  );

  const presetHost = h('div', { class: 'preset-grid' });
  for (const p of HOLE_LAYOUT_PRESETS) {
    presetHost.appendChild(
      h('button', {
        class: 'preset-btn', type: 'button',
        onClick: () => {
          Object.assign(ring, p.patch);
          store.commit();
          syncControls();
          redraw();
          refreshPreview();
          toast(`已应用布置预设：${p.name}`, 'success', 1800);
        },
      },
        h('span', { class: 'pn' }, p.name),
        h('span', { class: 'pd' }, p.desc),
      ),
    );
  }

  // ---- 工况预判 ----
  const previewHost = h('div');

  const controlCard = card('火孔参数',
    h('div', { class: 'mb-12' }, ringSwitch),
    countSlider.root,
    diamSlider.root,
    pitchSlider.root,
    tiltSlider.root,
    h('div', { class: 'field' }, h('label', { class: 'field-label' }, '排布排数'), rowsSwitch),
    enableSwitch,
  );
  const presetCard = card('布置预设（一键试验十几种孔布置）', presetHost);
  const previewCard = card('当前参数工况预判', previewHost);

  const layout = h('div', { class: 'holes-layout' },
    h('div', { class: 'sim-col' },
      card('火孔排列俯视图', h('div', { class: 'schematic-wrap' }, schematicCanvas),
        h('div', { class: 'view-legend' },
          h('span', { class: 'legend-item' }, h('span', { class: 'legend-swatch', style: { background: '#38bdf8' } }), '选中环'),
          h('span', { class: 'legend-item' }, h('span', { class: 'legend-swatch', style: { background: '#05080f', border: '1px solid #96aadc' } }), '火孔'),
          h('span', { class: 'legend-item text-muted' }, '黄箭头 = 倾角方向'),
        )),
      presetCard,
    ),
    h('div', { class: 'sim-col' }, controlCard, previewCard),
  );
  page.appendChild(layout);

  // 当前选中环的动态代理：selectedRing 切换或草稿更换时始终指向最新环对象
  const ring: import('../core/types').RingSpec = new Proxy({} as import('../core/types').RingSpec, {
    get: (_t, prop) => (selectedRing === 'outer' ? store.draft.burner.outer : store.draft.burner.inner)[prop as keyof import('../core/types').RingSpec],
    set: (_t, prop, value) => {
      const r = selectedRing === 'outer' ? store.draft.burner.outer : store.draft.burner.inner;
      (r as unknown as Record<string, unknown>)[String(prop)] = value;
      return true;
    },
  });

  function syncPitch(): void {
    pitchSlider.setValue((2 * Math.PI * ring.radiusMm) / ring.holeCount);
  }
  function syncControls(): void {
    countSlider.setValue(ring.holeCount);
    diamSlider.setValue(ring.holeDiameterMm);
    tiltSlider.setValue(ring.tiltDeg);
    syncPitch();
    rowsSwitch.querySelectorAll('.seg-btn').forEach((b, i) => b.classList.toggle('is-active', String(ring.rows) === ['1', '2'][i]));
    const cb = enableSwitch.querySelector('input') as HTMLInputElement;
    cb.checked = ring.enabled;
  }

  function redraw(): void {
    drawSchematic(schematicCanvas, store.draft.burner, selectedRing);
  }

  function refreshPreview(): void {
    const result = evaluateParams(store.draft);
    const rr = result.rings.find((r) => r.id === selectedRing)!;
    const meta = { blue: '稳定燃烧窗口：孔口速度与火焰传播匹配', yellow: '一次空气不足，碳粒析出形成黄焰', lift: '孔口流速过高/风扰，焰根脱离火孔', flashback: '孔口流速低于火焰传播，火焰回火' }[rr.regime];
    previewHost.innerHTML = '';
    previewHost.appendChild(
      h('div', { class: 'flex items-center justify-between mb-12 flex-wrap gap-8' },
        h('div', { class: 'small text-muted' }, `${rr.label} · 整环 ${rr.holeTotal} 孔 · 总开孔面积 ${rr.holeAreaMm2} mm²`),
        regimeBadge(rr.regime, 'sm'),
      ),
    );
    previewHost.appendChild(riskBar('黄焰倾向', rr.yellowRisk, 'yellow', `α=${store.draft.primaryAir.toFixed(2)}`));
    previewHost.appendChild(riskBar('回火风险', rr.flashRisk, 'flash', `v混 ${rr.mixVelocityMs} / 临界 ${rr.backVelocityMs} m/s`));
    previewHost.appendChild(riskBar('离焰风险', rr.liftRisk, 'lift', `v混+风 ${(rr.mixVelocityMs + store.draft.windSpeed * 0.5).toFixed(2)} / 临界 ${rr.liftVelocityMs} m/s`));
    previewHost.appendChild(h('div', { class: `verdict-box mt-12 ${rr.regime === 'blue' ? '' : 'is-anomaly'}` }, meta));
    previewHost.appendChild(
      h('div', { class: 'grid grid-3 mt-12' },
        h('div', { class: 'stat-card' }, h('div', { class: 'stat-label' }, '外焰高度'), h('div', { class: 'stat-value', style: { fontSize: '17px' } }, fmt1(rr.outerHeightMm), h('span', { class: 'stat-unit' }, 'mm'))),
        h('div', { class: 'stat-card' }, h('div', { class: 'stat-label' }, '环热功率'), h('div', { class: 'stat-value', style: { fontSize: '17px' } }, rr.powerKw.toFixed(2), h('span', { class: 'stat-unit' }, 'kW'))),
        h('div', { class: 'stat-card' }, h('div', { class: 'stat-label' }, '焰温估计'), h('div', { class: 'stat-value', style: { fontSize: '17px' } }, String(rr.flameTempC), h('span', { class: 'stat-unit' }, '℃'))),
      ),
    );
  }
  function fmt1(v: number): string {
    return v.toFixed(1);
  }

  const ro = new ResizeObserver(() => redraw());
  ro.observe(schematicCanvas);
  syncControls();
  redraw();
  refreshPreview();

  const unsub = store.subscribe(() => {
    // 载入记录/切换炉头后同步控件（避免打断正在拖拽的滑块）
    if (document.activeElement !== countSlider.input) countSlider.setValue(ring.holeCount);
    if (document.activeElement !== diamSlider.input) diamSlider.setValue(ring.holeDiameterMm);
    if (document.activeElement !== tiltSlider.input) tiltSlider.setValue(ring.tiltDeg);
    syncPitch();
    redraw();
    refreshPreview();
  });

  return () => {
    ro.disconnect();
    unsub();
  };
}
