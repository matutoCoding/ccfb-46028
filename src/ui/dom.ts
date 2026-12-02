// 极简 DOM 构建工具与图标
export type Child = Node | string | number | null | undefined | false;

export interface Props {
  class?: string;
  className?: string;
  style?: string | Partial<CSSStyleDeclaration> | Record<string, string>;
  dataset?: Record<string, string | number>;
  attrs?: Record<string, string | number | boolean | undefined>;
  /** onXxx 形式的事件，如 onClick */
  [key: string]: unknown;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function h<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  props?: Props | null,
  ...children: Child[]
): HTMLElementTagNameMap[T] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null || key === 'children') continue;
      if (key === 'class' || key === 'className') {
        el.className = String(val);
      } else if (key === 'style') {
        if (typeof val === 'string') el.setAttribute('style', val);
        else Object.assign(el.style, val as Partial<CSSStyleDeclaration>);
      } else if (key === 'dataset') {        Object.assign(el.dataset, val as Record<string, string>);
      } else if (key === 'attrs') {
        for (const [a, av] of Object.entries(val as Record<string, unknown>)) {
          if (av !== undefined && av !== null && av !== false) el.setAttribute(a, String(av));
        }
      } else if (key.startsWith('on') && typeof val === 'function') {
        const ev = key.slice(2).toLowerCase();
        el.addEventListener(ev, val as EventListener);
      } else if (key === 'html') {
        el.innerHTML = String(val);
      } else {
        // 优先设置属性（value/checked/textContent 等），失败则 setAttribute
        try {
          (el as unknown as Record<string, unknown>)[key] = val;
        } catch {
          el.setAttribute(key, String(val));
        }
      }
    }
  }
  for (const c of children.flat(Infinity) as Child[]) {
    if (c === null || c === undefined || c === false) continue;
    if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
  return el;
}

/** 清空元素 */
export function clearEl(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** SVG 图标（stroke 风格，currentColor） */
const ICON_PATHS: Record<string, string> = {
  flame:
    '<path d="M12 2c1.2 4.5-3.5 6.6-3.5 11a3.5 3.5 0 0 0 7 0c0-1.6-.8-2.6-.8-2.6 2.6 1.8 4.3 5 4.3 8.1a7 7 0 1 1-14 0C5 13 10.5 10 12 2z"/>',
  burner:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  gas:
    '<path d="M9 3h6l-1 5a4 4 0 0 1 3 3.8V21H7v-9.2A4 4 0 0 1 10 8L9 3z"/><path d="M7 14h10"/>',
  holes:
    '<circle cx="6" cy="6" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="6" r="1.6" fill="currentColor" stroke="none"/><circle cx="18" cy="6" r="1.6" fill="currentColor" stroke="none"/><circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="6" cy="18" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="18" r="1.6" fill="currentColor" stroke="none"/><circle cx="18" cy="18" r="1.6" fill="currentColor" stroke="none"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  heat:
    '<path d="M10 13.5V5a2 2 0 1 1 4 0v8.5a4.5 4.5 0 1 1-4 0z"/><path d="M12 9v6"/>',
  records:
    '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  upload: '<path d="M12 16V4m0 0L7 9m5-5l5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  camera:
    '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  download: '<path d="M12 4v12m0 0l-5-5m5 5l5-5"/><path d="M4 20h16"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m-8 0l1 13h8l1-13"/>',
  compare: '<path d="M12 3v18"/><path d="M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-3-6.7M21 3v5h-5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  warning: '<path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 10v4"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8"/>',
  gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 14l4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/>',
  chart: '<path d="M4 20V4"/><path d="M4 20h17"/><path d="M8 16v-5M13 16V8M18 16v-8"/>',
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  scale: '<path d="M12 3v18M5 7h14M5 7l-3 6a3 3 0 0 0 6 0L5 7zm14 0l-3 6a3 3 0 0 0 6 0l-3-6z"/>',
};

export function icon(name: keyof typeof ICON_PATHS | string, size = 18): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.classList.add('icon');
  svg.innerHTML = ICON_PATHS[name] ?? ICON_PATHS.flame;
  return svg;
}

/** 数字格式化 */
export function fmt(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}
