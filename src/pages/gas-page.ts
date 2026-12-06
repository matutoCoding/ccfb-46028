/** 气源参数页: 天然气/液化气等, 热值、压力、理论空气量、黄焰极限 */
import type { GasSource } from '../sim/types';
import { put, remove } from '../db/indexeddb';
import { getGases, refreshAll } from '../ui/store';
import { h, mount, numberField, selectField, textAreaField, textField, toast } from '../ui/dom';
import { uid } from '../sim/rng';

const view = (): HTMLElement => document.querySelector<HTMLElement>('#view')!;

const KIND_LABEL: Record<GasSource['kind'], string> = {
  NG: '天然气',
  LPG: '液化石油气',
  MG: '人工煤气',
};

export function renderGasPage(): void {
  let selected = getGases()[0]?.id ?? '';
  let draft: GasSource = getGases()[0] ? structuredClone(getGases()[0]) : blankGas();

  const head = h('div', { class: 'page-head' },
    h('h2', {}, '气源参数'),
    h('p', {}, '录入气源热值、额定压力与燃烧化学参数; 黄焰极限一次空气系数是工况判定的关键阈值'),
  );

  const listCard = h('div', { class: 'card' });
  const editorCard = h('div', { class: 'card' });
  const refCard = h('div', { class: 'card' },
    h('h3', {}, '常用参考值'),
    h('div', { class: 'kv' },
      h('dt', {}, '天然气 12T'), h('dd', {}, '热值 34~38 MJ/Nm³ · 压力 2.0kPa · 理论空气 9.5'),
      h('dt', {}, '液化气 20Y'), h('dd', {}, '热值 90~100 MJ/Nm³ · 压力 2.8kPa · 理论空气 24~27'),
      h('dt', {}, '黄焰机理'), h('dd', {}, 'α 低于极限时碳氢裂解, 碳粒白炽发光'),
    ),
  );

  const renderList = (): void => {
    mount(listCard,
      h('h3', {}, '气源列表', h('button', {
        class: 'small ghost',
        onClick: () => { selected = ''; draft = blankGas(); renderList(); renderEditor(); },
      }, '+ 新建气源')),
      ...getGases().map((g) => h('div', {
        class: `list-item ${g.id === selected ? 'sel' : ''}`,
        onClick: () => { selected = g.id; draft = structuredClone(g); renderList(); renderEditor(); },
      },
        h('div', {},
          h('div', { class: 'name' }, `${KIND_LABEL[g.kind]} · ${g.name}`),
          h('div', { class: 'meta' }, `${g.calorificValue} MJ/Nm³ · ${g.ratedPressure}Pa · 黄焰极限 α=${g.yellowTipAlpha}`),
        ),
        h('div', { class: 'list-actions' },
          h('button', {
            class: 'small danger',
            onClick: async (e: Event) => {
              e.stopPropagation();
              if (!confirm(`删除气源「${g.name}」? 历史试验记录仍保留其结果快照。`)) return;
              await remove('gases', g.id);
              await refreshAll();
              if (selected === g.id) {
                selected = getGases()[0]?.id ?? '';
                draft = getGases()[0] ? structuredClone(getGases()[0]) : blankGas();
              }
              renderList();
              renderEditor();
            },
          }, '删除'),
        ),
      )),
    );
  };

  const renderEditor = (): void => {
    const g = draft;
    const isNew = !getGases().some((x) => x.id === g.id);
    mount(editorCard,
      h('h3', {}, isNew ? '新建气源' : `编辑: ${g.name}`),
      textField('气源名称', g.name, (v) => { g.name = v; }),
      selectField('气源类别', g.kind, [
        { value: 'NG', text: '天然气 (NG)' },
        { value: 'LPG', text: '液化石油气 (LPG)' },
        { value: 'MG', text: '人工煤气 (MG)' },
      ], (v) => { g.kind = v as GasSource['kind']; }),
      h('div', { class: 'field-row' },
        numberField('低位热值', g.calorificValue, 5, 130, 0.1, ' MJ/Nm³', (v) => { g.calorificValue = v; }),
        numberField('相对密度', g.relativeDensity, 0.3, 2.5, 0.01, '', (v) => { g.relativeDensity = v; }),
      ),
      h('div', { class: 'field-row' },
        numberField('额定压力', g.ratedPressure, 500, 5000, 50, 'Pa', (v) => { g.ratedPressure = v; }),
        numberField('理论空气量', g.stoichAir, 3, 32, 0.1, ' Nm³/Nm³', (v) => { g.stoichAir = v; }),
      ),
      numberField('黄焰极限 α', g.yellowTipAlpha, 0.3, 0.8, 0.01, '', (v) => { g.yellowTipAlpha = v; }),
      textAreaField('备注', g.note, (v) => { g.note = v; }),
      h('div', { class: 'btn-row' },
        h('button', {
          onClick: async () => {
            if (!g.name.trim()) { toast('请填写气源名称', 'err'); return; }
            g.updatedAt = Date.now();
            if (isNew) { g.id = uid('gas'); g.createdAt = Date.now(); }
            await put('gases', g);
            await refreshAll();
            selected = g.id;
            toast(isNew ? '气源已创建' : '气源已保存', 'ok');
            renderList();
            renderEditor();
          },
        }, isNew ? '创建气源' : '保存修改'),
        h('button', {
          class: 'ghost',
          onClick: () => {
            draft = getGases()[0] ? structuredClone(getGases()[0]) : blankGas();
            selected = getGases()[0]?.id ?? '';
            renderList();
            renderEditor();
          },
        }, '重置'),
      ),
    );
  };

  renderList();
  renderEditor();
  mount(view(), head, h('div', { class: 'grid grid-side' }, listCard, h('div', { class: 'grid' }, editorCard, refCard)));
}

function blankGas(): GasSource {
  return {
    id: '',
    name: '新气源',
    kind: 'NG',
    calorificValue: 36,
    relativeDensity: 0.56,
    ratedPressure: 2000,
    stoichAir: 9.5,
    yellowTipAlpha: 0.55,
    note: '',
    createdAt: 0,
    updatedAt: 0,
  };
}
