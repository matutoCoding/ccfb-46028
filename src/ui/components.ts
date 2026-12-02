// 通用 UI 组件：滑块、选择器、卡片、徽章、按钮、模态、Toast
import { h, icon, type Child } from './dom';
import { REGIME_META, type Regime } from '../core/types';

export function btn(
  label: string,
  onClick: (e: MouseEvent) => void,
  opts: { variant?: 'primary' | 'ghost' | 'danger' | 'subtle'; size?: 'sm' | 'md'; icon?: string; disabled?: boolean; title?: string; block?: boolean } = {},
): HTMLButtonElement {
  const b = h(
    'button',
    {
      class: `btn btn-${opts.variant ?? 'ghost'} ${opts.size === 'sm' ? 'btn-sm' : ''} ${opts.block ? 'btn-block' : ''}`,
      onClick,
      disabled: opts.disabled,
      title: opts.title,
      type: 'button',
    },
    opts.icon ? icon(opts.icon, opts.size === 'sm' ? 15 : 17) : null,
    h('span', {}, label),
  );
  return b;
}

export function iconBtn(
  name: string,
  onClick: (e: MouseEvent) => void,
  opts: { active?: boolean; title?: string; size?: number; danger?: boolean } = {},
): HTMLButtonElement {
  return h(
    'button',
    {
      class: `icon-btn ${opts.active ? 'is-active' : ''} ${opts.danger ? 'is-danger' : ''}`,
      onClick,
      title: opts.title ?? name,
      type: 'button',
      'aria-label': opts.title ?? name,
    },
    icon(name, opts.size ?? 18),
  );
}

export function card(title: string | null, ...body: Child[]): HTMLElement {
  const head = title
    ? h('div', { class: 'card-head' }, h('h3', {}, title))
    : null;
  return h('section', { class: 'card' }, head, h('div', { class: 'card-body' }, ...body));
}

export function regimeBadge(regime: Regime, size: 'sm' | 'md' = 'md'): HTMLElement {
  const meta = REGIME_META[regime];
  return h(
    'span',
    { class: `regime-badge regime-${regime} ${size === 'sm' ? 'regime-badge-sm' : ''}`, style: { '--rc': meta.color } },
    h('span', { class: 'regime-dot' }),
    meta.label,
  );
}

export interface SliderOpts {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  digits?: number;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
  hint?: string;
  accent?: string;
  format?: (v: number) => string;
}

export interface SliderField {
  root: HTMLElement;
  input: HTMLInputElement;
  valueEl: HTMLElement;
  setValue: (v: number) => void;
}

export function sliderField(o: SliderOpts): SliderField {
  const digits = o.digits ?? (o.step < 0.1 ? 2 : o.step < 1 ? 1 : 0);
  const format = o.format ?? ((v: number) => `${v.toFixed(digits)}${o.unit ? ' ' + o.unit : ''}`);
  const valueEl = h('span', { class: 'slider-value' }, format(o.value));
  const pct = ((o.value - o.min) / (o.max - o.min)) * 100;
  const input = h('input', {
    type: 'range',
    min: o.min,
    max: o.max,
    step: o.step,
    value: o.value,
    style: { '--fill': `${pct}%`, ...(o.accent ? { '--accent': o.accent } : {}) } as Record<string, string>,
    onInput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      valueEl.textContent = format(v);
      const p = ((v - o.min) / (o.max - o.min)) * 100;
      (e.target as HTMLInputElement).style.setProperty('--fill', `${p}%`);
      o.onChange(v);
    },
    onChange: (e: Event) => o.onCommit?.(Number((e.target as HTMLInputElement).value)),
  }) as HTMLInputElement;
  const root = h(
    'div',
    { class: 'field slider-field' },
    h('div', { class: 'field-label-row' }, h('label', {}, o.label), valueEl),
    input,
    o.hint ? h('div', { class: 'field-hint' }, o.hint) : null,
  );
  return {
    root,
    input,
    valueEl,
    setValue(v: number) {
      input.value = String(v);
      valueEl.textContent = format(v);
      input.style.setProperty('--fill', `${((v - o.min) / (o.max - o.min)) * 100}%`);
    },
  };
}

export interface SelectOption {
  value: string;
  label: string;
}

export function selectField(
  label: string,
  options: SelectOption[],
  value: string,
  onChange: (v: string) => void,
  hint?: string,
): HTMLElement {
  const sel = h(
    'select',
    {
      class: 'select',
      onChange: (e: Event) => onChange((e.target as HTMLSelectElement).value),
    },
    ...options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)),
  ) as HTMLSelectElement;
  sel.value = value;
  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label' }, label),
    sel,
    hint ? h('div', { class: 'field-hint' }, hint) : null,
  );
}

export function numberField(
  label: string,
  value: number,
  onChange: (v: number) => void,
  opts: { min?: number; max?: number; step?: number; unit?: string; digits?: number } = {},
): HTMLElement {
  const digits = opts.digits ?? 2;
  const input = h('input', {
    type: 'number',
    class: 'input',
    value: value.toFixed(digits),
    min: opts.min,
    max: opts.max,
    step: opts.step ?? 0.1,
    onInput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v)) onChange(v);
    },
  }) as HTMLInputElement;
  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label' }, label + (opts.unit ? ` (${opts.unit})` : '')),
    input,
  );
}

