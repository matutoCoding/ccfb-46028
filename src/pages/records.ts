// 页面 6：试验记录 —— IndexedDB 记录列表、筛选、详情（照片+热图）、多选对比与报告导出
import { h, icon } from '../ui/dom';
import { btn, card, regimeBadge, toast, openModal, iconBtn } from '../ui/components';
import { store } from '../state/store';
import { idbDeleteRecord } from '../core/db';
import { seedDemoRecords } from '../core/seed-demo';
import { downloadJson } from '../core/record-service';
import { downloadReport } from '../core/report';
import { drawHeatmap, drawBarChart } from '../render/heatmap';
import { loadImageFromBlob } from '../render/photo';
import { REGIME_META, type ExperimentRecord, type Regime } from '../core/types';

interface Filters {
  q: string;
  burner: string;
  gas: string;
  regime: string;
}

export function mountRecordsPage(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  const filters: Filters = { q: '', burner: 'all', gas: 'all', regime: 'all' };
  const compareIds = new Set<string>();
  let compareVisible = false;

  page.appendChild(
    h('div', { class: 'page-head' },
      h('div', {},
        h('h2', { class: 'page-title' }, icon('records', 24), '试验记录与对比报告'),
        h('p', { class: 'page-desc' }, '每组试验保存完整参数快照、工况结果、热流场、缩略图与实测照片（IndexedDB 持久化）。勾选 2~4 组生成对比报告。'),
      ),
      h('div', { class: 'page-actions' },
        btn('导出 JSON', () => {
          const rows = filteredRecords();
          if (!rows.length) return toast('没有可导出的记录', 'error');
          downloadJson(rows, `火焰试验记录_${Date.now()}.json`);
          toast(`已导出 ${rows.length} 条记录`, 'success');
        }, { icon: 'download' }),
        btn('重置演示数据', () => confirmReset(), { variant: 'danger', icon: 'refresh' }),
      ),
    ),
  );

  // 工具栏
  const searchInput = h('input', { class: 'input', type: 'text', placeholder: '搜索名称 / 备注 / 型号…' }) as HTMLInputElement;
  const burnerSel = h('select', { class: 'select' }) as HTMLSelectElement;
  const gasSel = h('select', { class: 'select' }) as HTMLSelectElement;
  const regimeSel = h('select', { class: 'select' }) as HTMLSelectElement;
  searchInput.addEventListener('input', () => { filters.q = searchInput.value.trim().toLowerCase(); renderList(); });
  burnerSel.addEventListener('change', () => { filters.burner = burnerSel.value; renderList(); });
  gasSel.addEventListener('change', () => { filters.gas = gasSel.value; renderList(); });
  regimeSel.addEventListener('change', () => { filters.regime = regimeSel.value; renderList(); });

  const toolbar = h('div', { class: 'records-toolbar' },
    h('div', { style: { position: 'relative', flex: '1', minWidth: '200px' } },
      h('span', { style: { position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#7482a6', display: 'flex' } }, icon('records', 15)),
      (() => { searchInput.style.paddingLeft = '32px'; return searchInput; })(),
    ),
    burnerSel, gasSel, regimeSel,
    h('span', { class: 'tag tag-accent', id: 'rec-count' }, '0 组'),
  );
  page.appendChild(toolbar);

  // 对比托盘
  const trayHost = h('div');
  page.appendChild(trayHost);

  // 对比报告区
  const compareSection = h('div', { class: 'mb-16 hidden' });
  page.appendChild(compareSection);

  const listHost = h('div', { class: 'records-grid' });
  page.appendChild(listHost);

  const loadingEl = h('div', { class: 'empty-state' }, h('div', { class: 'spinner', style: { margin: '0 auto 14px' } }), h('p', {}, '正在从 IndexedDB 读取试验记录…'));
  page.appendChild(loadingEl);

  function filteredRecords(): ExperimentRecord[] {
    return store.records.filter((r) => {
      if (filters.burner !== 'all' && r.params.burner.id !== filters.burner) return false;
      if (filters.gas !== 'all' && r.params.gas.id !== filters.gas) return false;
      if (filters.regime !== 'all' && r.result.regime !== filters.regime) return false;
      if (filters.q) {
        const hay = `${r.name} ${r.note ?? ''} ${r.params.burner.model} ${r.params.burner.name} ${r.params.gas.name} ${r.tags?.join(' ') ?? ''}`.toLowerCase();
        if (!hay.includes(filters.q)) return false;
      }
      return true;
    });
  }

  function fillFilterSelects(): void {
    const burnerIds = Array.from(new Map(store.records.map((r) => [r.params.burner.id, r.params.burner.model])).entries());
    const gasIds = Array.from(new Map(store.records.map((r) => [r.params.gas.id, r.params.gas.name])).entries());
    if (burnerSel.options.length !== burnerIds.length + 1) {
      burnerSel.innerHTML = '';
      burnerSel.appendChild(h('option', { value: 'all' }, '全部炉头'));
      for (const [id, label] of burnerIds) burnerSel.appendChild(h('option', { value: id }, label));
      burnerSel.value = filters.burner;
    }
    if (gasSel.options.length !== gasIds.length + 1) {
      gasSel.innerHTML = '';
      gasSel.appendChild(h('option', { value: 'all' }, '全部气源'));
      for (const [id, label] of gasIds) gasSel.appendChild(h('option', { value: id }, label));
      gasSel.value = filters.gas;
    }
    if (regimeSel.options.length === 0) {
      regimeSel.innerHTML = '';
      regimeSel.appendChild(h('option', { value: 'all' }, '全部工况'));
      for (const [k, m] of Object.entries(REGIME_META) as [Regime, typeof REGIME_META[Regime]][]) {
        regimeSel.appendChild(h('option', { value: k }, m.label));
      }
      regimeSel.value = filters.regime;
    }
  }

  function renderTray(): void {
    trayHost.innerHTML = '';
    if (compareIds.size === 0) return;
    const selected = store.records.filter((r) => compareIds.has(r.id));
    const tray = h('div', { class: 'compare-tray' },
      h('span', { class: 'tag tag-accent' }, `已选 ${compareIds.size}/4`),
      h('span', { class: 'small text-muted grow' }, selected.map((r) => r.name).join('；')),
      btn('生成对比报告', () => showCompare(selected), { variant: 'primary', icon: 'compare', size: 'sm', disabled: selected.length < 2 }),
      btn('清除选择', () => { compareIds.clear(); renderList(); renderTray(); compareSection.classList.add('hidden'); compareVisible = false; }, { size: 'sm' }),
    );
    trayHost.appendChild(tray);
  }

  function toggleCompare(id: string): void {
    if (compareIds.has(id)) compareIds.delete(id);
    else {
      if (compareIds.size >= 4) { toast('最多同时对比 4 组', 'info'); return; }
      compareIds.add(id);
    }
    renderList();
    renderTray();
  }

  function renderList(): void {
    fillFilterSelects();
    loadingEl.style.display = store.recordsLoading ? 'grid' : 'none';
    const rows = filteredRecords();
    const countEl = document.getElementById('rec-count');
    if (countEl) countEl.textContent = `${rows.length} / ${store.records.length} 组`;
    listHost.innerHTML = '';
    if (!store.recordsLoading && rows.length === 0) {
      listHost.appendChild(h('div', { class: 'empty-state', style: { gridColumn: '1/-1' } },
        icon('records', 46),
        h('p', { style: { marginTop: '10px' } }, store.records.length === 0 ? '暂无试验记录（演示数据生成中或已被清空）' : '没有符合筛选条件的记录'),
      ));
      return;
    }
    for (const r of rows) listHost.appendChild(renderCard(r));
  }

  function renderCard(r: ExperimentRecord): HTMLElement {
    const m = REGIME_META[r.result.regime];
    const checked = compareIds.has(r.id);
    const date = new Date(r.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const thumb = r.thumbDataUrl
      ? h('img', { src: r.thumbDataUrl, alt: r.name, loading: 'lazy' })
      : h('div', { style: { display: 'grid', placeItems: 'center', height: '100%', color: '#7482a6' } }, icon('flame', 36));
    const checkBtn = iconBtn('check', (e) => { e.stopPropagation(); toggleCompare(r.id); }, { active: checked, title: checked ? '取消对比选择' : '加入对比' });
    checkBtn.classList.add('rec-check');
    const cardEl = h('article', { class: `rec-card ${checked ? 'is-compared' : ''}` },
      h('div', { class: 'rec-thumb' },
        thumb,
        h('div', { class: 'rec-regime-float' }, regimeBadge(r.result.regime, 'sm')),
        checkBtn,
      ),
      h('div', { class: 'rec-info' },
        h('div', { class: 'rec-name', title: r.name }, r.name),
        h('div', { class: 'rec-meta' },
          h('span', { class: 'tag tag-accent' }, r.params.burner.model),
          h('span', { class: 'tag' }, r.params.gas.name),
          r.builtinSeed ? h('span', { class: 'tag tag-good' }, '标定种子') : h('span', { class: 'tag' }, '自定义'),
        ),
        h('div', { class: 'rec-metrics' },
          h('div', { class: 'rec-metric' }, h('div', { class: 'rm-v' }, `${(r.result.efficiency.eta * 100).toFixed(0)}%`), h('div', { class: 'rm-l' }, '热效率')),
          h('div', { class: 'rec-metric' }, h('div', { class: 'rm-v' }, r.result.flame.outerHeightMm.toFixed(0)), h('div', { class: 'rm-l' }, '焰高mm')),
          h('div', { class: 'rec-metric' }, h('div', { class: 'rm-v' }, r.result.totalPowerKw.toFixed(1)), h('div', { class: 'rm-l' }, '功率kW')),
        ),
        h('div', { class: 'rec-date' }, date),
      ),
      h('div', { class: 'rec-actions' },
        btn('详情', () => openDetail(r), { size: 'sm', icon: 'eye' }),
        btn(checked ? '已选对比' : '对比', () => toggleCompare(r.id), { size: 'sm', variant: checked ? 'primary' : 'ghost', icon: 'compare' }),
        btn('载入参数', () => {
          store.loadRecordIntoDraft(r);
          toast('参数已载入仿真草稿', 'success');
          store.navigate('simulate');
        }, { size: 'sm', icon: 'copy' }),
        iconBtn('trash', () => confirmDelete(r), { danger: true, title: '删除记录' }),
      ),
    );
    cardEl.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      openDetail(r);
    });
    return cardEl;
  }

  function openDetail(r: ExperimentRecord): void {
    const m = REGIME_META[r.result.regime];
    const photoWrap = h('div');
    if (r.photoBlob) {
      const url = URL.createObjectURL(r.photoBlob);
      const img = h('img', { class: 'detail-photo', src: url, alt: '实测照片' }) as HTMLImageElement;
      photoWrap.appendChild(img);
      photoWrap.appendChild(h('div', { class: 'field-hint mt-8' }, `实测照片（${r.photoKind === 'upload' ? '用户上传' : '系统合成标定照片'}）· ${r.photoName ?? ''}`));
      setTimeout(() => { /* url 在关闭时释放 */ }, 0);
      const modal = openModal('试验详情', h('div', { class: 'detail-grid' },
        h('div', {}, photoWrap, h('div', { class: 'mt-12' }, heatCardHost(r))),
        h('div', {}, detailKv(r)),
      ), [
        { label: '载入此参数到仿真', variant: 'primary', onClick: (hd) => { store.loadRecordIntoDraft(r); hd.close(); store.navigate('simulate'); } },
        { label: '关闭' },
      ]);
      const origClose = modal.close;
      modal.close = () => { URL.revokeObjectURL(url); origClose(); };
      // 热图需要在模态布局后绘制
      requestAnimationFrame(() => {
        const c = photoWrap.parentElement?.querySelector('canvas.detail-heat') as HTMLCanvasElement | null;
        if (c) drawHeatmap(c, r.result.heat, { params: r.params, result: r.result });
      });
    } else {
      const modal = openModal('试验详情', h('div', { class: 'detail-grid' },
        h('div', {}, heatCardHost(r)),
        h('div', {}, detailKv(r)),
      ), [
        { label: '载入此参数到仿真', variant: 'primary', onClick: (hd) => { store.loadRecordIntoDraft(r); hd.close(); store.navigate('simulate'); } },
        { label: '关闭' },
      ]);
      void modal;
      requestAnimationFrame(() => {
        const c = document.querySelector('.modal canvas.detail-heat') as HTMLCanvasElement | null;
        if (c) drawHeatmap(c, r.result.heat, { params: r.params, result: r.result });
      });
    }
    void m;
  }

  function heatCardHost(r: ExperimentRecord): HTMLElement {
    const c = h('canvas', { class: 'heat-canvas detail-heat' }) as HTMLCanvasElement;
    c.style.aspectRatio = '1';
    return card('锅底热流图（记录快照）', c);
  }

  function detailKv(r: ExperimentRecord): HTMLElement {
    const p = r.params;
    const e = r.result.efficiency;
    const kv = (k: string, v: string) => h('div', { style: { display: 'contents' } }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
    const box = h('div', { class: 'kv-list' },
      kv('工况', REGIME_META[r.result.regime].label),
      kv('炉头', `${p.burner.name} ${p.burner.model}`),
      kv('气源', `${p.gas.name}（${p.gas.calorificValue} MJ/m³ / ${p.gas.pressureKpa} kPa）`),
      kv('外环布置', `R${p.burner.outer.radiusMm} · ${p.burner.outer.holeCount}孔 · Φ${p.burner.outer.holeDiameterMm} · ${p.burner.outer.rows}排 · 倾角${p.burner.outer.tiltDeg}°`),
      kv('内环布置', `R${p.burner.inner.radiusMm} · ${p.burner.inner.holeCount}孔 · Φ${p.burner.inner.holeDiameterMm} · ${p.burner.inner.rows}排 · 倾角${p.burner.inner.tiltDeg}°`),
      kv('一次空气 α', p.primaryAir.toFixed(2)),
      kv('横风', `${p.windSpeed.toFixed(1)} m/s @ ${p.windDirDeg}°`),
      kv('锅具', `R${p.potRadiusMm}mm · 高${p.potHeightMm}mm`),
      kv('热功率 / 流量', `${r.result.totalPowerKw} kW · ${r.result.totalGasFlowM3h} m³/h`),
      kv('外/内焰高', `${r.result.flame.outerHeightMm} / ${r.result.flame.innerHeightMm} mm`),
      kv('黄焰系数 / 焰温', `${r.result.flame.yellowMix} · ${r.result.flame.flameTempC} ℃`),
      kv('热效率', `${(e.eta * 100).toFixed(1)}%（工况因子 ${e.regimeFactor}）`),
      kv('峰值热流 / CV', `${r.result.heat.maxKwM2} kW/m² · ${r.result.heat.uniformityCv}`),
      kv('参数哈希', r.result.hash),
      kv('保存时间', new Date(r.createdAt).toLocaleString('zh-CN')),
    );
    return h('div', {},
      h('div', { class: `verdict-box mb-12 ${r.result.regime === 'blue' ? '' : 'is-anomaly'}` }, r.result.verdict),
      box,
      r.note ? h('div', { class: 'field-hint mt-12' }, `备注：${r.note}`) : null,
    );
  }

  function confirmDelete(r: ExperimentRecord): void {
    openModal('删除试验记录', h('p', { class: 'small text-muted' }, `确定删除「${r.name}」及其照片？此操作不可撤销。`), [
      { label: '取消' },
      {
        label: '删除', variant: 'danger',
        onClick: (m) => {
          void idbDeleteRecord(r.id).then(() => {
            store.removeRecord(r.id);
            compareIds.delete(r.id);
            renderList();
            renderTray();
            toast('记录已删除', 'success');
          });
          m.close();
        },
      },
    ]);
  }

  function confirmReset(): void {
    const m = openModal('重置演示数据',
      h('div', {},
        h('p', { class: 'mb-12' }, '将清空 IndexedDB 中的全部试验记录，并重新生成 15 组标定种子（3 炉头 × 2 气源，覆盖蓝焰/黄焰/离焰/回火）。'),
        h('p', { class: 'small text-muted' }, '你自己保存的记录也会被删除，建议先导出 JSON。'),
      ),
      [
        { label: '取消' },
        {
          label: '清空并重新生成', variant: 'danger',
          onClick: (hd) => {
            hd.close();
            toast('正在重新生成标定数据…', 'info', 4000);
            seedDemoRecords(true, (d, t) => { if (d === t) toast('标定数据生成完成', 'success'); })
              .then((recs) => { store.replaceRecords(recs); compareIds.clear(); renderList(); renderTray(); })
              .catch((e) => { console.error(e); toast('重置失败', 'error'); });
          },
        },
      ],
    );
    void m;
  }

  function showCompare(selected: ExperimentRecord[]): void {
    compareVisible = true;
    compareSection.classList.remove('hidden');
    downloadReport(selected);
    compareSection.innerHTML = '';
    const tableWrap = h('div', { class: 'compare-table-wrap mb-16' });
    const cols: { label: string; get: (r: ExperimentRecord) => string; mono?: boolean }[] = [
      { label: '试验', get: (r) => r.name },
      { label: '炉头', get: (r) => r.params.burner.model },
      { label: '气源', get: (r) => r.params.gas.name },
      { label: 'α', get: (r) => r.params.primaryAir.toFixed(2), mono: true },
      { label: '风m/s', get: (r) => r.params.windSpeed.toFixed(1), mono: true },
      { label: '工况', get: (r) => REGIME_META[r.result.regime].label },
      { label: '功率kW', get: (r) => r.result.totalPowerKw.toFixed(2), mono: true },
      { label: '外焰mm', get: (r) => r.result.flame.outerHeightMm.toFixed(1), mono: true },
      { label: '内焰mm', get: (r) => r.result.flame.innerHeightMm.toFixed(1), mono: true },
      { label: '黄混', get: (r) => r.result.flame.yellowMix.toFixed(2), mono: true },
      { label: '焰温℃', get: (r) => String(r.result.flame.flameTempC), mono: true },
      { label: '热效率', get: (r) => (r.result.efficiency.eta * 100).toFixed(1) + '%', mono: true },
      { label: '峰热流', get: (r) => r.result.heat.maxKwM2.toFixed(0), mono: true },
      { label: 'CV', get: (r) => r.result.heat.uniformityCv.toFixed(2), mono: true },
      { label: '哈希', get: (r) => r.result.hash, mono: true },
    ];
    const table = h('table', { class: 'compare-table' },
      h('thead', {}, h('tr', {}, ...cols.map((c) => h('th', {}, c.label)))),
      h('tbody', {}, ...selected.map((r, i) => h('tr', {},
        ...cols.map((c) => h('td', { class: c.mono ? 'mono' : '', style: c.label === '工况' ? { color: REGIME_META[r.result.regime].color, fontWeight: '700' } : undefined }, c.get(r))),
      ))),
    );
    tableWrap.appendChild(table);

    const chartHosts: { canvas: HTMLCanvasElement; items: { label: string; value: number; color: string; display?: string }[]; unit: string }[] = [
      { canvas: h('canvas', { class: 'chart-canvas', style: { height: '230px' } }) as HTMLCanvasElement, unit: '%', items: selected.map((r, i) => ({ label: `#${i + 1}`, value: r.result.efficiency.eta * 100, color: REGIME_META[r.result.regime].color, display: (r.result.efficiency.eta * 100).toFixed(1) })) },
      { canvas: h('canvas', { class: 'chart-canvas', style: { height: '230px' } }) as HTMLCanvasElement, unit: 'mm', items: selected.map((r, i) => ({ label: `#${i + 1}`, value: r.result.flame.outerHeightMm, color: '#38bdf8', display: r.result.flame.outerHeightMm.toFixed(0) })) },
      { canvas: h('canvas', { class: 'chart-canvas', style: { height: '230px' } }) as HTMLCanvasElement, unit: 'kW', items: selected.map((r, i) => ({ label: `#${i + 1}`, value: r.result.totalPowerKw, color: '#fb923c', display: r.result.totalPowerKw.toFixed(1) })) },
    ];
    const charts = h('div', { class: 'compare-charts' },
      card('热效率对比 (%)', chartHosts[0].canvas),
      card('外焰高度对比 (mm)', chartHosts[1].canvas),
      card('热功率对比 (kW)', chartHosts[2].canvas),
    );
    const legend = h('div', { class: 'flex gap-12 flex-wrap mt-12' },
      ...selected.map((r, i) => h('span', { class: 'tag' }, h('span', { style: { width: '9px', height: '9px', borderRadius: '99px', background: REGIME_META[r.result.regime].color, display: 'inline-block' } }), `#${i + 1} ${r.name}`)),
    );

    compareSection.appendChild(card('对比报告（HTML 已下载，可离线打开/打印）', tableWrap, charts, legend));
    requestAnimationFrame(() => {
      for (const ch of chartHosts) drawBarChart(ch.canvas, ch.items, { unit: ch.unit });
    });
    compareSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const unsub = store.subscribe(() => {
    renderList();
    renderTray();
  });

  renderList();
  renderTray();

  return () => {
    unsub();
  };
}
