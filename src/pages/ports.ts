// 火孔布置页：基于炉头创建多版布置，逐环调整孔径/孔数（孔距自动派生）/倾角
import { deleteLayout, getState, newLayoutFromBurner, saveLayout } from '../state';
import type { PortLayout, PortRing } from '../types';
import { calcSpacing, deg, h, rad } from '../util';
import { btn, card, emptyHint, field, numberInput, select, table, textInput, toast } from '../ui';
import { navigate } from '../router';

/** 俯视布置示意图 */
function layoutSvg(layout: PortLayout): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', '-100 -100 200 200');
  svg.setAttribute('class', 'layout-svg');
  const maxR = Math.max(...layout.rings.map((r) => r.radius), 60);
  const k = 88 / maxR;

  // 炉头底盘
  const base = document.createElementNS(NS, 'circle');
  base.setAttribute('r', String(maxR * k + 6));
  base.setAttribute('class', 'svg-base');
  svg.appendChild(base);

  for (const ring of layout.rings) {
    const ringCircle = document.createElementNS(NS, 'circle');
    ringCircle.setAttribute('r', String(ring.radius * k));
    ringCircle.setAttribute('class', 'svg-ring');
    svg.appendChild(ringCircle);
    // 采样画火孔（超过 60 个抽样显示，避免 DOM 过多）
    const step = Math.max(1, Math.ceil(ring.portCount / 60));
    for (let i = 0; i < ring.portCount; i += step) {
      const a = (i / ring.portCount) * Math.PI * 2;
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('cx', String(Math.cos(a) * ring.radius * k));
      dot.setAttribute('cy', String(Math.sin(a) * ring.radius * k));
      dot.setAttribute('r', String(Math.max(1.1, ring.portDiameter * k * 0.55)));
      dot.setAttribute('class', 'svg-port');
      svg.appendChild(dot);
    }
  }
  return svg;
}

function ringRow(ring: PortRing, onChange: () => void): HTMLElement {
  const dIn = numberInput(ring.portDiameter, 0.05, 0.2, 6);
  const nIn = numberInput(ring.portCount, 1, 2) as HTMLInputElement;
  nIn.step = '1';
  const tiltIn = numberInput(deg(ring.tiltRad), 1, 0, 89);
  const spacingOut = h('span', { className: 'mono' });
  const warn = h('small', { className: 'field-hint warn' });

  const update = () => {
    ring.portDiameter = Number(dIn.value);
    ring.portCount = Math.max(2, Math.round(Number(nIn.value)));
    ring.tiltRad = rad(Number(tiltIn.value));
    ring.spacing = calcSpacing(ring.radius, ring.portCount);
    spacingOut.textContent = `${ring.spacing.toFixed(2)} mm`;
    const ratio = ring.spacing / ring.portDiameter;
    if (ratio < 1.8) {
      warn.textContent = `⚠ 孔距/孔径 = ${ratio.toFixed(2)} < 1.8，相邻火焰互相挤压，二次空气供给恶化，易发黄焰`;
    } else {
      warn.textContent = `孔距/孔径 = ${ratio.toFixed(2)}（推荐 ≥ 1.8）`;
      warn.classList.remove('warn');
    }
    onChange();
  };
  for (const el of [dIn, nIn, tiltIn]) el.addEventListener('input', update);
  update();

  return h('div', { className: 'ring-row' },
    h('div', { className: 'ring-row-head' }, h('strong', { text: `${ring.name}（R${ring.radius}mm，负荷占比 ${(ring.heatShare * 100).toFixed(0)}%）` })),
    h('div', { className: 'ring-row-grid' },
      field('孔径 (mm)', dIn),
      field('孔数', nIn),
      field('倾角 (°)', tiltIn),
      field('派生孔距', spacingOut),
    ),
    warn,
  );
}

