// 页面 2：气源录入（天然气 / 液化气 / 自定义，热值、压力、密度、理论空气量、火焰速度）
import { h, icon, fmt } from '../ui/dom';
import { btn, card, numberField, selectField, textField, toast, openModal } from '../ui/components';
import { BUILTIN_GASES } from '../core/data';
import { store } from '../state/store';
import { uid } from '../core/rng';
import type { GasSource, GasKind } from '../core/types';

function allGases(): GasSource[] {
  return [...BUILTIN_GASES, ...store.customGases];
}

function wobbe(g: GasSource): number {
  const relDensity = g.densityKgM3 / 1.225; // 相对空气密度
  return g.calorificValue / Math.sqrt(relDensity);
}

export function mountGasPage(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  page.appendChild(
    h('div', { class: 'page-head' },
      h('div', {},
        h('h2', { class: 'page-title' }, icon('gas', 24), '气源录入'),
        h('p', { class: 'page-desc' }, '录入燃气种类与物性：低热值、供气压力、密度、理论空气量与层流火焰速度。这些参数直接进入流量、火焰高度、颜色与工况判定计算。'),
      ),
      h('div', { class: 'page-actions' },
        btn('新增气源', () => {
          const g: GasSource = {
            id: uid('gas-custom'),
            name: '自定义气源 ' + (store.customGases.length + 1),
            kind: 'custom',
            calorificValue: 40,
            pressureKpa: 2.0,
            densityKgM3: 0.8,
            stoichAir: 9.8,
            flameSpeedMs: 0.4,
            quenchMm: 1.2,
            builtin: false,
          };
          store.customGases.push(g);
          store.draft.gas = structuredClone(g);
          store.commit();
          renderCards();
          renderEditor();
          toast('已新增自定义气源', 'success');
        }, { variant: 'primary', icon: 'plus' }),
      ),
    ),
  );

  const cardGrid = h('div', { class: 'entity-grid mb-16' });
  page.appendChild(cardGrid);

  const editorHost = h('div');
  page.appendChild(card('气源参数编辑', editorHost));

  const refCard = card('典型气源参考值',
    h('div', { class: 'compare-table-wrap' },
      h('table', { class: 'compare-table', style: { minWidth: '560px' } },
        h('thead', {}, h('tr', {},
          h('th', {}, '气源'), h('th', {}, '低热值 MJ/m³'), h('th', {}, '压力 kPa'), h('th', {}, '密度 kg/m³'),
          h('th', {}, '理论空气量'), h('th', {}, '火焰速度 m/s'), h('th', {}, '华白数 MJ/m³'))),
        h('tbody', {},
          h('tr', {}, h('td', { style: { textAlign: 'left' } }, '天然气 12T（甲烷为主）'), h('td', { class: 'mono' }, '35.6'), h('td', { class: 'mono' }, '2.0'), h('td', { class: 'mono' }, '0.72'), h('td', { class: 'mono' }, '9.52'), h('td', { class: 'mono' }, '0.42'), h('td', { class: 'mono' }, fmt(wobbe(BUILTIN_GASES[0]), 1))),
          h('tr', {}, h('td', { style: { textAlign: 'left' } }, '液化石油气 20Y（丙烷为主）'), h('td', { class: 'mono' }, '93.0'), h('td', { class: 'mono' }, '2.8'), h('td', { class: 'mono' }, '2.05'), h('td', { class: 'mono' }, '24.0'), h('td', { class: 'mono' }, '0.46'), h('td', { class: 'mono' }, fmt(wobbe(BUILTIN_GASES[1]), 1))),
        ),
      ),
    ),
    h('p', { class: 'field-hint mt-8' }, '华白数 W = 热值 / √相对密度，是判断燃气互换性的指标；本系统的喷嘴流量按孔口方程 Q=Cd·A·√(2Δp/ρ) 计算。'),
  );
  page.appendChild(refCard);

  function renderEditor(): void {
    editorHost.innerHTML = '';
    const g = store.draft.gas;
    const nameField = textField('气源名称', g.name, (v) => { g.name = v; store.commit(); renderCards(); });
    const kindSel = selectField('气源种类', [
      { value: 'natural', label: '天然气（甲烷为主）' },
      { value: 'lpg', label: '液化石油气（丙烷/丁烷）' },
      { value: 'custom', label: '自定义 / 其他燃气' },
    ], g.kind, (v) => {
      g.kind = v as GasKind;
      if (v === 'natural') Object.assign(g, { calorificValue: 36, pressureKpa: 2.0, densityKgM3: 0.72, stoichAir: 9.52, flameSpeedMs: 0.42, quenchMm: 1.2 });
      if (v === 'lpg') Object.assign(g, { calorificValue: 93, pressureKpa: 2.8, densityKgM3: 2.05, stoichAir: 24, flameSpeedMs: 0.46, quenchMm: 1.0 });
      store.commit();
      renderEditor();
      renderCards();
    });
    const cv = numberField('低热值', g.calorificValue, (v) => { g.calorificValue = v; store.commit(); }, { min: 5, max: 160, step: 0.1, unit: 'MJ/m³', digits: 1 });
    const pres = numberField('供气压力', g.pressureKpa, (v) => { g.pressureKpa = v; store.commit(); }, { min: 0.2, max: 8, step: 0.1, unit: 'kPa', digits: 2 });
    const dens = numberField('标准密度', g.densityKgM3, (v) => { g.densityKgM3 = v; store.commit(); }, { min: 0.3, max: 4, step: 0.01, unit: 'kg/m³', digits: 2 });
    const air = numberField('理论空气量', g.stoichAir, (v) => { g.stoichAir = v; store.commit(); }, { min: 3, max: 32, step: 0.1, unit: 'm³/m³', digits: 1 });
    const fs = numberField('层流火焰速度', g.flameSpeedMs, (v) => { g.flameSpeedMs = v; store.commit(); }, { min: 0.1, max: 1, step: 0.01, unit: 'm/s', digits: 2 });
    const quench = numberField('淬熄直径参考', g.quenchMm, (v) => { g.quenchMm = v; store.commit(); }, { min: 0.4, max: 3, step: 0.05, unit: 'mm', digits: 2 });

    const wobbeCard = h('div', { class: 'stat-card stat-accent' },
      h('div', { class: 'stat-label' }, '华白数 W（互换性指标）'),
      h('div', { class: 'stat-value' }, fmt(wobbe(g), 1), h('span', { class: 'stat-unit' }, 'MJ/m³')),
      h('div', { class: 'stat-sub' }, `相对密度 ${fmt(g.densityKgM3 / 1.225, 2)}`),
    );

    editorHost.appendChild(h('div', { class: 'grid grid-3' },
      h('div', { class: 'field' }, nameField),
      kindSel,
      wobbeCard,
      cv, pres, dens, air, fs, quench,
    ));

    if (!g.builtin) {
      editorHost.appendChild(
        h('div', { class: 'mt-12' }, btn('删除此自定义气源', () => {
          openModal('删除自定义气源', h('p', { class: 'small text-muted' }, `确定删除「${g.name}」？`), [
            { label: '取消' },
            {
              label: '删除', variant: 'danger',
              onClick: (m) => {
                store.customGases = store.customGases.filter((x) => x.id !== g.id);
                store.draft.gas = structuredClone(BUILTIN_GASES[0]);
                store.commit();
                m.close();
                renderCards();
                renderEditor();
                toast('已删除，回退到天然气', 'success');
              },
            },
          ]);
        }, { variant: 'danger', icon: 'trash', size: 'sm' })),
      );
    }
  }

  function renderCards(): void {
    cardGrid.innerHTML = '';
    for (const g of allGases()) {
      const selected = g.id === store.draft.gas.id;
      const c = h('div', {
        class: `entity-card ${selected ? 'is-selected' : ''}`,
        onClick: () => {
          store.draft.gas = structuredClone(g);
          store.commit();
          renderCards();
          renderEditor();
          toast(`已选择气源：${g.name}`, 'info', 1600);
        },
      },
        h('h4', {}, g.name),
        h('div', { class: 'entity-model' }, g.kind === 'natural' ? 'NATURAL GAS · 12T' : g.kind === 'lpg' ? 'LPG · 20Y' : 'CUSTOM'),
        h('p', { class: 'entity-desc' }, `热值 ${g.calorificValue} MJ/m³ · 压力 ${g.pressureKpa} kPa · 理论空气 ${g.stoichAir} m³/m³`),
        h('div', { class: 'entity-meta' },
          h('span', { class: 'tag tag-accent' }, `W=${fmt(wobbe(g), 1)}`),
          h('span', { class: 'tag' }, `ρ=${g.densityKgM3}`),
          h('span', { class: 'tag' }, `S_L=${g.flameSpeedMs}m/s`),
          g.builtin ? h('span', { class: 'tag tag-good' }, '内置') : h('span', { class: 'tag tag-warn' }, '自定义'),
        ),
      );
      cardGrid.appendChild(c);
    }
  }

  renderCards();
  renderEditor();

  return () => { /* 页面无外部监听 */ };
}
