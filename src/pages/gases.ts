/** 气源页面：天然气 / 液化气，热值与压力录入 */
import { deleteGas, getState, saveGas, selectGas } from '../store';
import { h, clear, labelRow, numInput, toast } from '../dom';
import type { GasSource } from '../types';

export function renderGasesPage(root: HTMLElement): void {
  const s = getState();
  clear(root);
  const selected = s.gases.find((g) => g.id === s.selectedGasId) ?? s.gases[0];

  const list = h('div', { class: 'card list-card' },
    h('h2', {}, '气源库'),
    ...s.gases.map((g) =>
      h('button', {
        class: `list-item ${g.id === selected?.id ? 'active' : ''}`,
        onclick: () => { selectGas(g.id); renderGasesPage(root); },
      },
        h('strong', {}, g.name),
        h('small', { class: 'muted' }, `热值 ${g.calorificValue} MJ/m³ · 压力 ${g.pressure} Pa · 相对密度 ${g.relativeDensity}`),
      ),
    ),
    h('button', {
      class: 'btn',
      onclick: async () => {
        const id = `gas-${Date.now()}`;
        await saveGas({
          id,
          name: `新气源 ${s.gases.length + 1}`,
          calorificValue: 40,
          relativeDensity: 0.8,
          pressure: 2000,
          nozzleDischarge: 0.88,
          stoichAir: 10,
          laminarSpeedBase: 0.4,
          yellowProne: 0.5,
        });
        selectGas(id);
        renderGasesPage(root);
      },
    }, '＋ 新建气源'),
  );

  const editor = h('div', { class: 'card editor-card' });
  if (selected) renderEditor(editor, selected, root);
  root.append(h('div', { class: 'page-grid' }, list, editor));
}

function renderEditor(editor: HTMLElement, gas: GasSource, root: HTMLElement): void {
  clear(editor);
  const update = async (patch: Partial<GasSource>) => {
    await saveGas({ ...gas, ...patch });
    renderGasesPage(root);
  };

  const nameInput = h('input', { value: gas.name }) as HTMLInputElement;
  nameInput.addEventListener('change', () => update({ name: nameInput.value }));

  const note = h('textarea', { rows: '2' }) as HTMLTextAreaElement;
  note.value = gas.note ?? '';
  note.addEventListener('change', () => update({ note: note.value }));

  editor.append(
    h('h2', {}, '气源参数'),
    labelRow('气源名称', nameInput),
    h('div', { class: 'grid-2' },
      labelRow('基准热值 (MJ/m³)', numInput(gas.calorificValue, 0.5, 5, 200, (v) => update({ calorificValue: v })),
        '标态体积热值，决定热负荷'),
      labelRow('额定压力 (Pa)', numInput(gas.pressure, 50, 200, 10000, (v) => update({ pressure: v })),
        '天然气常 2000，液化气常 2800'),
      labelRow('相对密度（空气=1）', numInput(gas.relativeDensity, 0.01, 0.1, 3, (v) => update({ relativeDensity: v })),
        '影响喷嘴流量与引射能力'),
      labelRow('喷嘴流量系数 Cd', numInput(gas.nozzleDischarge, 0.01, 0.5, 0.99, (v) => update({ nozzleDischarge: v }))),
      labelRow('理论空气需求量', numInput(gas.stoichAir, 0.1, 1, 40, (v) => update({ stoichAir: v })),
        'm³ 空气 / m³ 燃气'),
      labelRow('层流燃烧速度基准 (m/s)', numInput(gas.laminarSpeedBase, 0.01, 0.1, 1.2, (v) => update({ laminarSpeedBase: v })),
        '回火/离焰判定核心参数'),
      labelRow('黄焰倾向系数 (0~1)', numInput(gas.yellowProne, 0.01, 0, 1, (v) => update({ yellowProne: v })),
        '液化气含碳量高，通常 >0.7'),
    ),
    labelRow('备注', note),
    h('div', { class: 'info-box' },
      h('strong', {}, '参数对工况的影响'),
      h('ul', {},
        h('li', {}, '燃烧速度越高 / 火孔流速越低 → 越易回火'),
        h('li', {}, '火孔流速超过约 1.8 倍燃烧速度 → 离焰'),
        h('li', {}, '黄焰倾向高 + 一次空气不足 + 大孔径 → 黄焰'),
      ),
    ),
    h('button', {
      class: 'btn danger',
      onclick: async () => {
        if (s_count(getState()) <= 1) return toast('至少保留一个气源', 'error');
        if (!confirm(`删除气源「${gas.name}」？`)) return;
        await deleteGas(gas.id);
        renderGasesPage(root);
      },
    }, '删除该气源'),
  );
}

function s_count(s: ReturnType<typeof getState>): number {
  return s.gases.length;
}
