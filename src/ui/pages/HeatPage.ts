// 页面 5：锅底受热 —— 热流分布热图 + 径向剖面 + 热效率估算
import { h, card, button, sliderRow, toast } from '../dom';
import { statTile, kvRow } from '../widgets';
import { drawHeatmap, drawRadialProfile, heatColor } from '../../render/heatmap';
import { saveCurrentExperiment } from '../../core/seed';
import { navigate } from '../router';
import type { PageModule } from '../router';

export const HeatPage: PageModule = {
  mount(root, ctx) {
    const { store, engine } = ctx;
    root.classList.add('page', 'page-heat');

    root.appendChild(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title', text: '锅底受热与热效率' }),
          h('p', { class: 'page-desc', text: '将内外环火焰在锅平面的冲击沉积建模为环带热流核（含火孔环向纹理与风致不对称），数值归一化到各环到达锅底的功率；热图、剖面与效率来自同一热场。' }),
        ),
        h('div', { class: 'page-head-actions' },
          button('存入试验记录', async () => {
            const rec = await saveCurrentExperiment(engine.snapshot(), engine.result);
            toast(`已保存：${rec.name}`, 'success');
            setTimeout(() => navigate('records', { highlight: rec.id }), 500);
          }, { variant: 'primary', icon: 'save' }),
        ),
      ),
    );

    const grid = h('div', { class: 'heat-layout' });
    root.appendChild(grid);

    // 左：热图
    const heatCard = card('锅底热流分布热图', { subtitle: '俯视锅底 · 色标 W/m²（幂次缩放）' });
    const canvasWrap = h('div', { class: 'heat-canvas-wrap' });
    const heatCanvas = h('canvas', { class: 'heat-canvas', attrs: { width: '760', height: '760' } }) as HTMLCanvasElement;
    canvasWrap.appendChild(heatCanvas);
    const legend = h('div', { class: 'heat-legend' });
    canvasWrap.appendChild(legend);
    heatCard.body.appendChild(canvasWrap);

    const overlayOpts = { potCircle: true, rings: true, wind: true };
    const overlayBar = h('div', { class: 'overlay-bar' },
      toggleChip('锅底圆边界', true, (v) => { overlayOpts.potCircle = v; draw(); }),
      toggleChip('内外环冲击半径', true, (v) => { overlayOpts.rings = v; draw(); }),
      toggleChip('风向箭头', true, (v) => { overlayOpts.wind = v; draw(); }),
    );
    heatCard.body.appendChild(overlayBar);
    grid.appendChild(heatCard.el);

    // 右：指标 + 控制 + 剖面
    const right = h('div', { class: 'heat-right' });
    grid.appendChild(right);

    const effCard = card('热效率估算');
    const effHost = h('div', { class: 'stat-grid-2' });
    effCard.body.appendChild(effHost);
    const effBar = h('div', { class: 'efficiency-bar' });
    effCard.body.appendChild(effBar);
    right.appendChild(effCard.el);

    const ctrlCard = card('锅具与架高');
    const potR = sliderRow({
      label: '锅底半径', value: store.params.potRadius, min: 90, max: 160, step: 1, unit: ' mm',
      format: (v) => `R${v.toFixed(0)} mm（Ø${(v * 2).toFixed(0)}）`,
      onChange: (v) => store.update((s) => { s.params.potRadius = v; }),
    });
    const potH = sliderRow({
      label: '锅架高度（火孔→锅底）', value: store.params.potHeight, min: 15, max: 70, step: 1, unit: ' mm',
      format: (v) => `${v.toFixed(0)} mm`, accent: '#ffb63d',
      hint: '过低火焰受抑、过高火焰不达锅底；当前模型按火焰高度计算可达率。',
      onChange: (v) => store.update((s) => { s.params.potHeight = v; }),
    });
    ctrlCard.body.appendChild(h('div', { class: 'slider-group' }, potR.el, potH.el));
    right.appendChild(ctrlCard.el);

    const profCard = card('径向平均热流剖面');
    const profCanvas = h('canvas', { class: 'profile-canvas', attrs: { width: '720', height: '280' } }) as HTMLCanvasElement;
    profCard.body.appendChild(profCanvas);
    right.appendChild(profCard.el);

    const ringHeatCard = card('分环受热与损失');
    const ringHeatHost = h('div', { class: 'kv-grid' });
    ringHeatCard.body.appendChild(ringHeatHost);
    right.appendChild(ringHeatCard.el);

    function toggleChip(label: string, initial: boolean, onChange: (v: boolean) => void): HTMLElement {
      const btn = h('button', {
        class: `chip-toggle ${initial ? 'on' : ''}`,
        attrs: { type: 'button' },
        text: label,
        on: { click: () => {
          const on = !btn.classList.contains('on');
          btn.classList.toggle('on', on);
          onChange(on);
        } },
      });
      return btn;
    }

    function buildLegend(maxQ: number) {
      legend.innerHTML = '';
      const stops: string[] = [];
      for (let k = 0; k <= 10; k++) {
        const [r, g, b] = heatColor(k / 10);
        stops.push(`rgb(${r},${g},${b}) ${k * 10}%`);
      }
      const bar = h('div', { class: 'legend-bar', style: { background: `linear-gradient(90deg, ${stops.join(',')})` } });
      const labels = h('div', { class: 'legend-labels' },
        h('span', { text: '0' }),
        h('span', { text: `${(maxQ / 1000).toFixed(0)} kW/m²` }),
        h('span', { text: `${(maxQ / 1e4).toFixed(1)} W/cm²` }),
      );
      legend.appendChild(bar);
      legend.appendChild(labels);
    }

    function draw() {
      const r = engine.result;
      const heat = r.heat;
      drawHeatmap(heatCanvas, heat, {
        showPotCircle: overlayOpts.potCircle,
        showRings: overlayOpts.rings,
        ringRadii: [r.rings.outer.impingementRadius, r.rings.inner.impingementRadius],
        windAngle: store.params.windAngle,
        windSpeed: overlayOpts.wind ? store.params.windSpeed : 0,
      });
      drawRadialProfile(profCanvas, heat);
      buildLegend(heat.max);

      effHost.innerHTML = '';
      const effPct = heat.efficiency * 100;
      effHost.appendChild(statTile('热效率 η', effPct.toFixed(1), '%', effPct >= 59 ? '#5ec8ff' : effPct >= 50 ? '#ffb63d' : '#ff6b6b',
        effPct >= 59 ? '达到一级能效参考线' : effPct >= 50 ? '中等水平' : '偏低（工况/风/高度损失）'));
      effHost.appendChild(statTile('锅底吸热', heat.absorbedKW.toFixed(2), 'kW', '#ffb63d', `输入 ${r.totalPowerKW.toFixed(2)} kW`));
      effHost.appendChild(statTile('峰值热流', heat.maxWcm2.toFixed(1), 'W/cm²'));
      effHost.appendChild(statTile('平均热流', (heat.avg / 1000).toFixed(1), 'kW/m²'));

      effBar.innerHTML = '';
      const pct = Math.round(effPct);
      effBar.appendChild(h('div', { class: 'eff-track' },
        h('div', { class: 'eff-fill', style: { width: `${Math.min(100, pct)}%`, background: effPct >= 59 ? 'linear-gradient(90deg,#2f7bff,#5ec8ff)' : effPct >= 50 ? 'linear-gradient(90deg,#d98a1f,#ffb63d)' : 'linear-gradient(90deg,#c23b3b,#ff6b6b)' } }),
        h('div', { class: 'eff-mark', style: { left: '59%' }, title: '一级能效参考 59%' }),
      ));
      effBar.appendChild(h('div', { class: 'eff-scale' }, h('span', { text: '0%' }), h('span', { text: '59% 一级参考' }), h('span', { text: '100%' })));

      ringHeatHost.innerHTML = '';
      ringHeatHost.appendChild(h('div', { class: 'kv-grid' },
        kvRow('外环热功率', `${r.rings.outer.powerKW.toFixed(2)} kW`),
        kvRow('外环完全度/捕获', `${(r.rings.outer.completeness * 100).toFixed(0)}% / ${(r.rings.outer.capture * 100).toFixed(0)}%`),
        kvRow('外环到达锅底', `${r.rings.outer.potPowerKW.toFixed(2)} kW`, '#ff8a3d'),
        kvRow('外环冲击半径', `${r.rings.outer.impingementRadius.toFixed(0)} mm`),
        kvRow('内环热功率', `${r.rings.inner.powerKW.toFixed(2)} kW`),
        kvRow('内环完全度/捕获', `${(r.rings.inner.completeness * 100).toFixed(0)}% / ${(r.rings.inner.capture * 100).toFixed(0)}%`),
        kvRow('内环到达锅底', `${r.rings.inner.potPowerKW.toFixed(2)} kW`, '#ff8a3d'),
        kvRow('综合燃烧完全度', `${(heat.completeness * 100).toFixed(1)}%`),
      ));

      potR.setValue(store.params.potRadius);
      potH.setValue(store.params.potHeight);
    }

    draw();
    const unsub = engine.subscribe(() => draw());
    return () => unsub();
  },
};
