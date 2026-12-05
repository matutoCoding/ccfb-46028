// 跨页面共享的展示组件
import { h, badge } from './dom';
import { REGIME_META } from '../core/constants';
import { computeAllRings } from '../core/layout';
import type { BurnerSpec, CheckItem, Regime } from '../core/types';

export function regimeBadge(regime: Regime, size: 'sm' | 'lg' = 'sm'): HTMLElement {
  const m = REGIME_META[regime];
  const b = badge(m.label, m.color, m.bg, m.border);
  b.classList.add(`badge-${size}`);
  return b;
}

export function statTile(label: string, value: string, unit?: string, accent?: string, sub?: string): HTMLElement {
  return h('div', { class: 'stat-tile' },
    h('div', { class: 'stat-label', text: label }),
    h('div', { class: 'stat-value', style: accent ? { color: accent } : undefined },
      value,
      unit ? h('span', { class: 'stat-unit', text: unit }) : null,
    ),
    sub ? h('div', { class: 'stat-sub', text: sub }) : null,
  );
}

export function checkList(checks: CheckItem[]): HTMLElement {
  return h('ul', { class: 'check-list' }, ...checks.map((c) =>
    h('li', { class: `check-item ${c.pass ? 'ok' : 'bad'} ${c.critical ? 'critical' : ''}` },
      h('span', { class: 'check-icon', html: c.pass ? '✓' : '!' }),
      h('div', { class: 'check-text' },
        h('div', { class: 'check-label', text: c.label }),
        h('div', { class: 'check-detail', text: c.detail }),
      ),
    ),
  ));
}

/** 炉头俯视 SVG：火盖 + 内外环 + 全部火孔（按真实排布） */
export function burnerTopView(burner: BurnerSpec, size = 340): HTMLElement {
  const geoms = computeAllRings(burner);
  const VB = 175; // viewBox 半宽 mm
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `${-VB} ${-VB} ${VB * 2} ${VB * 2}`);
  svg.setAttribute('class', 'top-view-svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));

  const NS = 'http://www.w3.org/2000/svg';
  const add = (tag: string, attrs: Record<string, string | number>, parent: SVGElement = svg) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    parent.appendChild(el);
    return el;
  };

  // 底盘
  add('circle', { cx: 0, cy: 0, r: burner.capOuterDiameter / 2 + 12, fill: 'rgba(120,140,170,0.08)', stroke: 'rgba(140,165,200,0.35)', 'stroke-width': 1 });
  // 火盖
  add('circle', {
    cx: 0, cy: 0, r: burner.capOuterDiameter / 2,
    fill: 'url(#capGrad)', stroke: 'rgba(190,205,225,0.5)', 'stroke-width': 1.2,
  });
  const defs = add('defs', {});
  defs.innerHTML = `<radialGradient id="capGrad" cx="42%" cy="38%" r="75%">
    <stop offset="0%" stop-color="#9aa6ba"/><stop offset="55%" stop-color="#5d6675"/><stop offset="100%" stop-color="#2c333f"/>
  </radialGradient>`;
  // 中心盖
  add('circle', { cx: 0, cy: 0, r: Math.max(8, burner.capInnerDiameter / 2), fill: '#232a36', stroke: 'rgba(180,195,215,0.4)', 'stroke-width': 1 });

  // 环节圆参考线
  for (const [g, color] of [
    [geoms.outer, '#5ec8ff'],
    [geoms.inner, '#7ef0d4'],
  ] as const) {
    add('circle', { cx: 0, cy: 0, r: g.radius, fill: 'none', stroke: color, 'stroke-width': 0.6, 'stroke-dasharray': '3 3', opacity: 0.55 });
    for (const hp of g.positions) {
      const r = Math.max(0.9, g.layout.holeDiameter * 0.62);
      add('circle', {
        cx: hp.x.toFixed(2), cy: hp.z.toFixed(2), r: r.toFixed(2),
        fill: '#0a0d13', stroke: color, 'stroke-width': 0.35, opacity: 0.95,
      });
    }
  }

  // 半径标注
  const label = document.createElementNS(NS, 'text');
  label.setAttribute('x', String(burner.outerRadius + 6));
  label.setAttribute('y', '-6');
  label.setAttribute('fill', '#5ec8ff');
  label.setAttribute('font-size', '9');
  label.setAttribute('font-family', 'ui-monospace, monospace');
  label.textContent = `R${burner.outerRadius}`;
  svg.appendChild(label);
  const label2 = document.createElementNS(NS, 'text');
  label2.setAttribute('x', String(burner.innerRadius + 4));
  label2.setAttribute('y', '14');
  label2.setAttribute('fill', '#7ef0d4');
  label2.setAttribute('font-size', '9');
  label2.setAttribute('font-family', 'ui-monospace, monospace');
  label2.textContent = `R${burner.innerRadius}`;
  svg.appendChild(label2);

  // 风向/倾角示意箭头（外倾方向）
  return svg as unknown as HTMLElement;
}