export function textField(label: string, value: string, onChange: (v: string) => void, placeholder = ''): HTMLElement {
  const input = h('input', {
    type: 'text',
    class: 'input',
    value,
    placeholder,
    onInput: (e: Event) => onChange((e.target as HTMLInputElement).value),
  }) as HTMLInputElement;
  return h('div', { class: 'field' }, h('label', { class: 'field-label' }, label), input);
}

export function segmented<T extends string>(
  options: { value: T; label: string; icon?: string }[],
  value: T,
  onChange: (v: T) => void,
): HTMLElement {
  return h(
    'div',
    { class: 'segmented', role: 'tablist' },
    ...options.map((o) =>
      h(
        'button',
        {
          class: `seg-btn ${o.value === value ? 'is-active' : ''}`,
          type: 'button',
          onClick: () => onChange(o.value),
        },
        o.icon ? icon(o.icon, 15) : null,
        h('span', {}, o.label),
      ),
    ),
  );
}

export function statCard(label: string, value: string, unit = '', tone: 'default' | 'accent' | 'warn' | 'good' | 'bad' = 'default', sub = ''): HTMLElement {
  return h(
    'div',
    { class: `stat-card stat-${tone}` },
    h('div', { class: 'stat-label' }, label),
    h('div', { class: 'stat-value' }, value, unit ? h('span', { class: 'stat-unit' }, unit) : null),
    sub ? h('div', { class: 'stat-sub' }, sub) : null,
  );
}

export function riskBar(label: string, risk: number, tone: 'flash' | 'lift' | 'yellow', detail: string): HTMLElement {
  const pct = Math.round(Math.min(1, risk) * 100);
  return h(
    'div',
    { class: `risk-row risk-${tone}` },
    h('div', { class: 'risk-head' }, h('span', {}, label), h('span', { class: 'risk-detail' }, detail)),
    h('div', { class: 'risk-track' }, h('div', { class: 'risk-fill', style: { width: `${pct}%` } })),
  );
}

// ---------------- Toast ----------------
let toastHost: HTMLElement | null = null;
function getToastHost(): HTMLElement {
  if (!toastHost) {
    toastHost = h('div', { class: 'toast-host' });
    document.body.appendChild(toastHost);
  }
  return toastHost;
}

export function toast(message: string, type: 'info' | 'success' | 'error' = 'info', timeout = 2600): void {
  const t = h('div', { class: `toast toast-${type}` }, icon(type === 'success' ? 'check' : type === 'error' ? 'warning' : 'flame', 16), h('span', {}, message));
  getToastHost().appendChild(t);
  requestAnimationFrame(() => t.classList.add('is-show'));
  setTimeout(() => {
    t.classList.remove('is-show');
    setTimeout(() => t.remove(), 300);
  }, timeout);
}

// ---------------- Modal ----------------
export interface ModalHandle {
  close: () => void;
  body: HTMLElement;
}

export function openModal(title: string, content: Child | HTMLElement, actions: { label: string; variant?: 'primary' | 'ghost' | 'danger'; onClick?: (m: ModalHandle) => void }[] = []): ModalHandle {
  const overlay = h('div', { class: 'modal-overlay' });
  const modal = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
  const body = h('div', { class: 'modal-body' });
  if (content instanceof Node) body.appendChild(content);
  else if (content) body.appendChild(document.createTextNode(String(content)));
  const handle: ModalHandle = {
    body,
    close() {
      overlay.classList.remove('is-show');
      setTimeout(() => overlay.remove(), 200);
      document.removeEventListener('keydown', onKey);
    },
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') handle.close();
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) handle.close();
  });
  const foot = h(
    'div',
    { class: 'modal-foot' },
    ...actions.map((a) =>
      btn(a.label, () => {
        a.onClick?.(handle);
        if (!a.onClick) handle.close();
      }, { variant: a.variant ?? 'ghost' }),
    ),
  );
  modal.appendChild(
    h('div', { class: 'modal-head' }, h('h3', {}, title), iconBtn('close', () => handle.close(), { title: '关闭' })),
  );
  modal.appendChild(body);
  if (actions.length) modal.appendChild(foot);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('is-show'));
  return handle;
}

/** 简单输入对话框，返回 Promise<string|null> */
export function promptModal(title: string, label: string, initial = '', placeholder = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const input = h('input', { class: 'input', type: 'text', value: initial, placeholder, autofocus: true }) as HTMLInputElement;
    const m = openModal(
      title,
      h('div', { class: 'field' }, h('label', { class: 'field-label' }, label), input),
      [
        { label: '取消', onClick: (hd) => { hd.close(); resolve(null); } },
        {
          label: '确定',
          variant: 'primary',
          onClick: (hd) => {
            const v = input.value.trim();
            if (!v) {
              input.classList.add('input-error');
              return;
            }
            hd.close();
            resolve(v);
          },
        },
      ],
    );
    setTimeout(() => input.focus(), 50);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const okBtn = m.body.parentElement?.querySelector('.btn-primary') as HTMLButtonElement | null;
        okBtn?.click();
      }
    });
  });
}
