// 共享 UI 组件
import { conditionLabel, h } from './util';
import type { FlameCondition } from './types';

export function card(title: string, ...children: Node[]): HTMLElement {
  return h('section', { className: 'card' }, h('h3', { text: title }), ...children);
}

export function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  return h(
    'label',
    { className: 'field' },
    h('span', { className: 'field-label', text: label }),
    input,
    hint ? h('small', { className: 'field-hint', text: hint }) : ('' as unknown as Text),
  );
}

export function numberInput(value: number, step = 0.01, min?: number, max?: number): HTMLInputElement {
  const el = h('input', { type: 'number', step: String(step), value: String(value) }) as HTMLInputElement;
  if (min !== undefined) el.min = String(min);
  if (max !== undefined) el.max = String(max);
  return el;
}

export function textInput(value: string): HTMLInputElement {
  return h('input', { type: 'text', value }) as HTMLInputElement;
}

export function select(options: { value: string; label: string }[], value: string): HTMLSelectElement {
  const el = h('select', {}) as HTMLSelectElement;
  for (const o of options) {
    el.appendChild(h('option', { value: o.value, text: o.label, selected: o.value === value }));
  }
  return el;
}

export function btn(label: string, variant: 'primary' | 'danger' | 'ghost' = 'ghost'): HTMLButtonElement {
  return h('button', { className: `btn btn-${variant}`, text: label }) as HTMLButtonElement;
}

const COND_CLASS: Record<FlameCondition, string> = {
  normal: 'badge-normal',
  yellow: 'badge-yellow',
  liftoff: 'badge-liftoff',
  flashback: 'badge-flashback',
};

export function conditionBadge(c: FlameCondition): HTMLElement {
  return h('span', { className: `badge ${COND_CLASS[c]}`, text: conditionLabel(c) });
}

export function emptyHint(text: string): HTMLElement {
  return h('div', { className: 'empty-hint', text });
}

export function toast(msg: string, kind: 'ok' | 'err' = 'ok'): void {
  const el = h('div', { className: `toast toast-${kind}`, text: msg });
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 2600);
}

export function table(headers: string[], rows: (string | Node)[][]): HTMLElement {
  const thead = h('thead', {}, h('tr', {}, ...headers.map((x) => h('th', { text: x }))));
  const tbody = h(
    'tbody',
    {},
    ...rows.map((r) =>
      h(
        'tr',
        {},
        ...r.map((cell) =>
          typeof cell === 'string' ? h('td', { text: cell }) : h('td', {}, cell),
        ),
      ),
    ),
  );
  return h('table', { className: 'data-table' }, thead, tbody);
}