/** 侧视火孔倾角示意 SVG */
export function tiltView(burner: BurnerSpec, ring: 'outer' | 'inner', width = 320, height = 150): HTMLElement {
  const layout = ring === 'outer' ? burner.outer : burner.inner;
  const R = ring === 'outer' ? burner.outerRadius : burner.innerRadius;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 320 150');
  svg.setAttribute('class', 'tilt-svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  const NS = 'http://www.w3.org/2000/svg';
  const add = (tag: string, attrs: Record<string, string | number>) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.appendChild(el);
    return el;
  };
  // 火盖截面
  add('rect', { x: 40, y: 108, width: 240, height: 16, rx: 4, fill: '#4a525f' });
  add('rect', { x: 40, y: 104, width: 240, height: 6, rx: 3, fill: '#8b95a5' });
  const cx = 160;
  const baseY = 104;
  const t = (layout.tilt * Math.PI) / 180;
  const len = 78;
  const dx = Math.sin(t) * len;
  const dy = -Math.cos(t) * len;
  // 竖直参考
  add('line', { x1: cx, y1: baseY, x2: cx, y2: baseY - len, stroke: 'rgba(160,180,210,0.35)', 'stroke-width': 1, 'stroke-dasharray': '4 4' });
  // 倾孔轴线
  add('line', { x1: cx, y1: baseY, x2: cx + dx, y2: baseY + dy, stroke: '#ffb63d', 'stroke-width': 2.5, 'stroke-linecap': 'round' });
  add('circle', { cx, cy: baseY, r: 4, fill: '#0a0d13', stroke: '#ffb63d', 'stroke-width': 1.5 });
  // 角度弧
  const arcR = 26;
  const a0 = -Math.PI / 2;
  const a1 = -Math.PI / 2 + t;
  const x0 = cx + arcR * Math.cos(a0);
  const y0 = baseY + arcR * Math.sin(a0);
  const x1 = cx + arcR * Math.cos(a1);
  const y1 = baseY + arcR * Math.sin(a1);
  add('path', {
    d: `M ${x0} ${y0} A ${arcR} ${arcR} 0 0 1 ${x1} ${y1}`,
    fill: 'none', stroke: '#ffb63d', 'stroke-width': 1.5,
  });
  const txt = document.createElementNS(NS, 'text');
  txt.setAttribute('x', String(cx + 30));
  txt.setAttribute('y', String(baseY - 40));
  txt.setAttribute('fill', '#ffb63d');
  txt.setAttribute('font-size', '13');
  txt.setAttribute('font-family', 'ui-monospace, monospace');
  txt.textContent = `倾角 ${layout.tilt}°`;
  svg.appendChild(txt);
  const txt2 = document.createElementNS(NS, 'text');
  txt2.setAttribute('x', '44');
  txt2.setAttribute('y', '140');
  txt2.setAttribute('fill', 'rgba(170,195,225,0.8)');
  txt2.setAttribute('font-size', '11');
  txt2.textContent = `${ring === 'outer' ? '外环' : '内环'} R=${R}mm · 孔径 φ${layout.holeDiameter} · 孔距 ${layout.pitch}mm · ${layout.pattern === 'double' ? '双排交错' : '单排'}`;
  svg.appendChild(txt2);
  return svg as unknown as HTMLElement;
}

/** 键值描述行 */
export function kvRow(k: string, v: string, accent?: string): HTMLElement {
  return h('div', { class: 'kv-row' },
    h('span', { class: 'kv-k', text: k }),
    h('span', { class: 'kv-v', style: accent ? { color: accent } : undefined, text: v }),
  );
}
