// ============================================================
// 极简 DOM 构建与 UI 基础组件（无框架）
// ============================================================

export interface ElProps {
  class?: string;
  id?: string;
  text?: string;
  html?: string;
  style?: string | Record<string, string>;
  attrs?: Record<string, string | number | boolean | undefined | null>;
  on?: Record<string, EventListenerOrEventListenerObject>;
  dataset?: Record<string, string | number>;
  title?: string;
  ref?: (el: HTMLElement) => void;
}

type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: ElProps | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    if (props.class) el.className = props.class;
    if (props.id) el.id = props.id;
    if (props.text !== undefined) el.textContent = props.text;
    if (props.html !== undefined) el.innerHTML = props.html;
    if (props.title) el.title = props.title;
    if (props.style) {
      if (typeof props.style === 'string') el.setAttribute('style', props.style);
      else {
        for (const [k, val] of Object.entries(props.style)) {
          if (k.includes('-')) el.style.setProperty(k, val);
          else (el.style as unknown as Record<string, string>)[k] = val;
        }
      }
    }    if (props.attrs) {
      for (const [k, v] of Object.entries(props.attrs)) {
        if (v === undefined || v === null || v === false) continue;
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    if (props.dataset) {
      for (const [k, v] of Object.entries(props.dataset)) el.dataset[k] = String(v);
    }
    if (props.on) {
      for (const [ev, fn] of Object.entries(props.on)) el.addEventListener(ev, fn);
    }
    props.ref?.(el);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

export function clearEl(el: HTMLElement): void {
  el.innerHTML = '';
}

/** 卡片面板 */
export function card(title: string | null, opts: { class?: string; actions?: Node[]; subtitle?: string } = {}): {
  el: HTMLElement;
  body: HTMLElement;
  head: HTMLElement;
} {
  const body = h('div', { class: 'card-body' });
  const head = h('div', { class: 'card-head' },
    h('div', { class: 'card-title-wrap' },
      title ? h('h3', { class: 'card-title', text: title }) : null,
      opts.subtitle ? h('div', { class: 'card-sub', text: opts.subtitle }) : null,
    ),
    opts.actions && opts.actions.length ? h('div', { class: 'card-actions' }, ...opts.actions) : null,
  );
  const el = h('section', { class: `card ${opts.class ?? ''}` }, head, body);
  return { el, body, head };
}

export interface SliderOpts {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** 数值格式化 */
  format?: (v: number) => string;
  accent?: string;
  hint?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}

/** 带数值读数的滑块行；返回根元素与更新读数的方法 */
export function sliderRow(o: SliderOpts): { el: HTMLElement; setValue: (v: number) => void; readout: HTMLElement } {
  const fmt = o.format ?? ((v: number) => `${v}${o.unit ?? ''}`);
  const readout = h('span', { class: 'slider-readout', text: fmt(o.value) });
  const input = h('input', {
    class: 'slider',
    attrs: { type: 'range', min: o.min, max: o.max, step: o.step ?? 0.01, value: o.value, disabled: o.disabled },
    on: {
      input: ((e: Event) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        readout.textContent = fmt(v);
        o.onChange(v);
      }) as EventListener,
    },
  }) as HTMLInputElement;
  if (o.accent) input.style.setProperty('--slider-accent', o.accent);

  const el = h('div', { class: 'slider-row' },
    h('div', { class: 'slider-label' },
      h('label', { text: o.label }),
      readout,
    ),
    input,
    o.hint ? h('div', { class: 'slider-hint', text: o.hint }) : null,
  );
  return {
    el,
    readout,
    setValue: (v: number) => {
      input.value = String(v);
      readout.textContent = fmt(v);
    },
  };
}

export function selectRow<T extends string>(
  label: string,
  options: Array<{ value: T; label: string }>,
  value: T,
  onChange: (v: T) => void,
): HTMLElement {
  const sel = h('select', {
    class: 'select',
    on: { change: ((e: Event) => onChange((e.target as HTMLSelectElement).value as T)) as EventListener },
  }, ...options.map((o) => h('option', { attrs: { value: o.value }, text: o.label })));
  // 选中当前值
  sel.value = value;
  return h('div', { class: 'field-row' }, h('label', { class: 'field-label', text: label }), sel);
}

export function numberInput(
  label: string,
  value: number,
  opts: { min?: number; max?: number; step?: number; unit?: string; onChange: (v: number) => void },
): HTMLElement {
  const input = h('input', {
    class: 'number-input',
    attrs: { type: 'number', value: String(value), min: opts.min, max: opts.max, step: opts.step ?? 0.1 },
    on: {
      change: ((e: Event) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        if (Number.isFinite(v)) opts.onChange(v);
      }) as EventListener,
    },
  }) as HTMLInputElement;
  return h('div', { class: 'field-row' },
    h('label', { class: 'field-label', text: label }),
    h('div', { class: 'number-wrap' }, input, opts.unit ? h('span', { class: 'unit', text: opts.unit }) : null),
  );
}

