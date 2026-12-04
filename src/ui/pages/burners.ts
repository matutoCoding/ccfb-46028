// ============================================================
// 页面 1：炉头管理
//  按内外环与尺寸建立炉头：目录卡片（俯视缩略图）、选中设为
//  当前炉头、完整编辑器（名称/型号/外径/额定负荷/分气源喷嘴/
//  每环半径/孔数/孔径/孔型/槽长/倾角/启用），保存入 IndexedDB。
// ============================================================
import type { Burner, GasKind, RingSpec } from '../../core/types';
import { store } from '../../state';
import { el, button, card, numberInput, select, toast, icon } from '../dom';
import { paintTopView } from '../../render/scene2d';

function drawCanvasTop(canvas: HTMLCanvasElement, burner: Burner, selectedRing?: string, compact = false): void {
  const parent = canvas.parentElement;
  const W = canvas.clientWidth || parent?.clientWidth || 320;
  const H = canvas.clientHeight || parent?.clientHeight || 180;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintTopView(ctx, W, H, burner, { selectedRingId: selectedRing, compact });
}

function blankBurner(): Burner {
  return {
    id: `burner-custom-${Date.now().toString(36)}`,
    name: '自定义双环炉头',
    model: 'CUSTOM-01',
    outerDiameter: 120,
    ratedPower: 4.5,
    nozzleMm: { natural: 1.8, lpg: 1.25 },
    note: '用户新建炉头',
    rings: [
      { id: `ring-${Date.now()}-out`, name: '外环', radius: 50, holeCount: 56, holeDiameter: 1.8, holeShape: 'round', tiltAngle: 8, enabled: true },
      { id: `ring-${Date.now()}-in`, name: '内环', radius: 22, holeCount: 26, holeDiameter: 1.5, holeShape: 'round', tiltAngle: -4, enabled: true },
    ],
  };
}

