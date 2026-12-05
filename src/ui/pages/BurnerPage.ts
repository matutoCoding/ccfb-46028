// 页面 1：炉头 —— 按内/外环与尺寸建立，3 种炉头可选可改
import { h, card, button, sliderRow, iconSpan, toast } from '../dom';
import { burnerTopView, kvRow } from '../widgets';
import { DEFAULT_BURNERS } from '../../core/constants';
import { computeAllRings } from '../../core/layout';
import type { PageModule } from '../router';
import type { BurnerSpec } from '../../core/types';

export const BurnerPage: PageModule = {
  mount(root, ctx) {
    const { store, engine } = ctx;
    root.classList.add('page', 'page-burner');

    root.appendChild(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title', text: '炉头建模' }),
          h('p', { class: 'page-desc', text: '按内环 / 外环双环结构与节圆尺寸建立炉头；三种标准炉头可直接选用，尺寸与喷嘴孔径均可调整，改动即时进入仿真与试验快照。' }),
        ),
        h('div', { class: 'page-head-actions' },
          button('恢复当前炉头出厂参数', () => resetCurrent(), { variant: 'ghost', icon: 'refresh' }),
          button('应用当前气源推荐喷嘴', () => applyNozzles(), { variant: 'primary', icon: 'gas' }),
        ),
      ),
    );

    // 炉头选择卡片
    const selectWrap = h('div', { class: 'burner-cards' });
    root.appendChild(selectWrap);

    // 编辑区
    const editGrid = h('div', { class: 'grid-2' });
    root.appendChild(editGrid);

    const previewCard = card('火盖排布预览（俯视）', { subtitle: '按当前孔距/排型实时生成，蓝=外环 青=内环' });
    const previewHost = h('div', { class: 'topview-host' });
    previewCard.body.appendChild(previewHost);
    const dimCard = card('内外环尺寸与喷嘴', { subtitle: '单位 mm；节圆半径决定火孔环分布与热图环带' });
    const dimBody = dimCard.body;
    editGrid.appendChild(dimCard.el);
    editGrid.appendChild(previewCard.el);

    const infoCard = card('当前炉头计算摘要', { subtitle: '来自确定性物理模型' });
    const infoBody = infoCard.body;
    root.appendChild(infoCard.el);

    function current(): BurnerSpec {
      return store.burner;
    }

    function resetCurrent() {
      const id = store.params.burnerId;
      const def = DEFAULT_BURNERS.find((b) => b.id === id)!;
      store.update((s) => {
        const idx = s.burners.findIndex((b) => b.id === id);
        s.burners[idx] = JSON.parse(JSON.stringify(def)) as BurnerSpec;
      });
      toast(`已恢复「${def.name}」出厂参数`, 'success');
    }

    function applyNozzles() {
      const g = store.gas;
      store.update((s) => {
        const b = s.burners.find((x) => x.id === s.params.burnerId)!;
        b.outer.nozzleDiameter = g.recommendedNozzle.outer;
        b.inner.nozzleDiameter = g.recommendedNozzle.inner;
      });
      toast(`已按${g.name}（${g.category}）标定喷嘴：外 φ${g.recommendedNozzle.outer} / 内 φ${g.recommendedNozzle.inner} mm`, 'success');
    }

    function buildSelectCards() {
      selectWrap.innerHTML = '';
      for (const b of store.state.burners) {
        const active = b.id === store.params.burnerId;
        const geoms = computeAllRings(b);
        const c = h('div', {
          class: `burner-card ${active ? 'active' : ''}`,
          on: { click: () => selectBurner(b.id) },
        },
          h('div', { class: 'burner-card-top' },
            h('div', { class: 'burner-icon', html: iconSpan('burner').outerHTML }),
            h('div', { class: 'burner-name', text: b.name }),
            active ? h('span', { class: 'tag tag-active', text: '使用中' }) : h('span', { class: 'tag', text: '点击选用' }),
          ),
          h('p', { class: 'burner-desc', text: b.desc }),
          h('div', { class: 'burner-meta' },
            h('span', {}, `外环节圆 R${b.outerRadius}`),
            h('span', {}, `内环 R${b.innerRadius}`),
            h('span', {}, `火孔 ${geoms.outer.count + geoms.inner.count} 个`),
          ),
        );
        selectWrap.appendChild(c);
      }
    }

    function selectBurner(id: string) {
      store.update((s) => {
        s.params.burnerId = id;
      });
      toast(`已选用炉头：${store.burner.name}`, 'info');
    }

    function buildEditors() {
      dimBody.innerHTML = '';
      const b = current();

      const outerR = sliderRow({
        label: '外环火孔节圆半径 R外', value: b.outerRadius, min: 40, max: 90, step: 0.5, unit: ' mm',
        format: (v) => `${v.toFixed(1)} mm`,
        onChange: (v) => store.update((s) => {
          const bb = s.burners.find((x) => x.id === s.params.burnerId)!;
          bb.outerRadius = v;
          bb.capOuterDiameter = Math.round(v * 2 + 12);
        }),
      });
      const innerR = sliderRow({
        label: '内环火孔节圆半径 R内', value: b.innerRadius, min: 14, max: 46, step: 0.5, unit: ' mm',
        format: (v) => `${v.toFixed(1)} mm`,
        onChange: (v) => store.update((s) => {
          const bb = s.burners.find((x) => x.id === s.params.burnerId)!;
          bb.innerRadius = v;
          bb.capInnerDiameter = Math.round(v * 0.66);
        }),
      });
      const nozzleO = sliderRow({
        label: '外环喷嘴孔径', value: b.outer.nozzleDiameter, min: 0.4, max: 2.4, step: 0.05, unit: ' mm',
        format: (v) => `φ${v.toFixed(2)} mm`, accent: '#5ec8ff',
        hint: '孔口流量决定外环热功率；换气源时按推荐值标定',
        onChange: (v) => store.update((s) => { s.burners.find((x) => x.id === s.params.burnerId)!.outer.nozzleDiameter = v; }),
      });
      const nozzleI = sliderRow({
        label: '内环喷嘴孔径', value: b.inner.nozzleDiameter, min: 0.35, max: 2.0, step: 0.05, unit: ' mm',
        format: (v) => `φ${v.toFixed(2)} mm`, accent: '#7ef0d4',
        onChange: (v) => store.update((s) => { s.burners.find((x) => x.id === s.params.burnerId)!.inner.nozzleDiameter = v; }),
      });

      dimBody.appendChild(h('div', { class: 'slider-group' }, outerR.el, innerR.el));
      dimBody.appendChild(h('div', { class: 'slider-group' }, nozzleO.el, nozzleI.el));
    }

    function refreshPreview() {
      previewHost.innerHTML = '';
      previewHost.appendChild(burnerTopView(current(), 360));
    }

    function refreshInfo() {
      infoBody.innerHTML = '';
      const r = engine.result;
      const b = current();
      const go = computeAllRings(b);
      infoBody.appendChild(h('div', { class: 'kv-grid' },
        kvRow('炉头型号', b.name),
        kvRow('整炉总功率', `${r.totalPowerKW.toFixed(2)} kW`, '#ffb63d'),
        kvRow('燃气流量', `${r.totalGasFlowMH.toFixed(2)} m³/h`),
        kvRow('外环火孔', `${go.outer.count} 个 · 总开孔 ${go.outer.totalArea.toFixed(0)} mm²`),
        kvRow('内环火孔', `${go.inner.count} 个 · 总开孔 ${go.inner.totalArea.toFixed(0)} mm²`),
        kvRow('外环出口速度', `${r.rings.outer.exitVelocity.toFixed(2)} m/s`),
        kvRow('内环出口速度', `${r.rings.inner.exitVelocity.toFixed(2)} m/s`),
        kvRow('参数指纹', r.fingerprint, '#7ef0d4'),
      ));
    }

    function refresh() {
      buildSelectCards();
      buildEditors(); // 滑块重建会丢失拖动焦点？仅在外部变更时需要；拖动时 engine 订阅也会触发 refresh → 重建滑块导致拖动中断！
      refreshPreview();
      refreshInfo();
    }

    // 注意：拖动滑块时 store 更新会触发本订阅 → 若重建滑块会打断拖动。
    // 因此订阅刷新只更新卡片选中态/预览/摘要，编辑器仅在炉头切换时重建。
    let lastBurnerId = store.params.burnerId;
    const unsub = engine.subscribe(() => {
      buildSelectCards();
      refreshPreview();
      refreshInfo();
      if (store.params.burnerId !== lastBurnerId) {
        lastBurnerId = store.params.burnerId;
        buildEditors();
      }
    });

    buildSelectCards();
    buildEditors();
    refreshPreview();
    refreshInfo();

    return () => unsub();
  },
};
