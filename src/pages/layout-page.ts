/** 火孔布置页: 按炉头建立内外环火孔, 改孔径/孔距/倾角, 俯视图实时布孔 */
import type { Burner, PortLayout, PortRing } from '../sim/types';
import { autoPortCount, defaultRingRadius, singlePortArea } from '../sim/physics';
import { put, remove } from '../db/indexeddb';
import { getBurners, getLayouts, refreshAll } from '../ui/store';
import { h, mount, numberField, selectField, textField, toast } from '../ui/dom';
import { uid } from '../sim/rng';

const view = (): HTMLElement => document.querySelector<HTMLElement>('#view')!;

export function renderLayoutPage(): void {
  const burners = getBurners();
  let selectedId = getLayouts()[0]?.id ?? '';
  let draft: PortLayout = getLayouts()[0]
    ? structuredClone(getLayouts()[0])
    : blankLayout(burners[0]);

  const head = h('div', { class: 'page-head' },
    h('h2', {}, '火孔布置'),
    h('p', {}, '修改孔径、孔距与倾角后自动重算孔数与总面积; 俯视图按真实比例绘制布孔位置'),
  );

  const listCard = h('div', { class: 'card' });
  const editorCard = h('div', { class: 'card' });
  const sketchCard = h('div', { class: 'card' }, h('h3', {}, '布孔俯视图'));
  const canvas = document.createElement('canvas');
  canvas.width = 440;
  canvas.height = 440;
  canvas.style.width = '100%';
  canvas.style.borderRadius = '8px';
  canvas.style.background = '#07090c';
  mount(sketchCard, h('h3', {}, '布孔俯视图'), canvas);

  const currentBurner = (): Burner => {
    const b = getBurners().find((x) => x.id === draft.burnerId);
    if (b) return b;
    return getBurners()[0] ?? draft.burnerId as unknown as Burner;
  };

  const drawSketch = (): void => {
    const burner = getBurners().find((x) => x.id === draft.burnerId);
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 440, 440);
    if (!burner) {
      ctx.fillStyle = '#6b7785';
      ctx.font = '14px Segoe UI';
      ctx.fillText('请先在炉头管理页创建炉头', 90, 220);
      return;
    }
    const cx = 220, cy = 220;
    const k = 185 / Math.max(burner.outerDiameter / 2, 1);
    const circle = (rMM: number, color: string, dash = false): void => {
      ctx.beginPath();
      ctx.setLineDash(dash ? [5, 5] : []);
      ctx.arc(cx, cy, rMM * k, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    circle(burner.outerDiameter / 2, 'rgba(79,156,255,.45)', true);
    circle(burner.innerDiameter / 2, 'rgba(255,194,77,.45)', true);

    for (const ring of draft.rings) {
      const count = autoPortCount(ring);
      const color = ring.zone === 'inner' ? '#ffc24d' : '#4f9cff';
      circle(ring.radius, color);
      for (let i = 0; i < count; i++) {
        const theta = (i / count) * Math.PI * 2;
        const px = cx + ring.radius * k * Math.cos(theta);
        const py = cy + ring.radius * k * Math.sin(theta);
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.6, (ring.diameter / 2) * k), 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      // 倾角示意箭头(取 0° 位置)
      const ax = cx + ring.radius * k;
      const ay = cy;
      const tilt = (ring.tilt * Math.PI) / 180;
      ctx.strokeStyle = 'rgba(230,237,243,.8)';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + Math.sin(tilt) * 22, ay - Math.cos(tilt) * 22);
      ctx.stroke();
    }
    ctx.fillStyle = '#9aa7b4';
    ctx.font = '12px Segoe UI';
    const totalPorts = draft.rings.reduce((s, r) => s + autoPortCount(r), 0);
    const totalArea = draft.rings.reduce((s, r) => s + autoPortCount(r) * singlePortArea(r.diameter), 0);
    ctx.fillText(`总孔数 ${totalPorts} · 总火孔面积 ${totalArea.toFixed(1)} mm²`, 12, 24);
    ctx.fillStyle = '#4f9cff';
    ctx.fillText('● 外环火孔', 12, 420);
    ctx.fillStyle = '#ffc24d';
    ctx.fillText('● 内环火孔', 100, 420);
  };

  const renderRingCard = (ring: PortRing): HTMLElement => {
    const burner = currentBurner();
    const autoR = defaultRingRadius(burner, ring.zone);
    const count = autoPortCount(ring);
    return h('div', { class: 'card', style: `border-left: 3px solid ${ring.zone === 'inner' ? '#ffc24d' : '#4f9cff'}` },
      h('h3', {},
        ring.zone === 'inner' ? '内环火孔' : '外环火孔',
        h('span', { class: 'sub' }, `自动半径 ${autoR.toFixed(1)}mm · ${count} 孔`),
      ),
      h('div', { class: 'field-row' },
        numberField('火孔直径', ring.diameter, 0.8, 3.5, 0.05, 'mm', (v) => { ring.diameter = v; drawSketch(); renderEditor(); }),
        numberField('孔间距(节距)', ring.pitch, 3, 16, 0.1, 'mm', (v) => { ring.pitch = v; drawSketch(); renderEditor(); }),
      ),
      h('div', { class: 'field-row' },
        numberField('倾角', ring.tilt, 0, 35, 0.5, '°', (v) => { ring.tilt = v; drawSketch(); renderEditor(); }),
        numberField('分布半径', ring.radius, 5, 100, 0.5, 'mm', (v) => { ring.radius = v; drawSketch(); renderEditor(); }),
      ),
      numberField('孔数覆盖(空=自动)', ring.countOverride ?? 0, 0, 200, 1, ' 孔', (v) => {
        ring.countOverride = v > 0 ? v : null;
        drawSketch();
        renderEditor();
      }),
      h('div', { class: 'kv' },
        h('dt', {}, '实际孔数'), h('dd', {}, String(count)),
        h('dt', {}, '单孔面积'), h('dd', {}, `${singlePortArea(ring.diameter).toFixed(2)} mm²`),
        h('dt', {}, '环带总面积'), h('dd', {}, `${(count * singlePortArea(ring.diameter)).toFixed(1)} mm²`),
      ),
    );
  };

  const renderEditor = (): void => {
    const isNew = !getLayouts().some((x) => x.id === draft.id);
    const burnerOptions = getBurners().map((b) => ({ value: b.id, text: b.name }));
    const totalPorts = draft.rings.reduce((s, r) => s + autoPortCount(r), 0);
    const totalArea = draft.rings.reduce((s, r) => s + autoPortCount(r) * singlePortArea(r.diameter), 0);
    mount(editorCard,
      h('h3', {}, isNew ? '新建火孔布置' : `编辑: ${draft.name}`),
      textField('布置名称', draft.name, (v) => { draft.name = v; }),
      selectField('所属炉头', draft.burnerId, burnerOptions, (v) => {
        draft.burnerId = v;
        const b = getBurners().find((x) => x.id === v)!;
        draft.rings.forEach((r) => { r.radius = defaultRingRadius(b, r.zone); });
        drawSketch();
        renderEditor();
      }),
      h('div', { class: 'kv', style: 'margin-bottom:12px' },
        h('dt', {}, '总孔数 / 总面积'), h('dd', {}, `${totalPorts} 孔 / ${totalArea.toFixed(1)} mm²`),
      ),
      ...draft.rings.map(renderRingCard),
      h('div', { class: 'btn-row' },
        h('button', {
          onClick: async () => {
            if (!draft.name.trim()) { toast('请填写布置名称', 'err'); return; }
            if (draft.rings.some((r) => r.radius <= 0)) { toast('火孔分布半径无效', 'err'); return; }
            draft.updatedAt = Date.now();
            if (isNew) { draft.id = uid('layout'); draft.createdAt = Date.now(); }
            await put('layouts', draft);
            await refreshAll();
            selectedId = draft.id;
            toast(isNew ? '布置方案已创建' : '布置方案已保存', 'ok');
            renderList();
            renderEditor();
          },
        }, isNew ? '创建布置' : '保存修改'),
        h('button', {
          class: 'ghost',
          onClick: () => {
            draft = getLayouts()[0] ? structuredClone(getLayouts()[0]) : blankLayout(getBurners()[0]);
            selectedId = getLayouts()[0]?.id ?? '';
            renderList();
            renderEditor();
          },
        }, '重置'),
      ),
    );
    drawSketch();
  };

  const renderList = (): void => {
    mount(listCard,
      h('h3', {}, '布置方案', h('button', {
        class: 'small ghost',
        onClick: () => {
          const b = getBurners()[0];
          if (!b) { toast('请先创建炉头', 'err'); return; }
          draft = blankLayout(b);
          selectedId = '';
          renderList();
          renderEditor();
        },
      }, '+ 新布置')),
      ...getLayouts().map((l) => {
        const burner = getBurners().find((b) => b.id === l.burnerId);
        const ports = l.rings.reduce((s, r) => s + autoPortCount(r), 0);
        return h('div', {
          class: `list-item ${l.id === selectedId ? 'sel' : ''}`,
          onClick: () => { selectedId = l.id; draft = structuredClone(l); renderList(); renderEditor(); },
        },
          h('div', {},
            h('div', { class: 'name' }, l.name),
            h('div', { class: 'meta' }, `${burner?.name ?? '炉头已删除'} · ${ports} 孔 · ${l.rings.length} 环带`),
          ),
          h('div', { class: 'list-actions' },
            h('button', {
              class: 'small danger',
              onClick: async (e: Event) => {
                e.stopPropagation();
                if (!confirm(`删除布置方案「${l.name}」?`)) return;
                await remove('layouts', l.id);
                await refreshAll();
                if (selectedId === l.id) {
                  selectedId = getLayouts()[0]?.id ?? '';
                  draft = getLayouts()[0] ? structuredClone(getLayouts()[0]) : blankLayout(getBurners()[0]);
                }
                renderList();
                renderEditor();
              },
            }, '删除'),
          ),
        );
      }),
    );
  };

  renderList();
  renderEditor();
  mount(view(), head, h('div', { class: 'grid grid-side' }, listCard, h('div', { class: 'grid' }, editorCard, sketchCard)));
}

function blankLayout(burner: Burner | undefined): PortLayout {
  const b = burner;
  const mkRing = (zone: PortRing['zone'], diameter: number, pitch: number, tilt: number): PortRing => ({
    id: uid('ring'),
    zone,
    radius: b ? defaultRingRadius(b, zone) : 20,
    diameter,
    pitch,
    tilt,
    countOverride: null,
  });
  return {
    id: '',
    name: '新火孔布置',
    burnerId: b?.id ?? '',
    rings: [mkRing('inner', 1.6, 6.5, 8), mkRing('outer', 1.8, 7.2, 12)],
    createdAt: 0,
    updatedAt: 0,
  };
}