export function button(
  label: string,
  onClick: () => void,
  opts: { variant?: 'primary' | 'ghost' | 'danger' | 'success'; size?: 'sm' | 'md'; icon?: string; disabled?: boolean; title?: string } = {},
): HTMLButtonElement {
  const b = h('button', {
    class: `btn btn-${opts.variant ?? 'ghost'} ${opts.size === 'sm' ? 'btn-sm' : ''}`,
    title: opts.title,
    attrs: { type: 'button', disabled: opts.disabled },
    on: { click: (e) => { e.stopPropagation(); onClick(); } },
  }, opts.icon ? h('span', { class: 'btn-icon', html: ICONS[opts.icon] ?? opts.icon }) : null, label) as HTMLButtonElement;
  return b;
}

export function badge(text: string, color: string, bg: string, border: string): HTMLElement {
  return h('span', {
    class: 'badge',
    style: { color, background: bg, borderColor: border },
    text,
  });
}

// ---------- Toast ----------
let toastContainer: HTMLElement | null = null;
export function toast(message: string, kind: 'info' | 'success' | 'warn' | 'error' = 'info', ms = 2600): void {
  if (!toastContainer) {
    toastContainer = h('div', { class: 'toast-container' });
    document.body.appendChild(toastContainer);
  }
  const t = h('div', { class: `toast toast-${kind}` }, message);
  toastContainer.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

/** 简单内联 SVG 图标（24x24, stroke=currentColor） */
export const ICONS: Record<string, string> = {
  burner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><ellipse cx="12" cy="15" rx="9" ry="3.2"/><ellipse cx="12" cy="15" rx="4.5" ry="1.6"/><path d="M12 11c0-2 1.6-2.6 1.6-4.6A1.6 1.6 0 0 0 12 4.8c-.4 1.2-1.6 1.8-1.6 3.6 0 1.2.8 2.6 1.6 2.6Z"/></svg>',
  gas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h7v4l3 3v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v4h3"/><path d="M9 13h4M9 17h4"/></svg>',
  ports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.4"/><circle cx="12" cy="4.6" r="1.1" fill="currentColor"/><circle cx="12" cy="19.4" r="1.1" fill="currentColor"/><circle cx="4.6" cy="12" r="1.1" fill="currentColor"/><circle cx="19.4" cy="12" r="1.1" fill="currentColor"/></svg>',
  sim: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4-3.2 6-6.4 6-10a6 6 0 0 0-12 0c0 3.6 2 6.8 6 10Z"/><path d="M12 18c1.8-1.4 2.6-3 2.6-4.8A2.6 2.6 0 0 0 12 10.6c0 1.8-.8 3.4-2.6 4.8"/></svg>',
  heat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 3v10"/><path d="M8 7c0 2 4 2.5 4 5s-4 3-4 5"/><path d="M16 7c0 2-4 2.5-4 5s4 3 4 5"/><path d="M5 21h14"/></svg>',
  compare: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/><path d="M7 9l-2 3 2 3M17 9l2 3-2 3"/></svg>',
  records: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path d="M14 3v5h5"/><path d="M8 13h8M8 17h6"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3 3v15H5Z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0 4 4m-4-4-4 4"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5 5L20 6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m0 0 4-4m-4 4-4-4"/><path d="M4 19h16"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/></svg>',
};

export function iconSpan(name: string, cls = 'icon'): HTMLSpanElement {
  return h('span', { class: cls, html: ICONS[name] ?? '' });
}
