// 炉头页：按内外环与尺寸建模，支持新增/编辑/删除
import { deleteBurner, getState, saveBurner } from '../state';
import type { Burner, PortRing } from '../types';
import { calcSpacing, deg, h, rad, uid } from '../util';
import { btn, card, emptyHint, field, numberInput, table, textInput, toast } from '../ui';

function ringEditor(ring: PortRing): HTMLElement {
  const box = h('div', { className: 'ring-editor' });
  const header = h('div', { className: 'ring-header' }, h('strong', { text: ring.name }));
  const rIn = numberInput(ring.radius, 1, 1);
  const dIn = numberInput(ring.portDiameter, 0.05, 0.1);
  const nIn = numberInput(ring.portCount, 1, 1) as HTMLInputElement;
  nIn.step = '1';
  const tiltIn = numberInput(deg(ring.tiltRad), 1, 0, 89);
  const shareIn = numberInput(ring.heatShare, 0.01, 0, 1);
  const spacingVal = h('span', { className: 'mono', text: ring.spacing.toFixed(2) });

  const sync = () => {
    ring.radius = Number(rIn.value);
    ring.portDiameter = Number(dIn.value);
    ring.portCount = Math.max(1, Math.round(Number(nIn.value)));
    ring.tiltRad = rad(Number(tiltIn.value));
    ring.heatShare = Number(shareIn.value);
    ring.spacing = calcSpacing(ring.radius, ring.portCount);
    spacingVal.textContent = ring.spacing.toFixed(2);
  };
  for (const el of [rIn, dIn, nIn, tiltIn, shareIn]) el.addEventListener('input', sync);

  box.append(
    header,
    field('环半径 (mm)', rIn),
    field('火孔直径 (mm)', dIn),
    field('火孔数量', nIn),
    field('火孔倾角 (°)', tiltIn, '0° 为垂直向上'),
    field('热负荷占比', shareIn),
    h('div', { className: 'derived' }, h('span', { text: '派生孔距 (mm): ' }), spacingVal),
  );
  return box;
}

function editor(burner: Burner, onDone: () => void): HTMLElement {
  const wrap = h('div', { className: 'editor-overlay' }, h('div', { className: 'editor-modal wide' }));
  const modal = wrap.firstElementChild as HTMLElement;
  const nameIn = textInput(burner.name);
  const modelIn = textInput(burner.model);
  const heatIn = numberInput(burner.heatInput, 0.1, 0.1);
  const innerNz = numberInput(burner.innerNozzleDiameter, 0.01, 0.2);
  const outerNz = numberInput(burner.outerNozzleDiameter, 0.01, 0.2);
  const ringsBox = h('div', { className: 'rings-box' }, ...burner.rings.map((r) => ringEditor(r)));
  const shareWarn = h('small', { className: 'field-hint warn' });

  const addRing = btn('＋ 添加火孔环');
  addRing.addEventListener('click', () => {
    const idx = burner.rings.length + 1;
    const r: PortRing = {
      id: uid('ring'),
      name: `第 ${idx} 环`,
      radius: 30 + idx * 12,
      portDiameter: 1.3,
      portCount: 60,
      spacing: 0,
      tiltRad: 0,
      heatShare: 0.25,
    };
    r.spacing = calcSpacing(r.radius, r.portCount);
    burner.rings.push(r);
    ringsBox.appendChild(ringEditor(r));
  });

  const save = btn('保存炉头', 'primary');
  save.addEventListener('click', async () => {
    const shareSum = burner.rings.reduce((a, r) => a + r.heatShare, 0);
    if (Math.abs(shareSum - 1) > 0.02) {
      shareWarn.textContent = `⚠ 各环热负荷占比之和应为 1，当前为 ${shareSum.toFixed(2)}`;
      return;
    }
    burner.name = nameIn.value.trim() || '未命名炉头';
    burner.model = modelIn.value.trim() || '—';
    burner.heatInput = Number(heatIn.value);
    burner.innerNozzleDiameter = Number(innerNz.value);
    burner.outerNozzleDiameter = Number(outerNz.value);
    await saveBurner(burner);
    toast('炉头已保存');
    onDone();
  });
  const cancel = btn('取消');
  cancel.addEventListener('click', onDone);

  modal.append(
    h('h3', { text: burner.id.startsWith('new') ? '新建炉头' : `编辑炉头 · ${burner.model}` }),
    h('div', { className: 'form-grid' },
      field('炉头名称', nameIn),
      field('型号', modelIn),
      field('额定热负荷 (kW)', heatIn),
      field('内环喷嘴直径 (mm)', innerNz),
      field('外环喷嘴直径 (mm)', outerNz),
    ),
    h('div', { className: 'section-label' }, h('strong', { text: '火孔环（内环 → 外环）' }), addRing),
    ringsBox,
    shareWarn,
    h('div', { className: 'modal-actions' }, cancel, save),
  );
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) onDone();
  });
  return wrap;
}

