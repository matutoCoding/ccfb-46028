// 页面 1：炉头建模（内外环尺寸 / 环宽 / 喷嘴孔径，模板选择与自定义）
import { h, icon } from '../ui/dom';
import { btn, card, numberField, sliderField, toast, openModal } from '../ui/components';
import { BUILTIN_BURNERS } from '../core/data';
import { drawSchematic } from '../render/flame2d';
import { store } from '../state/store';
import { uid } from '../core/rng';
import type { Burner, RingSpec } from '../core/types';

function allBurners(): Burner[] {
  return [...BUILTIN_BURNERS, ...store.customBurners];
}

function ringEditor(title: string, ring: RingSpec, redraw: () => void): HTMLElement {
  const commit = () => {
    store.commit();
    redraw();
  };
  const fields = [
    sliderField({ label: `${title} 环中心半径`, value: ring.radiusMm, min: 8, max: 90, step: 0.5, unit: 'mm', digits: 1, onChange: (v) => { ring.radiusMm = v; commit(); } }),
    sliderField({ label: `${title} 环管宽度`, value: ring.widthMm, min: 3, max: 14, step: 0.5, unit: 'mm', digits: 1, onChange: (v) => { ring.widthMm = v; commit(); } }),
    numberField('配套喷嘴孔径 · 天然气', ring.injectorByGas.natural, (v) => { ring.injectorByGas.natural = v; commit(); }, { min: 0.3, max: 2.2, step: 0.01, unit: 'mm', digits: 2 }),
    numberField('配套喷嘴孔径 · 液化气', ring.injectorByGas.lpg, (v) => { ring.injectorByGas.lpg = v; commit(); }, { min: 0.2, max: 2.0, step: 0.01, unit: 'mm', digits: 2 }),
  ];
  return card(
    title,
    h('div', { class: 'grid grid-2' }, ...fields.map((f) => ('root' in f ? f.root : f))),
    h('div', { class: 'field-hint mt-8' }, '喷嘴为引射器计量孔：孔径决定燃气流量与热功率；火孔布置（孔径/孔距/倾角）在「火孔布置」页调整。'),
  );
}