function editor(layout: PortLayout, onDone: () => void): HTMLElement {
  const wrap = h('div', { className: 'editor-overlay' }, h('div', { className: 'editor-modal wide' }));
  const modal = wrap.firstElementChild as HTMLElement;
  const nameIn = textInput(layout.name);
  const preview = h('div', { className: 'layout-preview' });
  const ringsBox = h('div', { className: 'rings-box' });

  const refreshPreview = () => {
    preview.innerHTML = '';
    preview.appendChild(layoutSvg(layout));
  };
  for (const r of layout.rings) ringsBox.appendChild(ringRow(r, refreshPreview));
  refreshPreview();

  const save = btn('保存布置', 'primary');
  save.addEventListener('click', async () => {
    layout.name = nameIn.value.trim() || '未命名布置';
    layout.updatedAt = Date.now();
    await saveLayout(layout);
    toast('火孔布置已保存');
    onDone();
  });
  const cancel = btn('取消');
  cancel.addEventListener('click', onDone);

  const toSim = btn('带入仿真');
  toSim.addEventListener('click', async () => {
    layout.name = nameIn.value.trim() || layout.name;
    layout.updatedAt = Date.now();
    await saveLayout(layout);
    onDone();
    navigate('simulation', { burner: layout.burnerId, layout: layout.id });
  });

  modal.append(
    h('h3', { text: '编辑火孔布置' }),
    field('布置名称', nameIn),
    h('div', { className: 'editor-split' },
      h('div', {}, ...Array.from(ringsBox.children)),
      preview,
    ),
    h('div', { className: 'modal-actions' }, cancel, toSim, save),
  );
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) onDone();
  });
  return wrap;
}

export function renderPorts(params: Record<string, string>): HTMLElement {
  const s = getState();
  const page = h('div', { className: 'page' });
  const head = h('div', { className: 'page-head' },
    h('div', {}, h('h2', { text: '火孔布置' }), h('p', { text: '一个炉头可排十几版火孔方案；孔径、孔数、倾角均可修改，孔距按环半径与孔数自动派生' })),
  );
  page.appendChild(head);

  const burnerOptions = s.burners.map((b) => ({ value: b.id, label: `${b.name} (${b.model})` }));
  const burnerSel = select(burnerOptions, params.burner ?? s.burners[0]?.id ?? '');
  const newBtn = btn('＋ 基于炉头新建布置', 'primary');
  const createBar = card('新建布置',
    h('div', { className: 'inline-form' },
      h('label', { className: 'field' }, h('span', { className: 'field-label', text: '选择炉头' }), burnerSel),
      newBtn,
    ),
  );
  page.appendChild(createBar);

  newBtn.addEventListener('click', () => {
    const burner = s.burners.find((b) => b.id === burnerSel.value);
    if (!burner) return toast('请先在炉头页建立炉头', 'err');
    const idx = s.layouts.filter((l) => l.burnerId === burner.id).length + 1;
    const layout = newLayoutFromBurner(burner, `${burner.model} 布置方案 ${idx}`);
    document.body.appendChild(editor(layout, () => {
      document.querySelectorAll('.editor-overlay').forEach((n) => n.remove());
    }));
  });

  if (s.layouts.length === 0) {
    page.appendChild(emptyHint('暂无布置方案'));
    return page;
  }

  const rows: (string | Node)[][] = s.layouts.map((l) => {
    const burner = s.burners.find((b) => b.id === l.burnerId);
    const summary = l.rings
      .map((r) => `${r.name}: φ${r.portDiameter}mm×${r.portCount}孔 距${r.spacing.toFixed(1)} 倾${deg(r.tiltRad).toFixed(0)}°`)
      .join('；');
    const edit = btn('编辑');
    edit.addEventListener('click', () => {
      document.body.appendChild(editor(structuredClone(l), () => {
        document.querySelectorAll('.editor-overlay').forEach((n) => n.remove());
      }));
    });
    const sim = btn('仿真');
    sim.addEventListener('click', () => navigate('simulation', { burner: l.burnerId, layout: l.id }));
    const del = btn('删除', 'danger');
    del.addEventListener('click', async () => {
      if (!confirm(`确认删除布置「${l.name}」？`)) return;
      await deleteLayout(l.id);
      toast('布置已删除');
    });
    return [
      h('div', {}, h('strong', { text: l.name }), h('div', { className: 'sub', text: burner?.name ?? '炉头已删除' })) as unknown as string,
      h('div', { className: 'ring-summary', text: summary }) as unknown as string,
      h('div', { className: 'row-actions' }, sim, edit, del) as unknown as string,
    ];
  });
  page.appendChild(card('布置方案列表', table(['布置', '火孔参数', '操作'], rows)));
  return page;
}
