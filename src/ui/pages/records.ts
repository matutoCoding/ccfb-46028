// ============================================================
// 页面 6：试验记录
//  IndexedDB 记录列表（每组参数 + 结果 + 照片关联）、记录详情、
//  实测照片上传/合成照片叠加对比、删除、把历史参数载入仿真，
//  以及多选记录生成对比报告（表/图/结论/导出）。
// ============================================================
import type { Burner, ExperimentRecord, GasSource, PhotoAsset } from '../../core/types';
import { store } from '../../state';
import { savePhoto, deletePhoto, photoUrl } from '../../db/idb';
import { el, button, card, conditionBadge, toast, icon } from '../dom';
import { mountOverlayCompare, type OverlayHandle } from '../overlay-compare';
import { mountReport } from '../report';
import { drawHeatmap } from '../charts';

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fileDimensions(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { resolve({ width: 0, height: 0 }); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

export function mountRecordsPage(root: HTMLElement): () => void {
  root.innerHTML = '';

  const initialSelected = store.records[0]?.id ?? '';
  let selectedId = initialSelected;
  const compareIds = new Set<string>(
    ['rec-seed-01', 'rec-seed-03', 'rec-seed-05', 'rec-seed-06'].filter((id) => store.records.some((r) => r.id === id)),
  );

  const listHost = el('div.record-list');
  const compareBarHost = el('div');
  const detailHost = el('div');
  const reportHost = el('div');

  let overlayHandle: OverlayHandle | null = null;
  let currentPhotoUrl: string | null = null;
  let reportCleanup: (() => void) | null = null;
  let deleteArmed = false;
  let deleteTimer: number | null = null;

  const listCard = card(
    el('h3.card-title', '试验记录', el('span.sub', `${store.records.length} 组 · IndexedDB`)),
    compareBarHost,
    listHost,
  );

  const detailCardWrap = el('div', { style: { minWidth: 0 } }, detailHost);

  const layout = el('div.layout-detail',
    el('div', { style: { minWidth: 0 } }, listCard),
    detailCardWrap,
  );

  const reportSection = el('section.card', { style: { marginTop: '16px' } },
    el('h3.card-title', icon('compare', 18), ' 对比报告'),
    reportHost,
  );

  root.append(
    el('div.page-head',
      el('h2', '试验记录'),
      el('p', '每组试验完整保存炉头/气源/布置参数、仿真结果、工况判据与配套照片（种子数据含 10 组记录与合成实测照片）。' +
        '勾选记录可生成对比报告；详情中可上传真实相机照片做叠加对齐比对。'),
    ),
    layout,
    reportSection,
  );

  // ---------------- 列表 ----------------
  function renderCompareBar(): void {
    compareBarHost.innerHTML = '';
    compareBarHost.append(el('div.row', { style: { marginBottom: '10px' } },
      el('span.tiny.muted', null, `已勾选对比 ${compareIds.size} 组（至少 2 组）`),
      el('span.spacer'),
      button('全选种子工况', () => {
        store.records.filter((r) => r.id.startsWith('rec-seed')).forEach((r) => compareIds.add(r.id));
        renderList(); renderReport();
      }, 'ghost btn-sm', ''),
      button('清空勾选', () => { compareIds.clear(); renderList(); renderReport(); }, 'ghost btn-sm', ''),
    ));
  }

  function renderList(): void {
    renderCompareBar();
    listHost.innerHTML = '';
    for (const rec of store.records) {
      const active = rec.id === selectedId;
      const checked = compareIds.has(rec.id);
      const row = el('div.record-item', {
        class: `record-item${active ? ' selected' : ''}`,
        onClick: () => { selectedId = rec.id; renderList(); void renderDetail(); },
      },
        el('div.row', { style: { alignItems: 'flex-start' } },
          el('input', {
            type: 'checkbox', checked, title: '加入对比',
            style: { marginTop: '3px', accentColor: 'var(--accent)', width: '15px', height: '15px', flex: '0 0 auto' },
            onClick: (e: Event) => e.stopPropagation(),
            onChange: (e: Event) => {
              if ((e.target as HTMLInputElement).checked) compareIds.add(rec.id);
              else compareIds.delete(rec.id);
              renderCompareBar(); renderReport();
            },
          }),
          el('h4', { style: { flex: 1 } }, rec.title),
          conditionBadge(rec.result.verdict.primary, 'sm'),
        ),
        el('div.record-meta', { style: { marginTop: '6px', paddingLeft: '24px' } },
          el('span.mono', fmtTime(rec.createdAt)),
          el('span', null, rec.result.burner.name),
          el('span', null, rec.result.gas.name),
          el('span.tag', null, rec.photoKind === 'synthetic' ? '合成照片' : rec.photoKind === 'uploaded' ? '上传照片' : '无照片'),
          ...rec.tags.slice(0, 3).map((t) => el('span.tag', null, t)),
        ),
      );
      listHost.appendChild(row);
    }
  }

  // ---------------- 详情 ----------------
  async function renderDetail(): Promise<void> {
    overlayHandle?.destroy();
    overlayHandle = null;
    if (currentPhotoUrl) { URL.revokeObjectURL(currentPhotoUrl); currentPhotoUrl = null; }
    detailHost.innerHTML = '';
    deleteArmed = false;

    const rec = store.records.find((r) => r.id === selectedId);
    if (!rec) {
      detailHost.append(card('记录详情', el('p.muted', '请选择左侧一条记录。')));
      return;
    }
    const r = rec.result;

    // 照片 URL
    let url: string | null = null;
    if (rec.photoId) {
      try { url = await photoUrl(rec.photoId); } catch { url = null; }
      currentPhotoUrl = url;
    }

    const uploadInput = el('input', {
      type: 'file', accept: 'image/*', style: { display: 'none' },
      onChange: async (e: Event) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        await handleUpload(rec, file);
      },
    }) as HTMLInputElement;

    const uploadBtn = button(`${icon('upload', 15)} 上传实测照片`, () => uploadInput.click(), 'primary', '');
    const loadBtn = button(`${icon('reset', 15)} 载入参数到仿真`, () => loadToSim(rec), 'ghost', '');
    const delBtn = button(`${icon('trash', 15)} 删除记录`, () => armDelete(rec, delBtn), 'danger', '');

    const headCard = card(
      el('div.row', { style: { justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' } },
        el('div', { style: { minWidth: 0 } },
          el('h3', { style: { margin: '0 0 8px', fontSize: '16px', lineHeight: 1.4 } }, rec.title),
          el('div.row', { style: { gap: '8px' } },
            conditionBadge(r.verdict.primary, 'lg'),
            el('span.tag', { title: `指纹 ${r.fingerprint}` }, `指纹 ${r.fingerprint}`),
            el('span.tag', null, rec.photoKind === 'synthetic' ? '合成实测照片' : rec.photoKind === 'uploaded' ? '用户上传照片' : '无照片'),
          ),
        ),
        el('div.row', { style: { gap: '8px' } }, uploadBtn, loadBtn, delBtn),
      ),
      uploadInput,
      el('div.record-meta', { style: { marginTop: '10px', fontSize: '12px' } },
        el('span.mono', fmtTime(rec.createdAt)),
        el('span', null, `炉头：${r.burner.name}（${r.burner.model} · Φ${r.burner.outerDiameter}）`),
        el('span', null, `气源：${r.gas.name}（${r.gas.calorificValue} MJ/m³ · ${r.gas.pressure} Pa）`),
      ),
      rec.note ? el('p.tiny.muted', { style: { marginTop: '8px', marginBottom: 0, lineHeight: 1.6 } }, `备注：${rec.note}`) : null,
      el('div.row', { style: { marginTop: '8px', gap: '6px' } }, ...rec.tags.map((t) => el('span.tag', null, `#${t}`))),
    );
    detailHost.appendChild(headCard);

    // 叠加对比
    const overlayHost = el('div', { style: { marginTop: '16px' } });
    const overlayCard = card(el('h3.card-title', icon('camera', 17), ' 实测照片叠加对比',
      el('span.sub', '对齐滑块调整后与仿真焰形叠加；混合模式选 Difference 可找差异')), overlayHost);
    detailHost.appendChild(overlayCard);
    overlayHandle = mountOverlayCompare(overlayHost, rec, url);

    // 结果摘要 + 小热图
    const miniHeat = el('canvas', { style: { width: '100%', display: 'block' } }) as HTMLCanvasElement;
    const miniBox = el('div.canvas-box', { style: { aspectRatio: '16/10' } }, miniHeat);
    const summaryCard = card(el('h3.card-title', '该记录结果摘要'),
      el('div.stat-grid', { style: { marginBottom: '12px' } },
        stat('热负荷', `${r.heatPower.toFixed(2)} kW`),
        stat('热效率', `${(r.heat.efficiency * 100).toFixed(1)}%`, r.heat.efficiencyGrade),
        stat('外/内焰高', `${r.visual.outerHeight.toFixed(0)} / ${r.visual.innerHeight.toFixed(0)} mm`),
        stat('VR', `${r.verdict.vrMin.toFixed(1)}~${r.verdict.vrMax.toFixed(1)}`),
        stat('风速/风偏', `${r.input.windSpeed.toFixed(1)} m/s / ${r.visual.tipDriftMm.toFixed(0)} mm`),
        stat('热均匀 CV', `${(r.heat.uniformityCv * 100).toFixed(0)}%`),
      ),
      miniBox,
      el('div.reason-list', { style: { marginTop: '12px' } },
        ...r.verdict.reasons.map((rs) => el('div.reason-item', {
          class: `reason-item ${!rs.triggered ? 'trig-ok' : rs.key === 'wind' ? 'trig-info' : rs.severity >= 0.55 ? 'trig-danger' : 'trig-warn'}`,
        },
          el('div.reason-head', null, el('span', rs.triggered ? '⚠' : '✓'), el('span', reasonTitle(rs.key)),
            el('span.reason-metric', `${rs.metric} ${rs.value.toFixed(2)} / ${rs.threshold.toFixed(2)}`)),
          el('div.reason-text', rs.text),
          el('div.sev-bar', el('i', { style: { width: `${Math.round(rs.severity * 100)}%` } })),
        )),
      ),
    );
    detailHost.appendChild(summaryCard);
    requestAnimationFrame(() => drawHeatmap(miniHeat, r.heat, {
      windVec: r.visual.windVec, windSpeed: r.input.windSpeed,
      showRingMarkers: true, ringRadii: r.rings.map((x) => x.radius),
    }));
  }

  function stat(label: string, value: string, sub?: string): HTMLElement {
    return el('div.stat-card', null, el('div.stat-label', label),
      el('div.stat-value', { style: { fontSize: '17px', color: 'var(--accent)' } }, value),
      sub ? el('div.stat-sub', sub) : null);
  }

  function reasonTitle(key: string): string {
    return ({
      'primary-air': '一次空气与黄焰判据',
      'velocity-ratio-lift': '速度比与离焰判据',
      'velocity-ratio-flashback': '速度比与回火判据',
      wind: '环境风影响',
      load: '热负荷裕量',
    } as Record<string, string>)[key] ?? key;
  }

  async function handleUpload(rec: ExperimentRecord, file: File): Promise<void> {
    try {
      const dims = await fileDimensions(file);
      const assetId = `photo-user-${Date.now().toString(36)}`;
      const asset: PhotoAsset = {
        id: assetId, recordId: rec.id, blob: file, kind: 'uploaded',
        width: dims.width, height: dims.height, createdAt: Date.now(),
      };
      await savePhoto(asset);
      rec.photoId = assetId;
      rec.photoKind = 'uploaded';
      await store.saveRecord(rec);
      toast('实测照片已存入 IndexedDB 并关联该记录', 'ok');
      await renderDetail();
    } catch (err) {
      console.error(err);
      toast('照片保存失败：' + (err as Error).message, 'err');
    }
  }

  function armDelete(rec: ExperimentRecord, btnEl: HTMLButtonElement): void {
    if (!deleteArmed) {
      deleteArmed = true;
      btnEl.textContent = '再点一次确认删除';
      btnEl.classList.add('btn-warn');
      if (deleteTimer) window.clearTimeout(deleteTimer);
      deleteTimer = window.setTimeout(() => {
        deleteArmed = false;
        btnEl.textContent = '删除记录';
        btnEl.classList.remove('btn-warn');
      }, 3000);
      return;
    }
    if (deleteTimer) window.clearTimeout(deleteTimer);
    void (async () => {
      if (rec.photoId) { try { await deletePhoto(rec.photoId); } catch { /* ignore */ } }
      await store.deleteRecord(rec.id);
      if (selectedId === rec.id) selectedId = store.records[0]?.id ?? '';
      compareIds.delete(rec.id);
      toast('记录已删除', 'ok');
      renderList();
      void renderDetail();
      renderReport();
    })();
  }

  /** 把记录里的参数快照还原为目录炉头/气源并跳转到仿真页 */
  async function loadToSim(rec: ExperimentRecord): Promise<void> {
    const r = rec.result;
    const burner: Burner = {
      ...r.burner,
      note: `来自试验记录「${rec.title}」的参数快照`,
      builtin: false,
    };
    const gas: GasSource = {
      ...r.gas,
      note: `来自试验记录「${rec.title}」的气源快照`,
      builtin: false,
    };
    await store.upsertBurner(burner);
    await store.upsertGas(gas);
    store.session.burnerId = burner.id;
    store.session.gasId = gas.id;
    const { burnerId: _b, gasId: _g, ...input } = r.input;
    store.patchInput(input);
    toast('已载入记录参数到仿真页（布置变体已存为自定义炉头）', 'ok');
    location.hash = '#/sim';
  }

  // ---------------- 报告 ----------------
  function renderReport(): void {
    reportCleanup?.();
    reportCleanup = mountReport(reportHost, store.records.filter((r) => compareIds.has(r.id)));
  }

  renderList();
  void renderDetail();
  renderReport();

  return () => {
    if (deleteTimer) window.clearTimeout(deleteTimer);
    overlayHandle?.destroy();
    reportCleanup?.();
    if (currentPhotoUrl) URL.revokeObjectURL(currentPhotoUrl);
  };
}