export function mountBurnerPage(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  const head = h('div', { class: 'page-head' },
    h('div', {},
      h('h2', { class: 'page-title' }, icon('burner', 24), '炉头建模'),
      h('p', { class: 'page-desc' }, '按内外环与尺寸建立炉头：环中心半径、环管宽度与分气源喷嘴孔径。选择内置炉头载入当前仿真，或把当前配置另存为自定义炉头。'),
    ),
    h('div', { class: 'page-actions' },
      btn('复制为自定义炉头', () => {
        const copy: Burner = structuredClone(store.draft.burner);
        copy.id = uid('burner-custom');
        copy.name = `${copy.name}（自定义）`;
        copy.builtin = false;
        store.customBurners.push(copy);
        store.draft.burner = structuredClone(copy);
        store.commit();
        renderCards();
        toast('已另存为自定义炉头并载入', 'success');
      }, { variant: 'primary', icon: 'plus' }),
    ),
  );
  page.appendChild(head);

  // 炉头模板卡片
  const cardGrid = h('div', { class: 'entity-grid mb-16' });
  page.appendChild(cardGrid);

  // 示意图 + 编辑器
  const schematicCanvas = h('canvas', { class: 'schematic-canvas', style: { height: '380px' } }) as HTMLCanvasElement;
  const schematicCard = card('当前炉头俯视示意（蓝圈为选中编辑环）', h('div', { class: 'schematic-wrap' }, schematicCanvas));

  const nameInput = h('input', { class: 'input', type: 'text', value: store.draft.burner.name }) as HTMLInputElement;
  const modelInput = h('input', { class: 'input mono', type: 'text', value: store.draft.burner.model }) as HTMLInputElement;
  const descInput = h('input', { class: 'input', type: 'text', value: store.draft.burner.desc }) as HTMLInputElement;
  nameInput.addEventListener('input', () => { store.draft.burner.name = nameInput.value; store.commit(); });
  modelInput.addEventListener('input', () => { store.draft.burner.model = modelInput.value; store.commit(); });
  descInput.addEventListener('input', () => { store.draft.burner.desc = descInput.value; store.commit(); });

  const metaCard = card('炉头信息',
    h('div', { class: 'grid grid-3' },
      h('div', { class: 'field' }, h('label', { class: 'field-label' }, '炉头名称'), nameInput),
      h('div', { class: 'field' }, h('label', { class: 'field-label' }, '型号'), modelInput),
      numberField('炉头本体半径', store.draft.burner.bodyRadiusMm, (v) => { store.draft.burner.bodyRadiusMm = v; store.commit(); redraw(); }, { min: 30, max: 90, step: 1, unit: 'mm', digits: 0 }),
    ),
    h('div', { class: 'field mt-8' }, h('label', { class: 'field-label' }, '描述'), descInput),
  );

  const editorHost = h('div', { class: 'grid grid-2 mt-16' });

  const bottomLayout = h('div', { class: 'holes-layout' },
    h('div', { class: 'sim-col' }, schematicCard, metaCard),
    h('div', { class: 'sim-col' }, editorHost),
  );
  page.appendChild(bottomLayout);

  function redraw(): void {
    drawSchematic(schematicCanvas, store.draft.burner);
  }

  function renderEditors(): void {
    editorHost.innerHTML = '';
    editorHost.appendChild(ringEditor('外环', store.draft.burner.outer, redraw));
    editorHost.appendChild(ringEditor('内环 / 中心火盖', store.draft.burner.inner, redraw));
  }

  function renderCards(): void {
    cardGrid.innerHTML = '';
    for (const b of allBurners()) {
      const selected = b.id === store.draft.burner.id;
      const c = h('div', {
        class: `entity-card ${selected ? 'is-selected' : ''}`,
        onClick: () => {
          store.draft.burner = structuredClone(b);
          store.commit();
          nameInput.value = store.draft.burner.name;
          modelInput.value = store.draft.burner.model;
          descInput.value = store.draft.burner.desc;
          renderCards();
          renderEditors();
          redraw();
          toast(`已载入炉头：${b.name}`, 'info', 1600);
        },
      },
        h('h4', {}, b.name),
        h('div', { class: 'entity-model' }, b.model),
        h('p', { class: 'entity-desc' }, b.desc),
        h('div', { class: 'entity-meta' },
          h('span', { class: 'tag tag-accent' }, `外环 R${b.outer.radiusMm} · ${b.outer.holeCount}孔`),
          h('span', { class: 'tag' }, `内环 R${b.inner.radiusMm} · ${b.inner.holeCount}孔`),
          h('span', { class: 'tag' }, `本体 Φ${b.bodyRadiusMm * 2}mm`),
          b.builtin ? h('span', { class: 'tag tag-good' }, '内置') : h('span', { class: 'tag tag-warn' }, '自定义'),
        ),
        !b.builtin
          ? btn('删除', (e) => {
              e.stopPropagation();
              openModal('删除自定义炉头', h('p', { class: 'small text-muted' }, `确定删除自定义炉头「${b.name}」？已保存的试验记录不受影响。`), [
                { label: '取消' },
                {
                  label: '删除', variant: 'danger',
                  onClick: (m) => {
                    store.customBurners = store.customBurners.filter((x) => x.id !== b.id);
                    store.commit();
                    m.close();
                    renderCards();
                    toast('已删除自定义炉头', 'success');
                  },
                },
              ]);
            }, { size: 'sm', variant: 'danger', icon: 'trash' })
          : null,
      );
      cardGrid.appendChild(c);
    }
  }

  const ro = new ResizeObserver(() => redraw());
  ro.observe(schematicCanvas);
  renderCards();
  renderEditors();
  redraw();

  const unsub = store.subscribe(() => {
    // 外部载入记录等场景同步输入框
    if (document.activeElement !== nameInput) nameInput.value = store.draft.burner.name;
    if (document.activeElement !== modelInput) modelInput.value = store.draft.burner.model;
  });

  return () => {
    ro.disconnect();
    unsub();
  };
}
