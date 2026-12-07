/** 火孔布置页面：孔径、孔距、倾角可改，俯视图实时联动 */
import { getState } from '../store';
import { h, clear, labelRow, numInput, slider, toast } from '../dom';
import { getParams, initSessionFor, onSessionChange, updateRing } from '../session';
import { ringPortCount, ringArea } from '../physics';
import type { BurnerRing } from '../types';

export function renderLayoutPage(root: HTMLElement): void {
  const s = getState();
  if (!getParams()) initSessionFor(s.selectedBurnerId, s.selectedGasId);
  clear(root);

  const wrap = h('div', { class: 'layout-wrap' });
  const draw = (): void => {
    clear(wrap);
    const params = getParams();
    if (!params) return;
    const burner = s.burners.find((b) => b.id === params.burnerId);
    if (!burner) return;

    const editors = h('div', { class: 'card editor-card' },
      h('h2', {}, '火孔布置'),
      h('p', { class: 'muted' }, `${burner.name} · 修改直接驱动右侧俯视图与后续仿真`),
      ...params.layout.rings.map((ring) => ringEditor(ring, draw)),
      h('div', { class: 'info-box' },
        h('strong', {}, '几何约束提示'),
        h('ul', {},
          h('li', {}, '孔距 < 1.8 倍孔径时孔间距离过近，火焰易合并'),
          h('li', {}, '孔径越大，相同流量下出口流速越低，越偏向回火/黄焰'),
          h('li', {}, '外倾角过大将使火焰冲刷锅壁，建议 ≤ 20°'),
        ),
      ),
    );

    const view = h('div', { class: 'card visual-card' },
      h('h2', {}, '火孔俯视图'),
      topViewSvg(params.layout.rings, burner.outerDiameter),
      summaryTable(params.layout.rings),
    );

    wrap.append(editors, view);
  };
  root.append(wrap);
  draw();
  onSessionChange(draw);
}

function ringEditor(ring: BurnerRing, redraw: () => void): HTMLElement {
  const patch = (p: Partial<BurnerRing>) => {
    updateRing(ring.id, p);
    redraw();
  };
  const count = ringPortCount(ring);
  return h('div', { class: `ring-card ${ring.enabled ? '' : 'disabled'}` },
    h('div', { class: 'ring-head' },
      h('strong', {}, ring.name),
      (() => {
        const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
        cb.checked = ring.enabled;
        cb.addEventListener('change', () => patch({ enabled: cb.checked }));
        return h('label', { class: 'switch' }, '启用', cb);
      })(),
    ),
    h('div', { class: 'grid-2' },
      labelRow('孔径 (mm)', numInput(ring.portDiameter, 0.05, 0.4, 4, (v) => patch({ portDiameter: v }))),
      labelRow('孔间距 (mm)', numInput(ring.portSpacing, 0.1, 1.5, 30, (v) => patch({ portSpacing: v, portCount: 0 }))),
      labelRow('倾角 (°)', numInput(ring.tilt, 1, -30, 60, (v) => patch({ tilt: v }))),
      labelRow('环半径 (mm)', numInput(ring.radius, 0.5, 4, 120, (v) => patch({ radius: v }))),
      labelRow('手动孔数（0=自动）', numInput(ring.portCount, 1, 0, 200, (v) => patch({ portCount: Math.round(v) }))),
      h('div', { class: 'field-row stat' },
        h('span', { class: 'field-label' }, '实时核算'),
        h('div', { class: 'stat-box' },
          h('div', {}, `实际孔数：${count}`),
          h('div', {}, `总截面积：${ringArea(ring).toFixed(1)} mm²`),
          h('div', {}, `孔间净距：${Math.max(0, ring.portSpacing - ring.portDiameter).toFixed(2)} mm`),
        ),
      ),
    ),
    (() => {
      const spacingSlider = slider(ring.portSpacing, 1.5, 1.5, 30, (v) => patch({ portSpacing: v, portCount: 0 }));
      return labelRow('孔距快速调节', spacingSlider);
    })(),
  );
}

function topViewSvg(rings: BurnerRing[], outerDiameter: number): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const size = 360;
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('class', 'top-view');
  const c = size / 2;
  const maxR = outerDiameter / 2 + 14;
  const scale = (size / 2 - 16) / maxR;

  const circle = (r: number, stroke: string, width = 1, dash = '') => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    el.setAttribute('cx', String(c));
    el.setAttribute('cy', String(c));
    el.setAttribute('r', String(r * scale));
    el.setAttribute('fill', 'none');
    el.setAttribute('stroke', stroke);
    el.setAttribute('stroke-width', String(width));
    if (dash) el.setAttribute('stroke-dasharray', dash);
    svg.append(el);
  };
  circle(outerDiameter / 2, '#4a5160', 2);

  for (const ring of rings) {
    if (!ring.enabled) continue;
    circle(ring.radius, '#3d6fb4', 1.2, '4 3');
    const n = ringPortCount(ring);
    const pr = Math.max(1.6, ring.portDiameter * scale * 0.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', String(c + Math.cos(a) * ring.radius * scale));
      dot.setAttribute('cy', String(c + Math.sin(a) * ring.radius * scale));
      dot.setAttribute('r', String(pr));
      dot.setAttribute('fill', ring.tilt > 0 ? '#6fb1ff' : '#9ad0ff');
      dot.setAttribute('stroke', '#0e1626');
      dot.setAttribute('stroke-width', '0.6');
      svg.append(dot);
    }
  }
  const center = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  center.setAttribute('cx', String(c));
  center.setAttribute('cy', String(c));
  center.setAttribute('r', '3');
  center.setAttribute('fill', '#8893a5');
  svg.append(center);
  return svg;
}

function summaryTable(rings: BurnerRing[]): HTMLElement {
  return h('table', { class: 'data-table' },
    h('thead', {}, h('tr', {},
      h('th', {}, '环'), h('th', {}, '孔数'), h('th', {}, '孔径'), h('th', {}, '孔距'), h('th', {}, '倾角'), h('th', {}, '面积 mm²'),
    )),
    h('tbody', {},
      ...rings.map((r) =>
        h('tr', { class: r.enabled ? '' : 'row-disabled' },
          h('td', {}, r.name),
          h('td', {}, String(ringPortCount(r))),
          h('td', {}, `${r.portDiameter.toFixed(2)}`),
          h('td', {}, `${r.portSpacing.toFixed(1)}`),
          h('td', {}, `${r.tilt}°`),
          h('td', {}, ringArea(r).toFixed(1)),
        ),
      ),
    ),
  );
}

export function layoutHint(): void {
  toast('火孔布置已更新，可进入仿真查看火焰形态', 'ok');
}
