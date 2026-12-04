// ============================================================
// 页面 3：火孔布置
//  选择炉头与内环/外环，直接编辑孔数（与孔距联动）、孔径、
//  孔距、倾角、孔型（圆孔/槽孔+槽长）；俯视图实时重绘，
//  修改即时写入 IndexedDB 目录，仿真页使用同一布置参数。
//  连续拖动滑块时不重建控件，仅联动更新对侧滑块与派生指标。
// ============================================================
import type { Burner, RingSpec } from '../../core/types';
import { store } from '../../state';
import { SEED_BURNERS } from '../../data/catalog';
import { el, slider, button, card, toast } from '../dom';
import type { SliderHandle } from '../dom';
import { paintTopView } from '../../render/scene2d';
import { holeAreaMm2 } from '../../core/physics';

interface RingHandles {
  count: SliderHandle;
  pitch: SliderHandle;
  dia: SliderHandle;
  tilt: SliderHandle;
  slot: SliderHandle | null;
  stats: HTMLElement;
}

export function mountPortsPage(root: HTMLElement): () => void {
  root.innerHTML = '';

  const burnerSelectHost = el('div');
  const ringTabsHost = el('div.row', { style: { marginBottom: '14px', gap: '8px' } });
  const canvas = el('canvas', { style: { width: '100%', height: '100%', display: 'block' } }) as HTMLCanvasElement;
  const canvasBox = el('div.canvas-box', { style: { aspectRatio: '1 / 1', maxHeight: '640px', margin: '0 auto' } }, canvas);
  const controlsHost = el('div');

  const viewCard = card(el('h3.card-title', '排布俯视图', el('span.sub', '黄色箭头为倾角方向（8 个示意）')), canvasBox);
  const ctrlCard = card(el('h3.card-title', '火孔参数'), ringTabsHost, controlsHost,
    el('div.card-actions',
      button('应用并去火焰仿真', () => { location.hash = '#/sim'; }, 'primary', ''),
      button('恢复该炉头内置默认布置', () => resetDefault(), 'danger', ''),
    ));

  const layout = el('div.layout-detail',
    el('div', { style: { minWidth: 0 } }, viewCard),
    el('div', { style: { minWidth: 0 } }, ctrlCard),
  );

  const head = el('div.page-head',
    el('h2', '火孔布置'),
    el('p', '一个炉头可试十几种火孔布置：调整孔数即改变孔距（p=2πR/N），也可直接拖孔距反算孔数；' +
      '孔径、倾角与槽孔尺寸改变出口速度、火焰高度与稳定性边界。所有参数实时驱动仿真引擎。'),
    burnerSelectHost,
  );
  root.append(head, layout);

  let selectedRingId: string = store.getBurner().rings[0]?.id ?? '';
  const ros: ResizeObserver[] = [];
  let handles: RingHandles | null = null;

  const currentBurner = (): Burner => store.getBurner();
  const currentRing = (): RingSpec | undefined =>
    currentBurner().rings.find((r) => r.id === selectedRingId) ?? currentBurner().rings[0];

  function renderBurnerSelect(): void {
    burnerSelectHost.innerHTML = '';
    const sel = el('select.ctrl-select', {
      style: { maxWidth: '420px' },
      onChange: (e: Event) => {
        store.setBurnerId((e.target as HTMLSelectElement).value);
        selectedRingId = currentBurner().rings[0]?.id ?? '';
        renderAll();
      },
    }, ...store.burners.map((b) => el('option', { value: b.id, selected: b.id === store.session.burnerId },
      `${b.name}（Φ${b.outerDiameter}，${b.rings.length} 环）`))) as HTMLSelectElement;
    burnerSelectHost.append(el('label.field-row', { style: { maxWidth: '460px', marginBottom: 0 } },
      el('span.field-label', '当前编辑炉头'), sel));
  }

  function renderRingTabs(): void {
    ringTabsHost.innerHTML = '';
    for (const r of currentBurner().rings) {
      const active = r.id === currentRing()?.id;
      ringTabsHost.append(button(
        `${r.name} · R${r.radius} · ${r.holeCount}孔${r.enabled ? '' : '（停用）'}`,
        () => { selectedRingId = r.id; renderAll(); },
        active ? 'primary' : 'ghost', '',
      ));
    }
  }

  function draw(): void {
    const b = currentBurner();
    const parent = canvas.parentElement;
    const W = canvas.clientWidth || parent?.clientWidth || 500;
    const H = canvas.clientHeight || W;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintTopView(ctx, W, H, b, { selectedRingId: currentRing()?.id });
  }

  function statCardEl(label: string, value: string, sub?: string): HTMLElement {
    return el('div.stat-card', null,
      el('div.stat-label', label),
      el('div.stat-value', { style: { fontSize: '17px' } }, value),
      sub ? el('div.stat-sub', sub) : null);
  }

  /** 用当前 ring 刷新派生数值与联动滑块（不重建控件） */
  function syncDerived(): void {
    const r = currentRing();
    if (!r || !handles) return;
    const pitch = (2 * Math.PI * r.radius) / r.holeCount;
    handles.pitch.setValue(Math.round(pitch * 10) / 10);
    handles.count.setValue(r.holeCount);
    handles.dia.setValue(r.holeDiameter);
    handles.tilt.setValue(r.tiltAngle);
    if (handles.slot && r.holeShape === 'slot') handles.slot.setValue(r.slotLength ?? r.holeDiameter * 2.4);

    const areaEach = holeAreaMm2(r.holeDiameter, r.holeShape, r.slotLength);
    const areaTotal = areaEach * r.holeCount;
    const ratio = pitch / r.holeDiameter;
    handles.stats.innerHTML = '';
    handles.stats.append(el('div.stat-grid', { style: { marginTop: '14px' } },
      statCardEl('实际孔距', `${pitch.toFixed(2)} mm`),
      statCardEl('孔距/孔径 p/d', ratio.toFixed(2), ratio < 2.2 ? '密排易合并焰幕' : ratio > 4 ? '稀排单舌分明' : '常规'),
      statCardEl('单孔通流面积', `${areaEach.toFixed(2)} mm²`),
      statCardEl('该环总通流面积', `${areaTotal.toFixed(1)} mm²`),
    ));
  }

  function renderControls(): void {
    controlsHost.innerHTML = '';
    const r = currentRing();
    if (!r) return;
    const pitch0 = (2 * Math.PI * r.radius) / r.holeCount;

    const count = slider({
      label: '火孔数量 N（与孔距联动）', min: 12, max: 140, step: 1, value: r.holeCount,
      accent: '#38bdf8', format: (v) => `${v.toFixed(0)} 个`,
      onChange: (v) => { void patchRing({ holeCount: Math.round(v) }); },
    });
    const pitch = slider({
      label: '孔距 p（相邻孔中心弧距）', min: 1.5, max: 16, step: 0.1, value: Math.round(pitch0 * 10) / 10,
      accent: '#22d3ee', format: (v) => `${v.toFixed(1)} mm`,
      onChange: (v) => {
        const n = Math.max(1, Math.round((2 * Math.PI * r.radius) / v));
        void patchRing({ holeCount: n });
      },
    });
    const dia = slider({
      label: r.holeShape === 'slot' ? '槽孔宽度' : '火孔直径 d',
      min: 0.8, max: 4, step: 0.1, value: r.holeDiameter,
      accent: '#34d399', format: (v) => `Φ${v.toFixed(1)} mm`,
      onChange: (v) => { void patchRing({ holeDiameter: v }); },
    });
    const tilt = slider({
      label: '火孔轴线倾角（+ 向外倾 / − 向内倾）',
      min: -25, max: 25, step: 1, value: r.tiltAngle,
      accent: '#fbbf24', format: (v) => `${v > 0 ? '外倾' : v < 0 ? '内倾' : '竖直'} ${Math.abs(v).toFixed(0)}°`,
      onChange: (v) => { void patchRing({ tiltAngle: v }); },
    });

    const shapeTabs = el('div.overlay-mode-tabs', { style: { maxWidth: '320px' } },
      el('button', {
        type: 'button', class: r.holeShape === 'round' ? 'active' : '',
        onClick: () => { void patchRing({ holeShape: 'round' }); renderAll(); },
      }, '圆孔'),
      el('button', {
        type: 'button', class: r.holeShape === 'slot' ? 'active' : '',
        onClick: () => { void patchRing({ holeShape: 'slot', slotLength: r.slotLength ?? r.holeDiameter * 2.4 }); renderAll(); },
      }, '长条槽孔'),
    );
    const shapeRow = el('div.field-row', null, el('span.field-label', '孔型'), shapeTabs);

    let slot: SliderHandle | null = null;
    if (r.holeShape === 'slot') {
      slot = slider({
        label: '槽孔长度', min: 1.5, max: 8, step: 0.1, value: r.slotLength ?? r.holeDiameter * 2.4,
        accent: '#a78bfa', format: (v) => `${v.toFixed(1)} mm`,
        onChange: (v) => { void patchRing({ slotLength: v }); },
      });
    }

    const enableRow = el('label.check-row', null,
      el('input', {
        type: 'checkbox', checked: r.enabled,
        onChange: (e: Event) => { void patchRing({ enabled: (e.target as HTMLInputElement).checked }); renderRingTabs(); },
      }),
      '启用该环（停用后仿真只计算其余环）');

    const stats = el('div');
    controlsHost.append(count, pitch, dia, tilt, shapeRow, slot ?? el('div'), enableRow, stats);
    handles = { count, pitch, dia, tilt, slot, stats };
    syncDerived();
  }

  /** 更新环参数：写 store + IDB，刷新俯视图与派生值（不重建滑块） */
  async function patchRing(patch: Partial<RingSpec>): Promise<void> {
    const b = currentBurner();
    const r = b.rings.find((x) => x.id === selectedRingId);
    if (!r) return;
    Object.assign(r, patch);
    await store.updateRing(b.id, r.id, patch);
    draw();
    syncDerived();
  }

  function resetDefault(): void {
    const b = currentBurner();
    const seed = SEED_BURNERS.find((x) => x.id === b.id);
    if (!seed) { toast('自定义炉头没有内置默认布置', 'err'); return; }
    b.rings = structuredClone(seed).rings;
    void store.upsertBurner(b).then(() => {
      selectedRingId = b.rings[0].id;
      renderAll();
      toast('已恢复内置默认火孔布置并保存', 'ok');
    });
  }

  function renderAll(): void {
    renderBurnerSelect();
    renderRingTabs();
    renderControls();
    draw();
  }

  renderAll();

  const ro = new ResizeObserver(() => draw());
  ro.observe(canvas);
  ros.push(ro);
  requestAnimationFrame(() => draw());

  return () => {
    ros.forEach((r) => r.disconnect());
  };
}
