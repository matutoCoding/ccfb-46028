// ============================================================
// 极简 DOM 构建工具与通用控件（无框架）
// ============================================================
import type { ConditionCode } from '../core/types';
import { CONDITION_META } from '../core/physics';

export type Attrs = Record<string, unknown>;
export type ElChild = Node | string | null | undefined | false;

/** 创建元素：el('div.cls#id', {onClick}, children)；第二参数也可直接传子节点 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K | string,
  attrsOrChild?: Attrs | ElChild,
  ...rest: ElChild[]
): HTMLElementTagNameMap[K] {
  const tagName = tag.split(/[.#]/)[0] as K;
  const node = document.createElement(tagName);
  if (tag.includes('#')) {
    const id = tag.split('#')[1].split('.')[0];
    node.id = id;
  }
  if (tag.includes('.')) {
    // 标签选择器里的 .cls 是类分隔，DOM className 用空格连接
    node.className = tag.split('.').slice(1).join(' ');
  }
  let attrs: Attrs | null = null;
  const children: ElChild[] = [];
  if (attrsOrChild !== undefined) {
    const isPlainObj =
      attrsOrChild !== null &&
      typeof attrsOrChild === 'object' &&
      !(attrsOrChild instanceof Node) &&
      !Array.isArray(attrsOrChild);
    if (isPlainObj) {
      attrs = attrsOrChild as Attrs;
      children.push(...rest);
    } else {
      children.push(attrsOrChild as ElChild, ...rest);
    }
  } else {
    children.push(...rest);
  }
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === 'class') node.className = String(val);
      else if (key === 'style' && typeof val === 'object') Object.assign(node.style, val as CSSStyleDeclaration);
      else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val as EventListener);
      } else if (key === 'dataset' && typeof val === 'object') {
        Object.assign(node.dataset, val);
      } else if (key === 'html') node.innerHTML = String(val);
      else node.setAttribute(key, String(val === true ? '' : val));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string') {
      // 我们自己生成的图标/SVG 片段以 < 开头，按 HTML 注入；普通文案走文本节点
      if (/^\s*</.test(child)) node.insertAdjacentHTML('beforeend', child);
      else node.appendChild(document.createTextNode(child));
    } else {
      node.appendChild(child);
    }
  }
  return node as HTMLElementTagNameMap[K];
}

export function clear(node: HTMLElement): void {
  node.innerHTML = '';
}

export function mount(node: HTMLElement, ...children: Array<Node | string>): void {
  clear(node);
  for (const c of children) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
}

export interface SliderOptions {
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  label: string;
  onChange: (v: number) => void;
  /** 显示格式化 */
  format?: (v: number) => string;
  accent?: string;
  disabled?: boolean;
}

export interface SliderHandle extends HTMLElement {
  setValue: (v: number) => void;
}

export function slider(o: SliderOptions): SliderHandle {
  const valueLabel = el('span.slider-value', o.format ? o.format(o.value) : `${o.value}${o.unit ?? ''}`);
  const input = el('input', {
    type: 'range',
    min: o.min,
    max: o.max,
    step: o.step,
    value: o.value,
    disabled: o.disabled,
    style: { ['--accent' as string]: o.accent ?? '#38bdf8' },
    onInput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      apply(v);
      o.onChange(v);
    },
  }) as HTMLInputElement;
  const apply = (v: number) => {
    valueLabel.textContent = o.format ? o.format(v) : `${v}${o.unit ?? ''}`;
    const pct = ((v - o.min) / (o.max - o.min)) * 100;
    input.style.setProperty('--fill', `${pct}%`);
  };
  apply(o.value);
  const row = el(
    'label.slider-row',
    null,
    el('span.slider-label', o.label),
    valueLabel,
    input,
  ) as SliderHandle;
  row.setValue = (v: number) => {
    input.value = String(v);
    apply(v);
  };
  return row;
}

export interface SelectOption {
  value: string;
  label: string;
}

export function select(
  label: string,
  options: SelectOption[],
  value: string,
  onChange: (v: string) => void,
): HTMLElement {
  const sel = el(
    'select.ctrl-select',
    {
      onChange: (e: Event) => onChange((e.target as HTMLSelectElement).value),
    },
    ...options.map((o) => el('option', { value: o.value, selected: o.value === value }, o.label)),
  ) as HTMLSelectElement;
  if (!options.some((o) => o.value === value)) sel.value = value;
  return el('label.field-row', null, el('span.field-label', label), sel);
}

