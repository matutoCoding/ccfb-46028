/** 炉头管理页: 内外环尺寸建模, 俯视示意图, 增删改 */
import type { Burner } from '../sim/types';
import { put, remove } from '../db/indexeddb';
import { getBurners, getLayouts, notify, refreshAll } from '../ui/store';
import { h, mount, numberField, textAreaField, textField, toast } from '../ui/dom';
import { uid } from '../sim/rng';

const view = (): HTMLElement => document.querySelector<HTMLElement>('#view')!;

export function renderBurnerPage(): void {
  const burners = getBurners();
  let selected = burners[0]?.id ?? '';
  let draft: Burner = burners[0] ? structuredClone(burners[0]) : blankBurner();

  const head = h('div', { class: 'page-head' },
    h('h2', {}, '炉头管理'),
    h('p', {}, '按内环 / 外环火盖尺寸建立炉头模型, 火孔布置页与仿真页共用此数据'),
  );

  const listCard = h('div', { class: 'card' }, h('h3', {}, '炉头列表', h('button', {
    class: 'small ghost',
    onClick: () => {
      draft = blankBurner();
      selected = '';
      renderEditor();
    },
  }, '+ 新建炉头')));

  const renderList = (): void => {
    const items = getBurners().map((b) => {
      const used = getLayouts().filter((l) => l.burnerId === b.id).length;
      return h('div', {
        class: `list-item ${b.id === selected ? 'sel' : ''}`,
        onClick: () => {
          selected = b.id;
          draft = structuredClone(b);
          renderList();
          renderEditor();
        },
      },
        h('div', {},
          h('div', { class: 'name' }, b.name),
          h('div', { class: 'meta' }, `外环 Ø${b.outerDiameter}mm · 内环 Ø${b.innerDiameter}mm · ${used} 套布置`),
        ),
        h('div', { class: 'list-actions' },
          h('button', {
            class: 'small danger',
            onClick: async (e: Event) => {
              e.stopPropagation();
              if (getLayouts().some((l) => l.burnerId === b.id)) {
                toast('该炉头仍有关联火孔布置, 请先删除布置', 'err');
                return;
              }
              if (!confirm(`删除炉头「${b.name}」?`)) return;
              await remove('burners', b.id);
              await refreshAll();
              if (selected === b.id) {
                selected = getBurners()[0]?.id ?? '';
                draft = getBurners()[0] ? structuredClone(getBurners()[0]) : blankBurner();
              }
              renderList();
              renderEditor();
              notify();
            },
          }, '删除'),
        ),
      );
    });
    mount(listCard, h('h3', {}, '炉头列表', h('button', {
      class: 'small ghost',
      onClick: () => { draft = blankBurner(); selected = ''; renderEditor(); renderList(); },
    }, '+ 新建炉头')),
      ...(items.length ? items : [h('div', { class: 'empty' }, '暂无炉头, 点击右上角新建')]),
    );
  };

  const editorCard = h('div', { class: 'card' });
  const sketchCard = h('div', { class: 'card' }, h('h3', {}, '俯视尺寸示意'));
  const sketchCanvas = document.createElement('canvas');
  sketchCanvas.width = 420;
  sketchCanvas.height = 420;
  sketchCanvas.style.width = '100%';
  sketchCanvas.style.borderRadius = '8px';
  sketchCanvas.style.background = '#07090c';

  const drawSketch = (b: Burner): void => {
    const ctx = sketchCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 420, 420);
    const cx = 210, cy = 210;
    const maxR = b.outerDiameter / 2;
    const k = 165 / Math.max(maxR, 1);
    const circle = (rMM: number, color: string, width = 2, fill?: string): void => {
      ctx.beginPath();
      ctx.arc(cx, cy, rMM * k, 0, Math.PI * 2);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    // 外环带
    circle(b.outerDiameter / 2, '#4f9cff', 2, 'rgba(79,156,255,0.06)');
    circle(b.outerDiameter / 2 - b.outerBandWidth, 'rgba(79,156,255,.6)', 1.5);
    // 内环带
    circle(b.innerDiameter / 2, '#ffc24d', 2, 'rgba(255,194,77,0.07)');
    circle(Math.max(b.innerDiameter / 2 - b.innerBandWidth, 1), 'rgba(255,194,77,.6)', 1.5);
    // 尺寸标注
    ctx.fillStyle = '#9aa7b4';
    ctx.font = '12px Segoe UI';
    ctx.fillText(`外环外径 Ø${b.outerDiameter}`, 12, 20);
    ctx.fillText(`内环直径 Ø${b.innerDiameter}`, 12, 38);
    ctx.fillText(`外环带宽 ${b.outerBandWidth} · 内环带宽 ${b.innerBandWidth}`, 12, 56);
    ctx.fillText(`火盖厚度 ${b.capThickness}mm`, 12, 74);
    // 直径线
    ctx.strokeStyle = 'rgba(154,167,180,.5)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx - maxR * k, cy);
    ctx.lineTo(cx + maxR * k, cy);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  const renderEditor = (): void => {
    const b = draft;
    const isNew = !getBurners().some((x) => x.id === b.id);
    const fields = h('div', {},
      textField('炉头名称', b.name, (v) => { b.name = v; }),
      h('div', { class: 'field-row' },
        numberField('内环直径', b.innerDiameter, 20, 90, 1, 'mm', (v) => { b.innerDiameter = v; drawSketch(b); }),
        numberField('内环带宽', b.innerBandWidth, 3, 16, 0.5, 'mm', (v) => { b.innerBandWidth = v; drawSketch(b); }),
      ),
      h('div', { class: 'field-row' },
        numberField('外环外径', b.outerDiameter, 60, 180, 1, 'mm', (v) => { b.outerDiameter = v; drawSketch(b); }),
        numberField('外环带宽', b.outerBandWidth, 4, 18, 0.5, 'mm', (v) => { b.outerBandWidth = v; drawSketch(b); }),
      ),
      numberField('火盖厚度', b.capThickness, 3, 12, 0.5, 'mm', (v) => { b.capThickness = v; drawSketch(b); }),
      textAreaField('备注', b.note, (v) => { b.note = v; }),
      h('div', { class: 'btn-row' },
        h('button', {
          onClick: async () => {
            if (b.innerDiameter >= b.outerDiameter) {
              toast('内环直径必须小于外环外径', 'err');
              return;
            }
            if (!b.name.trim()) { toast('请填写炉头名称', 'err'); return; }
            b.updatedAt = Date.now();
            if (isNew) { b.id = uid('burner'); b.createdAt = Date.now(); }
            await put('burners', b);
            await refreshAll();
            selected = b.id;
            toast(isNew ? '炉头已创建' : '炉头已保存', 'ok');
            renderList();
            renderEditor();
            notify();
          },
        }, isNew ? '创建炉头' : '保存修改'),
        h('button', {
          class: 'ghost',
          onClick: () => {
            draft = getBurners()[0] ? structuredClone(getBurners()[0]) : blankBurner();
            selected = getBurners()[0]?.id ?? '';
            renderList();
            renderEditor();
          },
        }, '重置'),
      ),
    );
    mount(editorCard, h('h3', {}, isNew ? '新建炉头' : `编辑: ${b.name}`), fields);
    drawSketch(b);
  };

  mount(sketchCard, h('h3', {}, '俯视尺寸示意'), sketchCanvas);
  renderList();
  renderEditor();
  mount(view(), head, h('div', { class: 'grid grid-side' }, listCard, h('div', { class: 'grid' }, editorCard, sketchCard)));
}

function blankBurner(): Burner {
  return {
    id: '',
    name: '新炉头',
    innerDiameter: 46,
    innerBandWidth: 7,
    outerDiameter: 120,
    outerBandWidth: 9,
    capThickness: 6,
    note: '',
    createdAt: 0,
    updatedAt: 0,
  };
}
