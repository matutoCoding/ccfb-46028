// 页面 7：试验记录 —— IndexedDB 试验库、筛选、多选对比报告、导出/打印、数据维护
import { h, card, button, toast } from '../dom';
import { regimeBadge } from '../widgets';
import { chartCard, downloadText } from '../charts';
import { db, photoURL } from '../../core/db';
import { seedDatabase, saveCurrentExperiment } from '../../core/seed';
import { REGIME_META, REGIME_LIST } from '../../core/constants';
import { parseHash, navigate } from '../router';
import type { PageModule } from '../router';
import type { ExperimentRecord, PhotoRecord, Regime } from '../../core/types';

const MAX_COMPARE = 6;

export const RecordsPage: PageModule = {
  mount(root, ctx) {
    const { store, engine } = ctx;
    root.classList.add('page', 'page-records');
    const highlightId = parseHash().query.get('highlight');

    root.appendChild(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title', text: '试验记录与对比报告' }),
          h('p', { class: 'page-desc', text: '每组参数快照（炉头+气源+工况）与仿真结果、实测/生成照片均存入 IndexedDB；勾选记录生成多方案对比报告，可导出 JSON/CSV 或打印。' }),
        ),
        h('div', { class: 'page-head-actions' },
          button('保存当前工况', async () => {
            const rec = await saveCurrentExperiment(engine.snapshot(), engine.result);
            toast(`已保存记录「${rec.name}」`, 'success');
            await load();
          }, { variant: 'primary', icon: 'save' }),
          button('导出 CSV', () => exportCSV(), { variant: 'ghost', icon: 'download' }),
          button('导出 JSON 报告', () => exportJSON(), { variant: 'ghost', icon: 'download' }),
          button('重建种子数据', () => resetSeed(), { variant: 'danger', icon: 'refresh' }),
        ),
      ),
    );

    // 筛选工具栏
    const filterBar = h('div', { class: 'filter-bar' });
    const regimeFilter = h('select', { class: 'select', on: { change: (e) => { filters.regime = (e.target as HTMLSelectElement).value as Regime | 'all'; renderList(); } } },
      h('option', { attrs: { value: 'all' }, text: '全部工况' }),
      ...REGIME_LIST.map((r) => h('option', { attrs: { value: r }, text: REGIME_META[r].label })),
    ) as HTMLSelectElement;
    const burnerFilter = h('select', { class: 'select', on: { change: (e) => { filters.burner = (e.target as HTMLSelectElement).value; renderList(); } } },
      h('option', { attrs: { value: 'all' }, text: '全部炉头' }),
      ...store.state.burners.map((b) => h('option', { attrs: { value: b.id }, text: b.short })),
    ) as HTMLSelectElement;
    const gasFilter = h('select', { class: 'select', on: { change: (e) => { filters.gas = (e.target as HTMLSelectElement).value; renderList(); } } },
      h('option', { attrs: { value: 'all' }, text: '全部气源' }),
      h('option', { attrs: { value: 'ng' }, text: '天然气' }),
      h('option', { attrs: { value: 'lpg' }, text: '液化气' }),
    ) as HTMLSelectElement;
    const searchInput = h('input', {
      class: 'input search-input', attrs: { type: 'search', placeholder: '搜索记录名称 / 备注…' },
      on: { input: (e) => { filters.q = (e.target as HTMLInputElement).value.trim().toLowerCase(); renderList(); } },
    }) as HTMLInputElement;
    const countLabel = h('span', { class: 'filter-count' });
    filterBar.appendChild(regimeFilter);
    filterBar.appendChild(burnerFilter);
    filterBar.appendChild(gasFilter);
    filterBar.appendChild(searchInput);
    filterBar.appendChild(countLabel);
    root.appendChild(filterBar);

    const listCard = card('试验列表', { subtitle: '点击行首勾选加入对比（最多 6 组）' });
    const tableHost = h('div', { class: 'table-scroll' });
    listCard.body.appendChild(tableHost);
    root.appendChild(listCard.el);

    const reportCard = card('对比报告', { subtitle: '勾选记录后自动生成' });
    const reportHost = h('div');
    reportCard.body.appendChild(reportHost);
    root.appendChild(reportCard.el);

    const printBtn = button('打印 / 另存 PDF', () => window.print(), { variant: 'ghost', size: 'sm', icon: 'download' });
    reportCard.head.appendChild(printBtn);

    // ---------- 数据 ----------
    let records: ExperimentRecord[] = [];
    let photos: PhotoRecord[] = [];
    const photoUrl = new Map<string, string>();
    const selected = new Set<string>();
    const filters = { regime: 'all' as Regime | 'all', burner: 'all', gas: 'all', q: '' };
    let progressLine: HTMLElement | null = null;

    function photoUrlFor(rec: ExperimentRecord): string | undefined {
      if (!rec.photoId) return undefined;
      const p = photos.find((x) => x.id === rec.photoId);
      if (!p) return undefined;
      let u = photoUrl.get(p.id);
      if (!u) { u = photoURL(p); photoUrl.set(p.id, u); }
      return u;
    }

    async function load() {
      records = await db.getAllExperiments();
      photos = await db.getAllPhotos();
      // 默认勾选前 4 条（最新排期的不同方案）
      if (selected.size === 0 && records.length) {
        records.slice(0, 4).forEach((r) => selected.add(r.id));
      }
      renderList();
      renderReport();
      if (highlightId) {
        requestAnimationFrame(() => {
          const row = tableHost.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(highlightId)}"]`);
          row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          row?.classList.add('row-highlight');
          setTimeout(() => row?.classList.remove('row-highlight'), 4000);
        });
      }
    }

    function filtered(): ExperimentRecord[] {
      return records.filter((r) => {
        if (filters.regime !== 'all' && r.summary.regime !== filters.regime) return false;
        if (filters.burner !== 'all' && r.summary.burnerId !== filters.burner) return false;
        if (filters.gas !== 'all' && r.summary.gasId !== filters.gas) return false;
        if (filters.q && !(`${r.name} ${r.note ?? ''}`.toLowerCase().includes(filters.q))) return false;
        return true;
      });
    }

    function renderList() {
      const list = filtered();
      countLabel.textContent = `共 ${list.length} 组 / 库内 ${records.length} 组`;
      tableHost.innerHTML = '';
      if (!list.length) {
        tableHost.appendChild(h('div', { class: 'empty-state', text: '没有符合筛选条件的记录。可在仿真页调整参数后“存入试验记录”，或重建种子数据。' }));
        return;
      }
      const table = h('table', { class: 'data-table records-table' },
        h('thead', {}, h('tr', {},
          h('th', { class: 'col-check' }, h('input', {
            attrs: { type: 'checkbox', title: '全选当前筛选' },
            on: { change: (e) => {
              const checked = (e.target as HTMLInputElement).checked;
              for (const r of list) {
                if (checked) { if (selected.size < MAX_COMPARE || selected.has(r.id)) selected.add(r.id); }
                else selected.delete(r.id);
              }
              renderList(); renderReport();
            } },
          })),
          h('th', { text: '照片' }),
          h('th', { text: '试验名称' }),
          h('th', { text: '炉头 / 气源' }),
          h('th', { text: '工况' }),
          h('th', { text: 'α / 风' }),
          h('th', { text: '功率' }),
          h('th', { text: '焰高' }),
          h('th', { text: '热效率' }),
          h('th', { text: '对比' }),
          h('th', { text: '时间' }),
          h('th', { text: '操作' }),
        )),
        h('tbody', {}, ...list.map((r) => {
          const s = r.summary;
          const url = photoUrlFor(r);
          const tr = h('tr', { dataset: { id: r.id }, class: selected.has(r.id) ? 'row-selected' : '' });
          const check = h('input', {
            attrs: { type: 'checkbox', checked: selected.has(r.id) },
            on: { change: (e) => {
              if ((e.target as HTMLInputElement).checked) {
                if (selected.size >= MAX_COMPARE && !selected.has(r.id)) {
                  toast(`最多对比 ${MAX_COMPARE} 组`, 'warn');
                  (e.target as HTMLInputElement).checked = false;
                  return;
                }
                selected.add(r.id);
              } else selected.delete(r.id);
              tr.classList.toggle('row-selected', selected.has(r.id));
              renderReport();
            } },
          }) as HTMLInputElement;
          tr.appendChild(h('td', { class: 'col-check' }, check));
          tr.appendChild(h('td', {}, url ? h('img', { class: 'row-thumb', attrs: { src: url, alt: r.name }, on: { click: () => navigate('compare', { record: r.id }) } }) : h('span', { class: 'muted-text', text: '—' })));
          tr.appendChild(h('td', { class: 'td-name' },
            h('div', { class: 'rec-name', text: r.name, title: r.note }),
            r.source === 'seed' ? h('span', { class: 'tag tag-seed', text: '种子数据' }) : h('span', { class: 'tag tag-user', text: '用户记录' }),
          ));
          tr.appendChild(h('td', {}, h('div', { text: s.burnerName }), h('div', { class: 'cell-sub', text: `${s.gasName} · ${s.gasId === 'ng' ? '12T' : '20Y'}` })));
          tr.appendChild(h('td', {}, regimeBadge(s.regime, 'sm')));
          tr.appendChild(h('td', {}, h('div', { class: 'mono', text: `α=${s.alpha.toFixed(2)}` }), h('div', { class: 'cell-sub mono', text: `${s.windSpeed.toFixed(1)} m/s` })));
          tr.appendChild(h('td', { class: 'mono', text: `${s.totalPowerKW.toFixed(2)} kW` }));
          tr.appendChild(h('td', { class: 'mono', text: `${s.outerHeight.toFixed(0)} mm` }));
          tr.appendChild(h('td', { class: 'mono', style: { color: s.efficiency >= 0.55 ? '#5ec8ff' : '#ffb63d' }, text: `${(s.efficiency * 100).toFixed(1)}%` }));
          tr.appendChild(h('td', {}, r.comparison ? h('span', { class: 'mono', style: { color: r.comparison.score >= 0.7 ? '#5ec8ff' : '#ffb63d' }, text: `${(r.comparison.score * 100).toFixed(0)}%` }) : h('span', { class: 'muted-text', text: '未对比' })));
          tr.appendChild(h('td', { class: 'cell-sub mono', text: new Date(r.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) }));
          const ops = h('td', { class: 'row-ops' },
            button('载入', () => loadIntoWorkspace(r), { variant: 'ghost', size: 'sm' }),
            button('对比', () => navigate('compare', { record: r.id }), { variant: 'ghost', size: 'sm' }),
            button('删除', () => removeRecord(r), { variant: 'danger', size: 'sm', icon: 'trash' }),
          );
          tr.appendChild(ops);
          return tr;
        })),
      );
      tableHost.appendChild(table);
    }

    function selectedRecords(): ExperimentRecord[] {
      return records.filter((r) => selected.has(r.id));
    }

    function renderReport() {
      const sel = selectedRecords();
      reportHost.innerHTML = '';
      if (!sel.length) {
        reportHost.appendChild(h('div', { class: 'empty-state', text: '勾选左侧记录前的复选框，这里会生成参数与结果对比报告。' }));
        return;
      }
      const reportArea = h('div', { class: 'report-print-area' });
      reportHost.appendChild(reportArea);

      reportArea.appendChild(h('div', { class: 'report-head' },
        h('h2', { text: `多方案对比报告（${sel.length} 组）` }),
        h('div', { class: 'report-meta mono', text: `生成时间 ${new Date().toLocaleString('zh-CN', { hour12: false })} · 模型指纹逐组可复算` }),
      ));

      // 对比表
      const metricRows: Array<{ label: string; get: (r: ExperimentRecord) => string; color?: (r: ExperimentRecord) => string }> = [
        { label: '工况', get: (r) => REGIME_META[r.summary.regime].short, color: (r) => REGIME_META[r.summary.regime].color },
        { label: '炉头', get: (r) => r.summary.burnerName },
        { label: '气源', get: (r) => `${r.summary.gasName}` },
        { label: '一次空气 α', get: (r) => r.summary.alpha.toFixed(2) },
        { label: '风速 m/s', get: (r) => r.summary.windSpeed.toFixed(1) },
        { label: '总功率 kW', get: (r) => r.summary.totalPowerKW.toFixed(2) },
        { label: '外焰高 mm', get: (r) => r.summary.outerHeight.toFixed(0) },
        { label: '内焰锥 mm', get: (r) => r.summary.innerHeight.toFixed(0) },
        { label: '热效率 %', get: (r) => (r.summary.efficiency * 100).toFixed(1), color: (r) => r.summary.efficiency >= 0.55 ? '#5ec8ff' : '#ffb63d' },
        { label: 'CO mg/MJ', get: (r) => String(r.summary.coMgPerMJ), color: (r) => r.summary.coMgPerMJ > 500 ? '#ff6b6b' : '#7ef0d4' },
        { label: '照片 IoU', get: (r) => r.comparison ? `${(r.comparison.score * 100).toFixed(1)}%` : '—' },
        { label: '参数指纹', get: (r) => r.summary.fingerprint },
      ];
      const scroll = h('div', { class: 'table-scroll report-table-scroll' });
      const table = h('table', { class: 'data-table report-table' },
        h('thead', {}, h('tr', {}, h('th', { text: '指标' }), ...sel.map((r) => h('th', {}, h('div', { class: 'report-col-name', text: r.name, title: r.name }), regimeBadge(r.summary.regime, 'sm'))))),
        h('tbody', {}, ...metricRows.map((m) =>
          h('tr', {}, h('th', { class: 'report-row-label', text: m.label }), ...sel.map((r) =>
            h('td', { class: 'mono', style: m.color ? { color: m.color(r) } : undefined, text: m.get(r) }))))),
      );
      scroll.appendChild(table);
      reportArea.appendChild(scroll);

      // 图表
      const charts = h('div', { class: 'charts-grid' });
      const shortLabel = (r: ExperimentRecord) => `${r.summary.burnerId.replace('b-', 'B')}/${r.summary.gasId.toUpperCase()}`;
      charts.appendChild(chartCard('热效率对比 (%)', sel.map((r) => ({ label: shortLabel(r), value: +(r.summary.efficiency * 100).toFixed(1), color: REGIME_META[r.summary.regime].color })), '%'));
      charts.appendChild(chartCard('总热功率 (kW)', sel.map((r) => ({ label: shortLabel(r), value: +r.summary.totalPowerKW.toFixed(2), color: '#ffb63d' })), 'kW'));
      charts.appendChild(chartCard('外焰高度 (mm)', sel.map((r) => ({ label: shortLabel(r), value: +r.summary.outerHeight.toFixed(0), color: '#5ec8ff' })), 'mm'));
      charts.appendChild(chartCard('CO 估算 (mg/MJ)', sel.map((r) => ({ label: shortLabel(r), value: r.summary.coMgPerMJ, color: r.summary.coMgPerMJ > 500 ? '#ff6b6b' : '#7ef0d4' }))));
      reportArea.appendChild(charts);

      reportArea.appendChild(h('div', { class: 'report-foot muted-text', text: '说明：所有数值由 src/core/physics.ts 确定性模型由参数快照实时推导；报告可通过“导出 JSON 报告”保存完整快照，或“导出 CSV”供试验室台账使用。' }));
    }

    async function loadIntoWorkspace(r: ExperimentRecord) {
      const snap = r.snapshot;
      store.update((s) => {
        const bi = s.burners.findIndex((b) => b.id === snap.burner.id);
        if (bi >= 0) s.burners[bi] = JSON.parse(JSON.stringify(snap.burner));
        else s.burners.push(JSON.parse(JSON.stringify(snap.burner)));
        const gi = s.gases.findIndex((g) => g.id === snap.gas.id);
        if (gi >= 0) s.gases[gi] = JSON.parse(JSON.stringify(snap.gas));
        else s.gases.push(JSON.parse(JSON.stringify(snap.gas)));
        s.params = JSON.parse(JSON.stringify(snap.params));
      });
      const recomputed = engine.result;
      const match = recomputed.fingerprint === r.summary.fingerprint;
      toast(match ? `已载入「${r.name}」，复算指纹一致（${recomputed.fingerprint}）` : '已载入参数（指纹与记录不同，请检查模型版本）', match ? 'success' : 'warn', 3600);
      setTimeout(() => navigate('sim'), 350);
    }

    async function removeRecord(r: ExperimentRecord) {
      if (!window.confirm(`确定删除记录「${r.name}」及其照片？`)) return;
      await db.deleteExperiment(r.id);
      if (r.photoId) {
        try { await db.deletePhoto(r.photoId); } catch { /* noop */ }
      }
      selected.delete(r.id);
      photoUrl.delete(r.photoId ?? '');
      toast('记录已删除', 'info');
      await load();
    }

    function exportCSV() {
      const sel = selectedRecords();
      const rows = records.length ? records : sel;
      if (!rows.length) { toast('没有可导出的记录', 'warn'); return; }
      const head = ['id', 'name', 'createdAt', 'source', 'burner', 'gas', 'alpha', 'windSpeed', 'regime', 'flags', 'powerKW', 'outerHeightMM', 'innerHeightMM', 'efficiency', 'coMgPerMJ', 'comparisonIoU', 'fingerprint'];
      const esc = (v: unknown) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      };
      const lines = [head.join(',')];
      for (const r of rows) {
        const s = r.summary;
        lines.push([
          r.id, r.name, new Date(r.createdAt).toISOString(), r.source, s.burnerName, s.gasName,
          s.alpha.toFixed(2), s.windSpeed.toFixed(1), s.regime, s.flags.join('|'),
          s.totalPowerKW.toFixed(3), s.outerHeight.toFixed(1), s.innerHeight.toFixed(1),
          (s.efficiency * 100).toFixed(2), s.coMgPerMJ,
          r.comparison ? (r.comparison.score * 100).toFixed(1) : '', s.fingerprint,
        ].map(esc).join(','));
      }
      downloadText(`gas-flame-records-${Date.now()}.csv`, '﻿' + lines.join('\n'), 'text/csv');
      toast(`已导出 ${rows.length} 条记录 CSV`, 'success');
    }

    function exportJSON() {
      const sel = selectedRecords();
      const payload = {
        app: 'gas-flame-lab',
        exportedAt: new Date().toISOString(),
        selectedCount: sel.length,
        records: sel.length ? sel : records,
      };
      downloadText(`gas-flame-report-${Date.now()}.json`, JSON.stringify(payload, null, 2));
      toast('JSON 报告已导出（含完整参数快照）', 'success');
    }

    async function resetSeed() {
      if (!window.confirm('将清空全部试验记录与照片（含你上传/保存的记录），并重新生成 19 组种子数据。确定？')) return;
      const btn = document.querySelector<HTMLButtonElement>('.page-head-actions button.btn-danger');
      if (btn) { btn.disabled = true; btn.textContent = '重建中…'; }
      progressLine = h('div', { class: 'seed-progress', text: '正在清空 IndexedDB…' });
      root.appendChild(progressLine);
      try {
        await db.clearAll();
        selected.clear();
        photoUrl.clear();
        const seeded = await seedDatabase((done, total, name) => {
          if (progressLine) progressLine.textContent = `正在生成种子试验照片 ${done}/${total}：${name}`;
        });
        toast(`种子数据已重建：${seeded.experiments} 组记录 + ${seeded.photos} 张照片`, 'success', 3600);
        await load();
      } catch (e) {
        toast('重建失败：' + (e as Error).message, 'error', 4000);
      } finally {
        progressLine?.remove();
        if (btn) { btn.disabled = false; btn.innerHTML = ''; btn.appendChild(h('span', { class: 'btn-icon', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/></svg>' })); btn.appendChild(document.createTextNode('重建种子数据')); }
      }
    }

    load();

    return () => {
      photoUrl.forEach((u) => URL.revokeObjectURL(u));
    };
  },
};
