// ============================================================
// 页面 2：气源管理
//  录入/编辑天然气、液化石油气及自定义气源：热值、压力、密度、
//  理论空气量、燃烧速度、黄焰临界 λ；保存入 IndexedDB 并可设为
//  当前仿真气源。显示华白数等派生指标辅助换气适配判断。
// ============================================================
import type { GasSource, GasKind } from '../../core/types';
import { store } from '../../state';
import { el, button, numberInput, textInput, toast } from '../dom';

/** 华白数 W = 热值 / sqrt(相对密度)，相对密度以空气=1.293 kg/m³ 为基准 */
function wobbe(g: GasSource): number {
  const rel = g.density / 1.293;
  return g.calorificValue / Math.sqrt(Math.max(rel, 1e-6));
}

function blankGas(): GasSource {
  return {
    id: `gas-custom-${Date.now().toString(36)}`,
    name: '自定义气源',
    kind: 'natural',
    calorificValue: 38,
    pressure: 2000,
    density: 0.75,
    stoichAir: 9.6,
    flameSpeed: 38,
    yellowLambdaThreshold: 0.62,
    note: '用户录入气源',
    builtin: false,
  };
}

export function mountGasPage(root: HTMLElement): () => void {
  root.innerHTML = '';
  const drafts: GasSource[] = structuredClone(store.gases);
  const host = el('div.catalog-grid', { style: { gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))' } });

  const head = el('div.page-head',
    el('h2', '气源管理'),
    el('p', '录入燃气热值与供气压力是流量与热负荷计算的基础；密度、理论空气量与燃烧速度决定火焰高度和工况边界。' +
      '天然气与液化气需匹配不同喷嘴孔径（在炉头页按气源配置），切换气源时系统会提示调整一次空气比。'),
    el('div.row', { style: { marginTop: '12px' } },
      button('＋ 新增气源', () => {
        drafts.push(blankGas());
        render();
        window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
      }, 'primary', ''),
    ),
  );
  root.append(head, host);

  function render(): void {
    host.innerHTML = '';
    for (const g of drafts) {
      const isCurrent = store.session.gasId === g.id;
      const cardEl = el('section.card.catalog-card', { class: `card catalog-card${isCurrent ? ' selected' : ''}` },
        el('div.row', { style: { justifyContent: 'space-between' } },
          el('h3', { style: { margin: 0 } }, g.name),
          isCurrent ? el('span.badge.badge-blue', { style: { fontSize: '11px' } }, el('span.badge-dot'), '当前气源')
            : el('span.tag', g.kind === 'natural' ? '天然气类' : '液化气类'),
        ),
        textField('气源名称', g.name, (v) => { g.name = v; }),
        el('label.field-row', null,
          el('span.field-label', '气源种类'),
          (() => {
            const sel = el('select.ctrl-select', {
              onChange: (e: Event) => {
                g.kind = (e.target as HTMLSelectElement).value as GasKind;
                // 切换种类时给一组合理的工程默认值（仅当仍接近旧默认时不强制）
                if (g.kind === 'lpg') {
                  g.calorificValue = g.calorificValue < 60 ? 104 : g.calorificValue;
                  g.pressure = g.pressure < 2500 ? 2800 : g.pressure;
                  g.density = g.density < 1.2 ? 2.0 : g.density;
                  g.stoichAir = g.stoichAir < 15 ? 24.5 : g.stoichAir;
                  g.flameSpeed = g.flameSpeed < 35 ? 42 : g.flameSpeed;
                  g.yellowLambdaThreshold = g.yellowLambdaThreshold < 0.65 ? 0.72 : g.yellowLambdaThreshold;
                } else {
                  g.calorificValue = g.calorificValue > 60 ? 36 : g.calorificValue;
                  g.pressure = g.pressure > 2500 ? 2000 : g.pressure;
                  g.density = g.density > 1.2 ? 0.72 : g.density;
                  g.stoichAir = g.stoichAir > 15 ? 9.5 : g.stoichAir;
                  g.flameSpeed = g.flameSpeed > 40 ? 38 : g.flameSpeed;
                  g.yellowLambdaThreshold = g.yellowLambdaThreshold > 0.65 ? 0.6 : g.yellowLambdaThreshold;
                }
                render();
              },
            },
              el('option', { value: 'natural', selected: g.kind === 'natural' }, '天然气（甲烷为主）'),
              el('option', { value: 'lpg', selected: g.kind === 'lpg' }, '液化石油气（丙烷/丁烷）'),
            ) as HTMLSelectElement;
            return sel;
          })(),
        ),
        el('div.grid.grid-2', { style: { gap: '10px' } },
          numberInput('低热值', g.calorificValue, (v) => { g.calorificValue = v; refreshDerived(); }, { min: 10, max: 160, step: 0.5, unit: 'MJ/m³' }),
          numberInput('额定压力', g.pressure, (v) => { g.pressure = v; }, { min: 500, max: 6000, step: 50, unit: 'Pa' }),
          numberInput('标准密度', g.density, (v) => { g.density = v; refreshDerived(); }, { min: 0.3, max: 4, step: 0.01, unit: 'kg/m³' }),
          numberInput('理论空气量', g.stoichAir, (v) => { g.stoichAir = v; }, { min: 3, max: 40, step: 0.1, unit: 'm³/m³' }),
          numberInput('基准燃烧速度', g.flameSpeed, (v) => { g.flameSpeed = v; }, { min: 20, max: 60, step: 1, unit: 'cm/s' }),
          numberInput('黄焰临界 λ1', g.yellowLambdaThreshold, (v) => { g.yellowLambdaThreshold = v; }, { min: 0.4, max: 0.9, step: 0.01 }),
        ),
        textField('备注', g.note, (v) => { g.note = v; }),
        el('div.spec-line', null, el('span', '华白数 W（派生）'), el('b.mono', { id: `wobbe-${g.id}` }, `${wobbe(g).toFixed(1)} MJ/m³`)),
        el('div.card-actions',
          button('保存气源', async () => {
            if (!g.name.trim()) { toast('气源名称不能为空', 'err'); return; }
            await store.upsertGas(structuredClone(g));
            toast(`气源「${g.name}」已保存`, 'ok');
          }, 'primary', ''),
          button(isCurrent ? '✓ 当前气源' : '设为当前', () => {
            store.setGasId(g.id);
            render();
            toast(`当前气源：${g.name}`, 'ok');
          }, isCurrent ? 'primary' : 'ghost', ''),
        ),
      );
      host.appendChild(cardEl);
    }
  }

  function refreshDerived(): void {
    // 华白数在输入后即时刷新（轻量）
    for (const g of drafts) {
      const node = root.querySelector(`#wobbe-${CSS.escape(g.id)}`);
      if (node) node.textContent = `${wobbe(g).toFixed(1)} MJ/m³`;
    }
  }

  render();
  return () => {};
}

function textField(label: string, value: string, onCommit: (v: string) => void): HTMLElement {
  const input = el('input.ctrl-input', {
    type: 'text', value,
    onChange: (e: Event) => onCommit((e.target as HTMLInputElement).value),
  }) as HTMLInputElement;
  return el('label.field-row', null, el('span.field-label', label), input);
}
