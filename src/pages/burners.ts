/** 炉头页面：按内外环与尺寸建模 */
import { deleteBurner, getState, saveBurner, selectBurner } from '../store';
import { ringPortCount, ringArea } from '../physics';
import { h, clear, labelRow, numInput, toast } from '../dom';
import type { Burner, BurnerRing } from '../types';
import { navigate } from '../router';

function blankRing(id: string, name: string, radius: number): BurnerRing {
  return { id, name, radius, portDiameter: 1.4, portSpacing: 5, tilt: 10, portCount: 0, enabled: true };
}

export function renderBurnersPage(root: HTMLElement): void {
  const s = getState();
  clear(root);
  const selected = s.burners.find((b) => b.id === s.selectedBurnerId) ?? s.burners[0];

  const list = h('div', { class: 'card list-card' },
    h('h2', {}, '炉头库'),
    h('p', { class: 'muted' }, `共 ${s.burners.length} 个炉头，数据保存在 IndexedDB`),
    ...s.burners.map((b) =>
      h('button', {
        class: `list-item ${b.id === selected?.id ? 'active' : ''}`,
        onclick: () => { selectBurner(b.id); renderBurnersPage(root); },
      },
        h('strong', {}, b.name),
        h('small', { class: 'muted' }, `外径 ${b.outerDiameter}mm · 喷嘴 ${b.nozzleDiameter}mm · 负荷 ${b.ratedLoad}kW · ${b.rings.length} 环`),
      ),
    ),
    h('button', {
      class: 'btn',
      onclick: async () => {
        const id = `burner-${Date.now()}`;
        await saveBurner({
          id,
          name: `新建炉头 ${s.burners.length + 1}`,
          outerDiameter: 120,
          nozzleDiameter: 1.2,
          ratedLoad: 4.0,
          rings: [blankRing('ring-outer', '外环', 48), blankRing('ring-inner', '内环', 20)],
        });
        selectBurner(id);
        renderBurnersPage(root);
      },
    }, '＋ 新建炉头'),
  );

  const editor = h('div', { class: 'card editor-card' });
  if (selected) renderEditor(editor, selected, root);

  root.append(h('div', { class: 'page-grid' }, list, editor));
}

function renderEditor(editor: HTMLElement, burner: Burner, root: HTMLElement): void {
  clear(editor);
  const update = async (patch: Partial<Burner>) => {
    await saveBurner({ ...burner, ...patch });
    renderBurnersPage(root);
  };

  const nameInput = h('input', { value: burner.name }) as HTMLInputElement;
  nameInput.addEventListener('change', () => update({ name: nameInput.value }));

  const ringCards = burner.rings.map((ring) => renderRingCard(burner, ring, root));

  editor.append(
    h('div', { class: 'editor-head' },
      h('h2', {}, '炉头建模'),
      h('div', { class: 'btn-row' },
        h('button', {
          class: 'btn ghost',
          onclick: () => {
            if (burner.rings.length >= 4) return toast('最多支持 4 个火孔环', 'error');
            const idx = burner.rings.length;
            update({
              rings: [...burner.rings, blankRing(`ring-${Date.now()}`, `环 ${idx + 1}`, 30 + idx * 12)],
            });
          },
        }, '＋ 加环'),
        h('button', {
          class: 'btn primary',
          onclick: () => { navigate('layout'); },
        }, '去布置火孔 →'),
      ),
    ),
    labelRow('炉头名称', nameInput),
    h('div', { class: 'grid-3' },
      labelRow('外径 (mm)', numInput(burner.outerDiameter, 1, 40, 300, (v) => update({ outerDiameter: v }))),
      labelRow('喷嘴直径 (mm)', numInput(burner.nozzleDiameter, 0.01, 0.3, 3, (v) => update({ nozzleDiameter: v }))),
      labelRow('额定负荷 (kW)', numInput(burner.ratedLoad, 0.1, 0.5, 12, (v) => update({ ratedLoad: v }))),
    ),
    h('h3', {}, '火孔环（内环 / 外环）'),
    ...ringCards,
    h('button', {
      class: 'btn danger',
      onclick: async () => {
        if (!confirm(`删除炉头「${burner.name}」？`)) return;
        await deleteBurner(burner.id);
        renderBurnersPage(root);
      },
    }, '删除该炉头'),
    burner.note !== undefined
      ? (() => {
          const note = h('textarea', { rows: '2' }) as HTMLTextAreaElement;
          note.value = burner.note ?? '';
          note.addEventListener('change', () => update({ note: note.value }));
          return labelRow('备注', note);
        })()
      : h('button', { class: 'btn ghost small', onclick: () => update({ note: '' }) }, '＋ 添加备注'),
  );
}

function renderRingCard(burner: Burner, ring: BurnerRing, root: HTMLElement): HTMLElement {
  const updateRing = async (patch: Partial<BurnerRing>) => {
    await saveBurner({
      ...burner,
      rings: burner.rings.map((r) => (r.id === ring.id ? { ...r, ...patch } : r)),
    });
    renderBurnersPage(root);
  };
  const count = ringPortCount(ring);
  const area = ringArea(ring);

  return h('div', { class: `ring-card ${ring.enabled ? '' : 'disabled'}` },
    h('div', { class: 'ring-head' },
      h('strong', {}, ring.name),
      h('label', { class: 'switch' },
        '启用',
        (() => {
          const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
          cb.checked = ring.enabled;
          cb.addEventListener('change', () => updateRing({ enabled: cb.checked }));
          return cb;
        })(),
      ),
      burner.rings.length > 1
        ? h('button', {
            class: 'btn tiny danger',
            onclick: () => saveBurner({ ...burner, rings: burner.rings.filter((r) => r.id !== ring.id) })
              .then(() => renderBurnersPage(root)),
          }, '删环')
        : '',
    ),
    h('div', { class: 'grid-3' },
      labelRow('环半径 (mm)', numInput(ring.radius, 0.5, 4, 120, (v) => updateRing({ radius: v }))),
      labelRow('孔径 (mm)', numInput(ring.portDiameter, 0.05, 0.4, 4, (v) => updateRing({ portDiameter: v }))),
      labelRow('孔间距 (mm)', numInput(ring.portSpacing, 0.1, 1.5, 30, (v) => updateRing({ portSpacing: v, portCount: 0 }))),
      labelRow('倾角 (°)', numInput(ring.tilt, 1, -30, 60, (v) => updateRing({ tilt: v }))),
      labelRow('孔数（0=自动）', numInput(ring.portCount, 1, 0, 200, (v) => updateRing({ portCount: Math.round(v) }))),
      h('div', { class: 'field-row stat' },
        h('span', { class: 'field-label' }, '自动核算'),
        h('div', { class: 'stat-box' },
          h('div', {}, `孔数 ${count}`),
          h('div', {}, `总截面积 ${area.toFixed(1)} mm²`),
        ),
      ),
    ),
  );
}
