/** 试验记录页面：参数/结果存档、回放、对比报告、JSON 导入导出 */
import { deleteExperiment, getState, hydrate } from '../store';
import { h, clear, toast, fmtDate, pct } from '../dom';
import { loadSession } from '../session';
import { navigate } from '../router';
import { experimentRepo } from '../db';
import { buildReport } from './report';
import type { ExperimentRecord } from '../types';
import { REGIME_STYLE } from './regimeStyle';

export function renderRecordsPage(root: HTMLElement): void {
  clear(root);
  const records = getState().records;

  const toolbar = h('div', { class: 'records-toolbar' },
    h('h2', {}, `试验记录（${records.length} 组）`),
    h('div', { class: 'btn-row' },
      h('button', {
        class: 'btn primary',
        disabled: records.length ? undefined : 'true',
        onclick: () => exportReport(records),
      }, '📄 生成对比报告'),
      h('button', {
        class: 'btn',
        disabled: records.length ? undefined : 'true',
        onclick: () => exportJson(),
      }, '导出 JSON'),
      (() => {
        const input = h('input', {
          type: 'file', accept: 'application/json', class: 'hidden-file',
        }) as HTMLInputElement;
        input.addEventListener('change', () => importJson(input));
        return h('label', { class: 'btn ghost file-label' }, '导入 JSON', input);
      })(),
    ),
  );

  if (records.length === 0) {
    root.append(toolbar, h('div', { class: 'card empty-tip' },
      h('p', {}, '还没有试验记录。'),
      h('button', { class: 'btn primary', onclick: () => navigate('sim') }, '去仿真页运行第一组试验 →'),
    ));
    return;
  }

  const table = h('div', { class: 'card' },
    h('table', { class: 'data-table records-table' },
      h('thead', {}, h('tr', {},
        h('th', {}, '试验名称'), h('th', {}, '时间'), h('th', {}, 'α'), h('th', {}, '负荷 kW'),
        h('th', {}, '焰高 mm'), h('th', {}, '工况'), h('th', {}, '热效率'), h('th', {}, '照片'), h('th', {}, '操作'),
      )),
      h('tbody', {},
        ...records.map((rec) => recordRow(rec, root)),
      ),
    ),
  );

  root.append(toolbar, table);
}

function recordRow(rec: ExperimentRecord, root: HTMLElement): HTMLElement {
  const p = rec.params;
  const r = rec.result;
  return h('tr', {},
    h('td', {}, h('strong', {}, rec.name)),
    h('td', { class: 'muted' }, fmtDate(rec.createdAt)),
    h('td', {}, p.primaryAirRatio.toFixed(2)),
    h('td', {}, r.actualLoad.toFixed(2)),
    h('td', {}, r.flameHeight.toFixed(1)),
    h('td', {}, h('span', { class: `badge ${badgeCls(rec.result.regime)}` }, REGIME_STYLE[rec.result.regime].name)),
    h('td', {}, pct(r.thermalEfficiency)),
    h('td', {}, rec.photo?.dataUrl ? '✅' : '—'),
    h('td', {}, h('div', { class: 'btn-row tight' },
      h('button', {
        class: 'btn tiny',
        onclick: () => {
          loadSession(rec.params);
          toast('已回放该组参数，可在仿真页查看对应火焰', 'ok');
          navigate('sim');
        },
      }, '回放'),
      h('button', {
        class: 'btn tiny ghost',
        onclick: () => exportReport([rec]),
      }, '报告'),
      h('button', {
        class: 'btn tiny danger',
        onclick: async () => {
          if (!confirm(`删除记录「${rec.name}」？`)) return;
          await deleteExperiment(rec.id);
          renderRecordsPage(root);
        },
      }, '删除'),
    )),
  );
}

function badgeCls(regime: string): string {
  return {
    'normal-blue': 'badge-blue',
    yellow: 'badge-yellow',
    lift: 'badge-purple',
    flashback: 'badge-red',
  }[regime] ?? 'badge-blue';
}

function exportReport(records: ExperimentRecord[]): void {
  const html = buildReport(records);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `火焰仿真对比报告-${Date.now()}.html` }) as HTMLAnchorElement;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(`已生成 ${records.length} 组试验的对比报告（可浏览器打印为 PDF）`, 'ok');
}

async function exportJson(): Promise<void> {
  const json = await experimentRepo.export(true);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `火焰试验记录-${Date.now()}.json` }) as HTMLAnchorElement;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('JSON 已导出', 'ok');
}

async function importJson(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as { records?: ExperimentRecord[] };
    if (!Array.isArray(parsed.records)) throw new Error('文件中找不到 records 数组');
    let n = 0;
    for (const rec of parsed.records) {
      if (!rec.id || !rec.params || !rec.result) continue;
      await experimentRepo.save(rec);
      n++;
    }
    toast(`成功导入 ${n} 条试验记录`, 'ok');
    await hydrate();
    renderRecordsPage(document.getElementById('page-root')!);
  } catch (err) {
    toast(`导入失败：${(err as Error).message}`, 'error');
  } finally {
    input.value = '';
  }
}
