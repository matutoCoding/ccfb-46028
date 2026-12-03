// 气源页：天然气/液化气等的热值、压力、燃烧速度录入
import { deleteGas, getState, saveGas } from '../state';
import type { GasSource } from '../types';
import { h, uid } from '../util';
import { btn, card, emptyHint, field, numberInput, table, textInput, toast } from '../ui';

function editor(gas: GasSource, onDone: () => void): HTMLElement {
  const wrap = h('div', { className: 'editor-overlay' }, h('div', { className: 'editor-modal' }));
  const modal = wrap.firstElementChild as HTMLElement;
  const nameIn = textInput(gas.name);
  const codeIn = textInput(gas.code);
  const cvIn = numberInput(gas.calorificValue, 0.5, 1);
  const pIn = numberInput(gas.pressure, 50, 100);
  const svIn = numberInput(gas.burningVelocity, 0.01, 0.05, 1.5);
  const saIn = numberInput(gas.stoichAir, 0.1, 1);
  const remarkIn = textInput(gas.remark ?? '');

  const save = btn('保存气源', 'primary');
  save.addEventListener('click', async () => {
    gas.name = nameIn.value.trim() || '未命名气源';
    gas.code = codeIn.value.trim() || '—';
    gas.calorificValue = Number(cvIn.value);
    gas.pressure = Number(pIn.value);
    gas.burningVelocity = Number(svIn.value);
    gas.stoichAir = Number(saIn.value);
    gas.remark = remarkIn.value;
    await saveGas(gas);
    toast('气源已保存');
    onDone();
  });
  const cancel = btn('取消');
  cancel.addEventListener('click', onDone);

  modal.append(
    h('h3', { text: gas.id.startsWith('new') ? '新建气源' : `编辑气源 · ${gas.code}` }),
    field('气源名称', nameIn),
    field('代号', codeIn, '如 12T（天然气）/ 20Y（液化气）'),
    field('热值 (MJ/m³)', cvIn),
    field('额定供气压力 (Pa)', pIn),
    field('基准层流燃烧速度 (m/s)', svIn, '天然气约 0.38，液化气约 0.43'),
    field('理论空气量 (m³/m³)', saIn, '完全燃烧 1m³ 燃气所需空气体积'),
    field('备注', remarkIn),
    h('div', { className: 'modal-actions' }, cancel, save),
  );
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) onDone();
  });
  return wrap;
}

export function renderGases(): HTMLElement {
  const s = getState();
  const page = h('div', { className: 'page' });
  const head = h('div', { className: 'page-head' },
    h('div', {}, h('h2', { text: '气源管理' }), h('p', { text: '录入燃气热值、供气压力与燃烧特性，仿真按气源参数计算火焰速度与空气量' })),
  );
  const add = btn('＋ 新建气源', 'primary');
  head.appendChild(add);
  page.appendChild(head);

  if (s.gases.length === 0) {
    page.appendChild(emptyHint('暂无气源数据'));
    return page;
  }

  const rows: (string | Node)[][] = s.gases.map((g) => {
    const edit = btn('编辑');
    edit.addEventListener('click', () => {
      document.body.appendChild(editor(structuredClone(g), () => {
        document.querySelectorAll('.editor-overlay').forEach((n) => n.remove());
      }));
    });
    const del = btn('删除', 'danger');
    del.addEventListener('click', async () => {
      if (!confirm(`确认删除气源「${g.name}」？`)) return;
      await deleteGas(g.id);
      toast('气源已删除');
    });
    return [
      h('div', {}, h('strong', { text: g.name }), h('div', { className: 'sub', text: g.remark ?? '' })) as unknown as string,
      g.code,
      `${g.calorificValue.toFixed(1)} MJ/m³`,
      `${g.pressure} Pa`,
      `${g.burningVelocity.toFixed(2)} m/s`,
      `${g.stoichAir.toFixed(1)} m³/m³`,
      h('div', { className: 'row-actions' }, edit, del) as unknown as string,
    ];
  });

  page.appendChild(card('气源列表', table(['气源', '代号', '热值', '压力', '燃烧速度', '理论空气量', '操作'], rows)));

  add.addEventListener('click', () => {
    const fresh: GasSource = {
      id: uid('new'),
      name: '新气源',
      code: '—',
      calorificValue: 36,
      pressure: 2000,
      burningVelocity: 0.38,
      stoichAir: 9.6,
      createdAt: Date.now(),
    };
    document.body.appendChild(editor(fresh, () => {
      document.querySelectorAll('.editor-overlay').forEach((n) => n.remove());
    }));
  });
  return page;
}