export function mountBurnersPage(root: HTMLElement): () => void {
  root.innerHTML = '';

  const gridHost = el('div.catalog-grid');
  const editorHost = el('div');

  const newBtn = button(`${icon('burner', 16)} 新建炉头`, () => {
    draft = blankBurner();
    selectedRingId = draft.rings[0].id;
    renderEditor();
    editorHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 'primary');

  const head = el('div.page-head',
    el('h2', '炉头管理'),
    el('p', '炉头按内环、外环与外形尺寸建模；每个环可独立设置分布圆半径、火孔数量/孔径/孔型与倾角，' +
      '喷嘴孔径按天然气/液化气分别配置。所有修改保存到 IndexedDB，火孔布置页与仿真页共用。'),
    el('div.row', { style: { marginTop: '12px' } }, newBtn,
      el('span.tiny.muted', '共 '), el('b', { id: 'burner-count' }, String(store.burners.length)), el('span.tiny.muted', ' 种炉头')),
  );
  root.append(head, gridHost, editorHost);

  let draft: Burner | null = null;
  let selectedRingId: string | null = null;
  const ros: ResizeObserver[] = [];

  function renderCards(): void {
    gridHost.innerHTML = '';
    for (const b of store.burners) {
      const thumb = el('canvas');
      const thumbBox = el('div.catalog-thumb', thumb);
      const ringSummary = b.rings.map((r) =>
        `${r.name} R${r.radius}·${r.holeCount}孔·Φ${r.holeDiameter}${r.holeShape === 'slot' ? `×${r.slotLength ?? 0}` : ''}·倾${r.tiltAngle}°`).join('；');
      const isCurrent = store.session.burnerId === b.id;
      const cardEl = el('article.catalog-card.card', {
        class: `catalog-card card${isCurrent ? ' selected' : ''}`,
        onClick: () => {
          store.setBurnerId(b.id);
          draft = structuredClone(b);
          selectedRingId = draft.rings[0]?.id ?? null;
          renderCards();
          renderEditor();
          toast(`已选择当前仿真炉头：${b.name}`, 'ok');
        },
      },
        thumbBox,
        el('div.row', { style: { justifyContent: 'space-between' } },
          el('h3', b.name),
          isCurrent ? conditionDot() : null),
        el('div.tiny.mono', { style: { color: 'var(--accent)' } }, b.model),
        specLine('外径', `Φ${b.outerDiameter} mm`),
        specLine('额定热负荷', `${b.ratedPower.toFixed(1)} kW`),
        specLine('喷嘴 NG / LPG', `Φ${b.nozzleMm.natural} / Φ${b.nozzleMm.lpg} mm`),
        specLine('火孔环', `${b.rings.length} 环`),
        el('div.tiny.muted', { style: { lineHeight: 1.5 } }, ringSummary),
        el('div.card-actions',
          button(isCurrent ? '✓ 当前炉头' : '设为当前', () => {
            store.setBurnerId(b.id);
            renderCards();
            toast(`当前炉头：${b.name}`, 'ok');
          }, isCurrent ? 'primary' : 'ghost', ''),
          button('编辑', () => {
            draft = structuredClone(b);
            selectedRingId = draft.rings[0]?.id ?? null;
            renderEditor();
            editorHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 'ghost', ''),
        ),
      );
      gridHost.appendChild(cardEl);
      requestAnimationFrame(() => drawCanvasTop(thumb, b));
    }
    const cnt = root.querySelector('#burner-count');
    if (cnt) cnt.textContent = String(store.burners.length);
  }

  function conditionDot(): HTMLElement {
    return el('span.badge.badge-blue', { style: { fontSize: '11px' } }, el('span.badge-dot'), '当前');
  }

  function specLine(k: string, v: string): HTMLElement {
    return el('div.spec-line', el('span', k), el('b', v));
  }

  function renderEditor(): void {
    editorHost.innerHTML = '';
    if (!draft) return;
    const b = draft;

    const bigCanvas = el('canvas', { style: { width: '100%', height: '360px', display: 'block' } }) as HTMLCanvasElement;
    const bigBox = el('div.canvas-box', { style: { marginBottom: '14px' } }, bigCanvas);

    const nameInput = textField('炉头名称', b.name, (v) => { b.name = v; refreshThumb(); });
    const modelInput = textField('型号', b.model, (v) => { b.model = v; });
    const odInput = numberInput('炉头外径', b.outerDiameter, (v) => { b.outerDiameter = v; refreshThumb(); }, { min: 60, max: 220, step: 1, unit: 'mm' });
    const powerInput = numberInput('额定热负荷', b.ratedPower, (v) => { b.ratedPower = v; }, { min: 1, max: 12, step: 0.1, unit: 'kW' });
    const nzNg = numberInput('天然气喷嘴孔径', b.nozzleMm.natural, (v) => { b.nozzleMm.natural = v; }, { min: 0.4, max: 3, step: 0.01, unit: 'mm' });
    const nzLpg = numberInput('液化气喷嘴孔径', b.nozzleMm.lpg, (v) => { b.nozzleMm.lpg = v; }, { min: 0.3, max: 2.5, step: 0.01, unit: 'mm' });
    const noteInput = textField('备注', b.note, (v) => { b.note = v; });

    const ringHost = el('div');
    function renderRings(): void {
      ringHost.innerHTML = '';
      b.rings.forEach((r, idx) => {
        const active = selectedRingId === r.id;
        const ringCard = el('div', {
          style: {
            border: `1px solid ${active ? 'rgba(56,189,248,.55)' : 'var(--line)'}`,
            borderRadius: '10px', padding: '12px', marginBottom: '10px', background: 'var(--bg-2)', cursor: 'pointer',
          },
          onClick: () => { selectedRingId = r.id; renderRings(); refreshThumb(); },
        },
          el('div.row', { style: { marginBottom: '8px' } },
            el('b', { style: { color: active ? 'var(--accent)' : 'var(--fg)' } }, `环 ${idx + 1}：${r.name}`),
            el('span.spacer'),
            el('label.check-row', { onClick: (e: Event) => e.stopPropagation() },
              el('input', { type: 'checkbox', checked: r.enabled, onChange: (e: Event) => { r.enabled = (e.target as HTMLInputElement).checked; refreshThumb(); } }),
              '启用'),
            button('删除环', () => {
              b.rings.splice(idx, 1);
              selectedRingId = b.rings[0]?.id ?? null;
              renderRings(); refreshThumb();
            }, 'danger btn-sm', ''),
          ),
          el('div.grid.grid-3', { style: { gap: '10px' } },
            numberInput('分布圆半径', r.radius, (v) => { r.radius = v; refreshThumb(); }, { min: 8, max: 110, step: 1, unit: 'mm' }),
            numberInput('火孔数量', r.holeCount, (v) => { r.holeCount = Math.round(v); refreshThumb(); }, { min: 1, max: 200, step: 1, unit: '个' }),
            numberInput('孔径/槽宽', r.holeDiameter, (v) => { r.holeDiameter = v; refreshThumb(); }, { min: 0.6, max: 6, step: 0.1, unit: 'mm' }),
            select('孔型', [{ value: 'round', label: '圆孔' }, { value: 'slot', label: '长条槽孔' }], r.holeShape, (v) => {
              r.holeShape = v as RingSpec['holeShape'];
              if (v === 'slot' && !r.slotLength) r.slotLength = r.holeDiameter * 2.4;
              renderRings(); refreshThumb();
            }),
            r.holeShape === 'slot'
              ? numberInput('槽孔长度', r.slotLength ?? r.holeDiameter * 2.4, (v) => { r.slotLength = v; refreshThumb(); }, { min: 1, max: 12, step: 0.1, unit: 'mm' })
              : el('div'),
            numberInput('倾角（+外倾 / -内倾）', r.tiltAngle, (v) => { r.tiltAngle = v; refreshThumb(); }, { min: -30, max: 30, step: 1, unit: '°' }),
          ),
        );
        ringHost.appendChild(ringCard);
      });
      ringHost.append(button(`+ 添加火孔环（最多 4 环）`, () => {
        if (b.rings.length >= 4) { toast('最多支持 4 个环', 'err'); return; }
        const id = `ring-custom-${Date.now()}`;
        b.rings.push({ id, name: `第${b.rings.length + 1}环`, radius: 30 + b.rings.length * 12, holeCount: 36, holeDiameter: 1.6, holeShape: 'round', tiltAngle: 0, enabled: true });
        selectedRingId = id;
        renderRings(); refreshThumb();
      }, 'ghost btn-block', icon('ports', 15)));
    }
    renderRings();

    const saveBtn = button(`${icon('check', 16)} 保存炉头到 IndexedDB`, async () => {
      if (!b.name.trim()) { toast('炉头名称不能为空', 'err'); return; }
      await store.upsertBurner(structuredClone(b));
      draft = structuredClone(b);
      renderCards();
      toast(`炉头「${b.name}」已保存`, 'ok');
    }, 'primary');
    const selectBtn = button('保存并设为当前炉头', async () => {
      await store.upsertBurner(structuredClone(b));
      store.setBurnerId(b.id);
      renderCards();
      toast(`已保存并选择「${b.name}」`, 'ok');
    }, 'ghost');

    const editor = card(
      el('h3.card-title', '炉头编辑器', el('span.sub', '修改后俯视预览实时更新；保存后仿真/火孔页生效')),
      bigBox,
      el('div.grid.grid-2',
        nameInput, modelInput, odInput, powerInput, nzNg, nzLpg, noteInput,
        el('div', { style: { display: 'flex', gap: '8px', alignItems: 'flex-end' } }, saveBtn, selectBtn),
      ),
      el('h4', { style: { margin: '18px 0 10px', fontSize: '14px' } }, '火孔环（内外环）'),
      ringHost,
    );
    editorHost.append(editor);

    function refreshThumb(): void {
      requestAnimationFrame(() => drawCanvasTop(bigCanvas, b, selectedRingId ?? undefined, false));
    }
    refreshThumb();
    const ro = new ResizeObserver(() => refreshThumb());
    ro.observe(bigCanvas);
    ros.push(ro);
  }

  renderCards();

  return () => {
    ros.forEach((r) => r.disconnect());
  };
}

function textField(label: string, value: string, onCommit: (v: string) => void): HTMLElement {
  const input = el('input.ctrl-input', {
    type: 'text', value,
    onChange: (e: Event) => onCommit((e.target as HTMLInputElement).value),
  }) as HTMLInputElement;
  return el('label.field-row', null, el('span.field-label', label), input);
}

// 保留 GasKind 类型引用（未来按气源过滤喷嘴时使用）
export type { GasKind };