export function textInput(
  label: string,
  value: string | number,
  onCommit: (v: string) => void,
  opts: { type?: string; step?: string; min?: string; max?: string } = {},
): HTMLElement {
  const input = el('input.ctrl-input', {
    type: opts.type ?? 'text',
    value: String(value),
    step: opts.step,
    min: opts.min,
    max: opts.max,
    onChange: (e: Event) => onCommit((e.target as HTMLInputElement).value),
  }) as HTMLInputElement;
  return el('label.field-row', null, el('span.field-label', label), input);
}

export function numberInput(
  label: string,
  value: number,
  onCommit: (v: number) => void,
  opts: { min?: number; max?: number; step?: number; unit?: string } = {},
): HTMLElement {
  const input = el('input.ctrl-input', {
    type: 'number',
    value: String(value),
    min: opts.min,
    max: opts.max,
    step: opts.step ?? 'any',
    onChange: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v)) onCommit(v);
    },
  }) as HTMLInputElement;
  return el(
    'label.field-row',
    null,
    el('span.field-label', label + (opts.unit ? ` (${opts.unit})` : '')),
    input,
  );
}

export function button(label: string, onClick: () => void, variant: string = 'ghost', icon?: string): HTMLButtonElement {
  const classes = ['btn'];
  for (const token of variant.split(/\s+/).filter(Boolean)) {
    classes.push(token.startsWith('btn-') ? token : `btn-${token}`);
  }
  return el(
    'button',
    { class: classes.join(' '), type: 'button', onClick },
    icon ? el('span.btn-icon', { html: icon }) : null,
    label,
  ) as HTMLButtonElement;
}

export function conditionBadge(code: ConditionCode, size: 'sm' | 'lg' = 'sm'): HTMLElement {
  const meta = CONDITION_META[code];
  return el(
    `span.badge.badge-${code}${size === 'lg' ? ' badge-lg' : ''}`,
    { style: { color: meta.color, background: meta.bg, borderColor: meta.color + '55' } },
    el('span.badge-dot', { style: { background: meta.color } }),
    meta.label,
  );
}

export function card(title: string | HTMLElement, ...children: Array<Node | string | null | undefined | false>): HTMLElement {
  const head = typeof title === 'string' ? el('h3.card-title', title) : title;
  return el('section.card', null, head, ...children);
}

export function statCard(label: string, value: string, sub?: string, color = '#e2e8f0'): HTMLElement {
  return el(
    'div.stat-card',
    null,
    el('div.stat-label', label),
    el('div.stat-value', { style: { color } }, value),
    sub ? el('div.stat-sub', sub) : null,
  );
}

let toastTimer: number | null = null;
export function toast(message: string, kind: 'info' | 'ok' | 'err' = 'info'): void {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = el('div#toast-host');
    document.body.appendChild(host);
  }
  const t = el(`div.toast.toast-${kind}`, message);
  host.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 2600);
}

export function fmt(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits);
}

/** 简单 SVG 图标（stroke=currentColor） */
export function icon(name: string, size = 18): string {
  const paths: Record<string, string> = {
    burner: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>',
    gas: '<path d="M12 2c3 4 6 7 6 11a6 6 0 1 1-12 0c0-4 3-7 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>',
    ports: '<circle cx="6" cy="6" r="1.6"/><circle cx="12" cy="6" r="1.6"/><circle cx="18" cy="6" r="1.6"/><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/><circle cx="6" cy="18" r="1.6"/><circle cx="12" cy="18" r="1.6"/><circle cx="18" cy="18" r="1.6"/>',
    flame: '<path d="M12 3c1 4-3 5-3 9a3 3 0 0 0 6 0c0-1.5-.8-2.5-1.5-3.5C14.5 11 17 13 17 16a5 5 0 0 1-10 0c0-5 5-7 5-13z"/>',
    heat: '<path d="M12 3v18M8 7c0 2 4 2 4 4s-4 2-4 4M16 7c0 2-4 2-4 4s4 2 4 4"/>',
    records: '<path d="M5 4h14v16l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/>',
    upload: '<path d="M12 16V4m0 0L7 9m5-5l5 5M4 20h16"/>',
    compare: '<path d="M12 3v18M4 7h6v10H4zM14 7h6v10h-6z"/>',
    download: '<path d="M12 4v12m0 0l-5-5m5 5l5-5M4 20h16"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
    wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
    gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 14l4-4"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  const body = paths[name] ?? paths.flame;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
