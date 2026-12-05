// 页面 3：火孔布置 —— 排型、孔径、孔距、倾角可调，实时几何与物理派生
import { h, card, button, sliderRow, toast } from '../dom';
import { burnerTopView, tiltView, kvRow } from '../widgets';
import { DEFAULT_BURNERS } from '../../core/constants';
import { computeRingGeometry } from '../../core/layout';
import type { PageModule } from '../router';
import type { RingId, PortPattern } from '../../core/types';

export const PortsPage: PageModule = {
  mount(root, ctx) {
    const { store, engine } = ctx;
    root.classList.add('page', 'page-ports');

    root.appendChild(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title', text: '火孔布置' }),
          h('p', { class: 'page-desc', text: '选择内环 / 外环，调整排型、火孔孔径、弧向孔距与外倾角度。孔数由节圆周长与孔距自动排布（双排交错），所有改动实时驱动流速、工况判定与体渲染。' }),
        ),
        h('div', { class: 'page-head-actions' },
          button('恢复当前炉头火孔默认', () => resetPorts(), { variant: 'ghost', icon: 'refresh' }),
          button('去仿真页看火焰', () => { location.hash = '#/sim'; }, { variant: 'primary', icon: 'sim' }),
        ),
      ),
    );

    // 环切换 tab
    const tabs = h('div', { class: 'ring-tabs' });
    root.appendChild(tabs);

    const grid = h('div', { class: 'grid-2 ports-grid' });
    root.appendChild(grid);

    const ctrlCard = card('火孔参数', { subtitle: '拖动即改，即时重算' });
    const ctrlHost = h('div');
    ctrlCard.body.appendChild(ctrlHost);
    grid.appendChild(ctrlCard.el);

    const previewCol = h('div', { class: 'preview-col' });
    const topCard = card('周向排布（俯视）');
    const topHost = h('div', { class: 'topview-host' });
    topCard.body.appendChild(topHost);
    const tiltCard = card('倾角示意（侧视）');
    const tiltHost = h('div', { class: 'tilt-host' });
    tiltCard.body.appendChild(tiltHost);
    previewCol.appendChild(topCard.el);
    previewCol.appendChild(tiltCard.el);
    grid.appendChild(previewCol);

    const geoCard = card('排布几何与流动派生');
    const geoHost = h('div', { class: 'kv-grid' });
    geoCard.body.appendChild(geoHost);
    root.appendChild(geoCard.el);

    let activeRing: RingId = 'outer';
    let ctrlBuildKey = '';

    function resetPorts() {
      const id = store.params.burnerId;
      const def = DEFAULT_BURNERS.find((b) => b.id === id)!;
      store.update((s) => {
        const b = s.burners.find((x) => x.id === id)!;
        b.outer = { ...def.outer };
        b.inner = { ...def.inner };
      });
      toast('火孔布置已恢复出厂默认', 'success');
    }

    function buildTabs() {
      tabs.innerHTML = '';
      for (const ring of ['outer', 'inner'] as const) {
        const geom = computeRingGeometry(store.burner, ring);
        const b = h('button', {
          class: `ring-tab ${activeRing === ring ? 'active' : ''}`,
          attrs: { type: 'button' },
          on: { click: () => { activeRing = ring; buildTabs(); buildControls(); refreshDynamic(); } },
        },
          h('span', { class: 'ring-tab-name', text: ring === 'outer' ? '外环火孔' : '内环火孔' }),
          h('span', { class: 'ring-tab-count', text: `${geom.count} 孔 · R${geom.radius}` }),
        );
        tabs.appendChild(b);
      }
    }

    function setPattern(pat: PortPattern) {
      store.update((s) => {
        const b = s.burners.find((x) => x.id === s.params.burnerId)!;
        b[activeRing].pattern = pat;
      });
    }

    function buildControls() {
      ctrlHost.innerHTML = '';
      const layout = store.burner[activeRing];
      ctrlBuildKey = `${store.params.burnerId}-${activeRing}`;

      // 排型分段选择
      const seg = h('div', { class: 'segmented' },
        ...(['single', 'double'] as const).map((pat) =>
          h('button', {
            class: `seg-btn ${layout.pattern === pat ? 'active' : ''}`,
            attrs: { type: 'button' },
            text: pat === 'single' ? '单排圆周' : '双排交错',
            on: { click: () => { setPattern(pat); buildControls(); } },
          }),
        ),
      );
      ctrlHost.appendChild(h('div', { class: 'field-row', style: { 'flex-direction': 'column', 'align-items': 'stretch' } },
        h('label', { class: 'field-label', text: '排布方式' }),
        seg,
      ));

      const dSlider = sliderRow({
        label: '火孔直径 d', value: layout.holeDiameter, min: 0.6, max: 3.0, step: 0.05, unit: ' mm',
        format: (v) => `φ${v.toFixed(2)} mm`, accent: '#5ec8ff',
        hint: '孔径增大 → 总开孔面积增大、出口速度降低（趋向回火）；孔径过小则流速升高（趋向离焰），且受淬熄直径约束。',
        onChange: (v) => store.update((s) => { s.burners.find((x) => x.id === s.params.burnerId)![activeRing].holeDiameter = v; }),
      });
      const pSlider = sliderRow({
        label: '弧向孔距 p', value: layout.pitch, min: 2.6, max: 12, step: 0.1, unit: ' mm',
        format: (v) => `${v.toFixed(1)} mm`,
        hint: '孔距越大孔数越少、总开孔面积越小、出口速度越高；孔数按 n≈2πR/p 取整。',
        onChange: (v) => store.update((s) => { s.burners.find((x) => x.id === s.params.burnerId)![activeRing].pitch = v; }),
      });
      const tSlider = sliderRow({
        label: '火孔倾角 θ（相对竖直向外）', value: layout.tilt, min: 0, max: 40, step: 1, unit: '°',
        format: (v) => `${v.toFixed(0)}°`, accent: '#ffb63d',
        hint: '倾角使火焰与热流环带向外铺开；过大时焰环可能超出锅底有效受热区。',
        onChange: (v) => store.update((s) => { s.burners.find((x) => x.id === s.params.burnerId)![activeRing].tilt = v; }),
      });
      ctrlHost.appendChild(h('div', { class: 'slider-group' }, dSlider.el, pSlider.el, tSlider.el));
    }

    function refreshDynamic() {
      topHost.innerHTML = '';
      topHost.appendChild(burnerTopView(store.burner, 380));
      tiltHost.innerHTML = '';
      tiltHost.appendChild(tiltView(store.burner, activeRing, 420, 190));

      const geom = computeRingGeometry(store.burner, activeRing);
      const rr = engine.result.rings[activeRing];
      geoHost.innerHTML = '';
      geoHost.appendChild(h('div', { class: 'kv-grid' },
        kvRow('火孔总数', `${geom.count} 个${geom.layout.pattern === 'double' ? '（双排交错）' : ''}`),
        kvRow('实际弧向孔距', `${geom.pitchActual.toFixed(2)} mm`),
        kvRow('单孔面积', `${geom.holeArea.toFixed(2)} mm²`),
        kvRow('总开孔面积', `${geom.totalArea.toFixed(1)} mm²`),
        kvRow('火孔出口速度', `${rr.exitVelocity.toFixed(2)} m/s`, rr.liftIndex >= 1 ? '#7ef0d4' : rr.flashIndex >= 1 ? '#ff6b6b' : '#5ec8ff'),
        kvRow('回火指数 / 离焰指数', `${rr.flashIndex.toFixed(2)} / ${rr.liftIndex.toFixed(2)}`, rr.regime === 'blue' ? '#5ec8ff' : '#ffb63d'),
        kvRow('该环工况', rr.regime === 'blue' ? '稳定蓝焰' : rr.regime === 'yellow' ? '黄焰' : rr.regime === 'lift' ? '离焰' : '回火',
          rr.regime === 'blue' ? '#5ec8ff' : '#ffb63d'),
        kvRow('外焰高度 / 内焰锥', `${rr.flameHeight.toFixed(0)} / ${rr.innerHeight.toFixed(0)} mm`),
      ));
      buildTabs();
    }

    buildTabs();
    buildControls();
    refreshDynamic();
    const unsub = engine.subscribe(() => {
      refreshDynamic();
      // 若炉头被其它页面/场景替换导致 id 不变但结构变化，控件值由滑块自身保持；
      // 仅在切换炉头后重建控件
      const key = `${store.params.burnerId}-${activeRing}`;
      if (key !== ctrlBuildKey) buildControls();
    });

    return () => unsub();
  },
};
