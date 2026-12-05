// 页面 2：气源 —— 天然气 / 液化气的热值、压力等参数录入，一次空气系数
import { h, card, button, sliderRow, numberInput, toast } from '../dom';
import { regimeBadge, kvRow } from '../widgets';
import { REGIME_META } from '../../core/constants';
import type { PageModule } from '../router';
import type { GasId, GasSpec } from '../../core/types';

export const GasPage: PageModule = {
  mount(root, ctx) {
    const { store, engine } = ctx;
    root.classList.add('page', 'page-gas');

    root.appendChild(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title', text: '气源与燃烧空气' }),
          h('p', { class: 'page-desc', text: '录入天然气（12T）与液化石油气（20Y）的热值、供气压力及燃烧特性；选用气源时按推荐孔径自动标定喷嘴。一次空气系数 α 是黄焰/蓝焰判定的核心输入。' }),
        ),
      ),
    );

    const gasCardsWrap = h('div', { class: 'gas-cards' });
    root.appendChild(gasCardsWrap);

    // 一次空气系数
    const alphaCard = card('一次空气系数 α', {
      subtitle: '实际引射一次空气 / 完全燃烧理论空气；α 低于该气源黄焰临界值即判黄焰',
    });
    const alphaHost = h('div');
    alphaCard.body.appendChild(alphaHost);
    const verdictHost = h('div', { class: 'alpha-verdict' });
    alphaCard.body.appendChild(verdictHost);
    root.appendChild(alphaCard.el);

    // 模型说明 + 当前气源详情
    const detailCard = card('气源参数与燃烧模型', { subtitle: '参数参与孔口流量、火焰速度与工况判定计算' });
    const detailHost = h('div', { class: 'kv-grid' });
    detailCard.body.appendChild(detailHost);
    root.appendChild(detailCard.el);

    function patchGas(id: string, mut: (g: GasSpec) => void) {
      store.update((s) => {
        const g = s.gases.find((x) => x.id === id)!;
        mut(g);
      });
    }

    function selectGas(id: GasId) {
      const g = store.state.gases.find((x) => x.id === id)!;
      store.update((s) => {
        s.params.gasId = id;
        // 换气源 => 按推荐孔径标定当前炉头喷嘴（试验室换气源流程）
        const b = s.burners.find((x) => x.id === s.params.burnerId)!;
        b.outer.nozzleDiameter = g.recommendedNozzle.outer;
        b.inner.nozzleDiameter = g.recommendedNozzle.inner;
        s.params.alpha = g.defaultAlpha;
      });
      toast(`已切换到${g.name}（${g.category}），喷嘴已按推荐值标定，α 重置为 ${g.defaultAlpha}`, 'success');
    }

    function buildGasCard(g: GasSpec): HTMLElement {
      const active = g.id === store.params.gasId;
      const cardEl = h('div', { class: `gas-card ${active ? 'active' : ''}`, dataset: { gas: g.id } },
        h('div', { class: 'gas-card-head' },
          h('div', { class: 'gas-title' },
            h('span', { class: `gas-dot gas-dot-${g.id}` }),
            h('div', {},
              h('div', { class: 'gas-name', text: g.name }),
              h('div', { class: 'gas-category', text: `${g.category} · ${g.note}` }),
            ),
          ),
          active ? regimeBadge(engine.result.regime, 'sm') : h('span', { class: 'tag', text: '未选用' }),
        ),
      );

      // 热值
      const calSlider = sliderRow({
        label: '低热值', value: g.calorific, min: 20, max: 120, step: 0.1, unit: ' MJ/m³',
        format: (v) => `${v.toFixed(1)} MJ/m³`,
        onChange: (v) => patchGas(g.id, (gg) => { gg.calorific = v; }),
      });
      // 压力
      const pSlider = sliderRow({
        label: '供气压力', value: g.pressure, min: 500, max: 4000, step: 50, unit: ' Pa',
        format: (v) => `${v.toFixed(0)} Pa（${(v / 1000).toFixed(2)} kPa）`,
        accent: '#7ef0d4',
        onChange: (v) => patchGas(g.id, (gg) => { gg.pressure = v; }),
      });

      const adv = h('details', { class: 'adv-details' },
        h('summary', { text: '燃烧特性高级参数（密度/理论空气量/燃烧速度/淬熄直径/黄焰临界）' }),
        h('div', { class: 'adv-grid' },
          numberInput('密度 kg/m³', g.density, { min: 0.3, max: 4, step: 0.01, onChange: (v) => patchGas(g.id, (gg) => { gg.density = v; }) }),
          numberInput('理论空气量 m³/m³', g.stoichAir, { min: 5, max: 30, step: 0.1, onChange: (v) => patchGas(g.id, (gg) => { gg.stoichAir = v; }) }),
          numberInput('基准燃烧速度 m/s', g.flameSpeed0, { min: 0.2, max: 0.6, step: 0.01, onChange: (v) => patchGas(g.id, (gg) => { gg.flameSpeed0 = v; }) }),
          numberInput('淬熄直径 mm', g.quenchDiameter, { min: 0.8, max: 3, step: 0.05, onChange: (v) => patchGas(g.id, (gg) => { gg.quenchDiameter = v; }) }),
          numberInput('黄焰临界 α', g.yellowLambda, { min: 0.3, max: 0.8, step: 0.01, onChange: (v) => patchGas(g.id, (gg) => { gg.yellowLambda = v; }) }),
          numberInput('默认 α', g.defaultAlpha, { min: 0.4, max: 1, step: 0.01, onChange: (v) => patchGas(g.id, (gg) => { gg.defaultAlpha = v; }) }),
        ),
      );

      const useBtn = button(active ? '当前气源' : '选用该气源并标定喷嘴', () => selectGas(g.id), {
        variant: active ? 'success' : 'primary',
        disabled: active,
        icon: 'gas',
      });

      cardEl.appendChild(h('div', { class: 'gas-card-body' }, calSlider.el, pSlider.el, adv));
      cardEl.appendChild(h('div', { class: 'gas-card-foot' },
        h('div', { class: 'gas-nozzle-hint', text: `推荐喷嘴：外 φ${g.recommendedNozzle.outer} / 内 φ${g.recommendedNozzle.inner} mm` }),
        useBtn,
      ));
      return cardEl;
    }

    function buildGasCards() {
      gasCardsWrap.innerHTML = '';
      for (const g of store.state.gases) gasCardsWrap.appendChild(buildGasCard(g));
    }

    let alphaSlider: ReturnType<typeof sliderRow> | null = null;
    let lastGasId = store.params.gasId;
    function buildAlpha() {
      alphaHost.innerHTML = '';
      const p = store.params;
      const g = store.gas;
      alphaSlider = sliderRow({
        label: `一次空气系数 α（当前${g.name}黄焰临界 ${g.yellowLambda.toFixed(2)}）`,
        value: p.alpha, min: 0.25, max: 1.15, step: 0.01,
        format: (v) => `α = ${v.toFixed(2)}`,
        accent: p.alpha < g.yellowLambda ? '#ffb63d' : '#5ec8ff',
        hint: 'α 越小越缺氧：低于临界值出现黄焰；α 过高且火孔流速大时可能离焰；接近 0.9~1.0 燃烧速度最高，低压低流速时易回火。',
        onChange: (v) => store.update((s) => { s.params.alpha = v; }),
      });
      alphaHost.appendChild(alphaSlider.el);
    }

    function refreshVerdict() {
      // 气源切换时重建 α 控件（标题中的气源名/临界值变化）
      if (lastGasId !== store.params.gasId) {
        lastGasId = store.params.gasId;
        buildAlpha();
      }
      const r = engine.result;
      const m = REGIME_META[r.regime];
      verdictHost.innerHTML = '';
      verdictHost.appendChild(h('div', { class: 'verdict-line', style: { borderColor: m.border, background: m.bg } },
        regimeBadge(r.regime, 'lg'),
        h('div', { class: 'verdict-text' },
          h('div', { class: 'verdict-title', text: r.verdict, style: { color: m.color } }),
          h('div', { class: 'verdict-desc', text: m.desc }),
        ),
      ));
      // 同步 α 滑块读数与强调色（外部场景/切换气源改了 α）
      if (alphaSlider) {
        alphaSlider.setValue(store.params.alpha);
        const input = alphaSlider.el.querySelector('input') as HTMLInputElement;
        input.style.setProperty('--slider-accent', store.params.alpha < store.gas.yellowLambda ? '#ffb63d' : '#5ec8ff');
      }
      // 更新卡片选中态与徽章（不重建输入框）
      gasCardsWrap.querySelectorAll<HTMLElement>('.gas-card').forEach((el) => {
        const id = el.dataset.gas!;
        el.classList.toggle('active', id === store.params.gasId);
        const head = el.querySelector('.gas-card-head');
        const oldBadge = head?.querySelector('.badge, .tag');
        if (oldBadge) oldBadge.remove();
        if (head) head.appendChild(id === store.params.gasId ? regimeBadge(r.regime, 'sm') : h('span', { class: 'tag', text: '未选用' }));
      });
      // 详情
      const g = store.gas;
      detailHost.innerHTML = '';
      detailHost.appendChild(h('div', { class: 'kv-grid' },
        kvRow('当前气源', `${g.name} ${g.category}`),
        kvRow('低热值', `${g.calorific.toFixed(1)} MJ/m³`),
        kvRow('供气压力', `${g.pressure.toFixed(0)} Pa（额定参考 ${g.id === 'ng' ? 2000 : 2800} Pa）`),
        kvRow('密度', `${g.density} kg/m³`),
        kvRow('理论空气量', `${g.stoichAir} m³/m³`),
        kvRow('基准燃烧速度', `${g.flameSpeed0} m/s`),
        kvRow('黄焰临界 α', g.yellowLambda.toFixed(2), g.yellowLambda > store.params.alpha ? '#ff6b6b' : '#5ec8ff'),
        kvRow('当前 α', store.params.alpha.toFixed(2), store.params.alpha < g.yellowLambda ? '#ffb63d' : '#5ec8ff'),
      ));
    }

    buildGasCards();
    buildAlpha();
    refreshVerdict();
    const unsub = engine.subscribe(() => refreshVerdict());

    return () => { unsub(); };
  },
};