export function renderBurners(): HTMLElement {
  const s = getState();
  const page = h('div', { className: 'page' });
  const head = h('div', { className: 'page-head' },
    h('div', {}, h('h2', { text: '炉头管理' }), h('p', { text: '按内环/外环与几何尺寸建立炉头模型，火孔参数在「火孔布置」页细化' })),
  );
  const add = btn('＋ 新建炉头', 'primary');
  head.appendChild(add);
  page.appendChild(head);

  if (s.burners.length === 0) {
    page.appendChild(emptyHint('暂无炉头，点击右上角新建'));
    return page;
  }

  const rows: (string | Node)[][] = s.burners.map((b) => {
    const ringText = b.rings
      .map((r) => `${r.name} R${r.radius}mm φ${r.portDiameter}×${r.portCount} 倾角${deg(r.tiltRad).toFixed(0)}°`)
      .join('；');
    const edit = btn('编辑');
    edit.addEventListener('click', () => {
      document.body.appendChild(editor(structuredClone(b), () => {
        document.querySelectorAll('.editor-overlay').forEach((n) => n.remove());
      }));
    });
    const del = btn('删除', 'danger');
    del.addEventListener('click', async () => {
      if (!confirm(`确认删除炉头「${b.name}」？关联布置与历史记录快照不受影响。`)) return;
      await deleteBurner(b.id);
      toast('炉头已删除');
    });
    return [
      h('div', {}, h('strong', { text: b.name }), h('div', { className: 'sub', text: b.model })) as unknown as string,
      `${b.heatInput.toFixed(1)} kW`,
      `${b.innerNozzleDiameter} / ${b.outerNozzleDiameter} mm`,
      h('div', { className: 'ring-summary', text: ringText }) as unknown as string,
      h('div', { className: 'row-actions' }, edit, del) as unknown as string,
    ];
  });

  page.appendChild(card('炉头列表', table(['炉头', '额定负荷', '喷嘴直径 内/外', '火孔环参数', '操作'], rows)));

  add.addEventListener('click', () => {
    const fresh: Burner = {
      id: uid('new'),
      name: '新炉头',
      model: 'B-NEW',
      heatInput: 4.0,
      innerNozzleDiameter: 0.9,
      outerNozzleDiameter: 1.3,
      createdAt: Date.now(),
      rings: [
        { id: uid('ring'), name: '内环', radius: 26, portDiameter: 1.2, portCount: 56, spacing: 0, tiltRad: rad(12), heatShare: 0.35 },
        { id: uid('ring'), name: '外环', radius: 50, portDiameter: 1.5, portCount: 90, spacing: 0, tiltRad: 0, heatShare: 0.65 },
      ],
    };
    for (const r of fresh.rings) r.spacing = calcSpacing(r.radius, r.portCount);
    document.body.appendChild(editor(fresh, () => {
      document.querySelectorAll('.editor-overlay').forEach((n) => n.remove());
    }));
  });
  return page;
}
