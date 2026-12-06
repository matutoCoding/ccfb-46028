/** 极简 DOM 构建 helper, 避免引入框架 */
type Child = Node | string | false | null | undefined;
type Attrs = Record<string, string | number | boolean | EventListenerOrEventListenerObject | undefined>;

export function h(tag: string, attrs: Attrs = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'class') {
      el.className = String(v);
    } else if (k === 'value') {
      (el as HTMLInputElement).value = String(v);
    } else {
      el.setAttribute(k, String(v));
    }
  }
  for (const c of children) {
    if (c === false || c === null || c === undefined) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el: HTMLElement): void {
  el.replaceChildren();
}

export function mount(el: HTMLElement, ...nodes: Child[]): void {
  el.replaceChildren(...nodes.filter((n): n is Node => n !== false && n !== null && n !== undefined).map((n) =>
    n instanceof Node ? n : document.createTextNode(String(n)),
  ));
}

export function toast(message: string, kind: 'ok' | 'err' | '' = '', ms = 2600): void {
  const t = h('div', { class: `toast ${kind}` }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

export function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits);
}

export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('zh-CN');
}

/** 数字输入框(带 range + number 联动) */
export function numberField(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  unit: string,
  onChange: (v: number) => void,
): HTMLElement {
  const valLabel = h('span', { class: 'val' }, `${value}${unit}`);
  const range = h('input', {
    type: 'range', min: String(min), max: String(max), step: String(step), value: String(value),
  }) as HTMLInputElement;
  const num = h('input', {
    type: 'number', min: String(min), max: String(max), step: String(step), value: String(value),
  }) as HTMLInputElement;
  const sync = (raw: string): void => {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    const clamped = Math.min(max, Math.max(min, v));
    range.value = String(clamped);
    num.value = String(clamped);
    valLabel.textContent = `${clamped}${unit}`;
    onChange(clamped);
  };
  range.addEventListener('input', () => sync(range.value));
  num.addEventListener('change', () => sync(num.value));
  return h('div', { class: 'field' },
    h('label', {}, h('span', {}, label), valLabel),
    h('div', { class: 'field-row' }, range, num),
  );
}

export function selectField(
  label: string,
  value: string,
  options: { value: string; text: string }[],
  onChange: (v: string) => void,
): HTMLElement {
  const sel = h('select', {},
    ...options.map((o) => h('option', { value: o.value, ...(o.value === value ? { selected: true } : {}) }, o.text)),
  ) as HTMLSelectElement;
  sel.addEventListener('change', () => onChange(sel.value));
  return h('div', { class: 'field' }, h('label', {}, label), sel);
}

export function textField(label: string, value: string, onChange: (v: string) => void): HTMLElement {
  const input = h('input', { type: 'text', value }) as HTMLInputElement;
  input.addEventListener('input', () => onChange(input.value));
  return h('div', { class: 'field' }, h('label', {}, label), input);
}

export function textAreaField(label: string, value: string, onChange: (v: string) => void): HTMLElement {
  const input = h('textarea', { rows: '3' }, value) as HTMLTextAreaElement;
  input.addEventListener('input', () => onChange(input.value));
  return h('div', { class: 'field' }, h('label', {}, label), input);
}

/** 下载文本文件 */
export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename }) as HTMLAnchorElement;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
