// ============================================================
// 应用入口：启动播种 IndexedDB → 构建外壳 → hash 路由六个页面。
// ============================================================
import './styles.css';
import { store } from './state';
import { seedDatabaseIfNeeded } from './data/seed-db';
import { el, icon } from './ui/dom';
import { mountBurnersPage } from './ui/pages/burners';
import { mountGasPage } from './ui/pages/gas';
import { mountPortsPage } from './ui/pages/ports';
import { mountSimPage } from './ui/pages/simulate';
import { mountHeatPage } from './ui/pages/heat';
import { mountRecordsPage } from './ui/pages/records';

interface RouteDef {
  hash: string;
  path: string;
  label: string;
  icon: string;
  mount: (root: HTMLElement) => () => void;
}

// 导航顺序按业务流程：炉头 → 气源 → 火孔布置 → 火焰仿真 → 锅底受热 → 试验记录
const ROUTES: RouteDef[] = [
  { hash: '#/burners', path: 'burners', label: '炉头', icon: 'burner', mount: mountBurnersPage },
  { hash: '#/gas', path: 'gas', label: '气源', icon: 'gas', mount: mountGasPage },
  { hash: '#/ports', path: 'ports', label: '火孔布置', icon: 'ports', mount: mountPortsPage },
  { hash: '#/sim', path: 'sim', label: '火焰仿真', icon: 'flame', mount: mountSimPage },
  { hash: '#/heat', path: 'heat', label: '锅底受热', icon: 'heat', mount: mountHeatPage },
  { hash: '#/records', path: 'records', label: '试验记录', icon: 'records', mount: mountRecordsPage },
];

const DEFAULT_HASH = '#/sim';

function bootMask(): { remove: () => void; setText: (t: string) => void } {
  const mask = el('div.boot-mask',
    el('div.boot-box',
      el('div.brand-mark', { html: icon('flame', 30) }),
      el('h2', '焰测实验室'),
      el('p', { id: 'boot-text' }, '正在初始化本地试验数据库…'),
      el('div.boot-bar', el('i')),
    ),
  );
  document.body.appendChild(mask);
  return {
    setText: (t: string) => {
      const n = mask.querySelector('#boot-text');
      if (n) n.textContent = t;
    },
    remove: () => {
      mask.style.opacity = '0';
      setTimeout(() => mask.remove(), 420);
    },
  };
}

async function main(): Promise<void> {
  const boot = bootMask();
  try {
    await seedDatabaseIfNeeded((msg) => boot.setText(msg));
    boot.setText('加载炉头 / 气源 / 试验记录…');
    await store.init();
  } catch (err) {
    console.error(err);
    boot.setText('数据库初始化异常，仍可使用仿真（记录功能受限）');
    await new Promise((r) => setTimeout(r, 800));
  }

  const app = document.getElementById('app')!;
  app.innerHTML = '';

  // ---- 侧边导航 ----
  const nav = el('nav.nav');
  const navItems = new Map<string, HTMLAnchorElement>();
  for (const r of ROUTES) {
    const item = el('a.nav-item', { href: r.hash, dataset: { route: r.path } },
      el('span', { html: icon(r.icon, 18) }),
      el('span', r.label),
      r.path === 'records' ? el('span.nav-tag', String(store.records.length)) : null,
    ) as HTMLAnchorElement;
    navItems.set(r.path, item);
    nav.appendChild(item);
  }

  const dbStatus = el('div.sidebar-foot',
    el('div.db-status', el('span.db-dot'), el('span', 'IndexedDB 已连接')),
    el('div', { style: { lineHeight: 1.7 } },
      el('div', null, `炉头 ${store.burners.length} · 气源 ${store.gases.length}`),
      el('div', null, `试验记录 ${store.records.length} 组`),
      el('div', { style: { marginTop: '6px', opacity: 0.75 } }, 'TypeScript · WebGPU · WGSL'),
    ),
  );

  const sidebar = el('aside.sidebar',
    el('div.brand',
      el('div.brand-mark', { html: icon('flame', 22) }),
      el('div.brand-text', el('b', '焰测实验室'), el('span', 'Gas Flame Lab · 火焰仿真检测')),
    ),
    nav,
    dbStatus,
  );

  const pageHost = el('main.page', { id: 'page-host' });
  const crumbs = el('span.crumbs', '燃气灶火焰形态仿真与检测系统');
  const topbar = el('header.topbar',
    el('h1', { id: 'top-title' }, '火焰仿真'),
    crumbs,
    el('div.topbar-right',
      el('span.renderer-tag.renderer-webgpu', { id: 'global-model-tag', style: { cursor: 'default' } }, '确定性模型 v1.0'),
    ),
  );
  const mainCol = el('div.main', topbar, pageHost);
  app.appendChild(el('div.app-shell', sidebar, mainCol));

  let cleanup: (() => void) | null = null;

  function currentRoute(): RouteDef {
    const h = location.hash || DEFAULT_HASH;
    return ROUTES.find((r) => r.hash === h) ?? ROUTES.find((r) => r.hash === DEFAULT_HASH)!;
  }

  function route(): void {
    const r = currentRoute();
    if (!location.hash) history.replaceState(null, '', r.hash);
    for (const [path, item] of navItems) item.classList.toggle('active', path === r.path);
    (topbar.querySelector('#top-title') as HTMLElement).textContent = r.label;
    crumbs.textContent = `燃气灶火焰形态仿真与检测系统 / ${r.label}`;
    if (cleanup) {
      try { cleanup(); } catch (e) { console.error('页面清理异常', e); }
      cleanup = null;
    }
    pageHost.innerHTML = '';
    try {
      cleanup = r.mount(pageHost);
    } catch (err) {
      console.error(err);
      pageHost.appendChild(el('div.card', { style: { color: 'var(--danger)' } },
        `页面加载失败：${(err as Error).message}`, el('p.tiny.muted', '请查看控制台；可尝试刷新或使用支持 WebGPU 的最新 Chrome/Edge。')));
    }
    window.scrollTo({ top: 0 });
  }

  window.addEventListener('hashchange', route);
  route();
  boot.remove();
}

main().catch((err) => {
  console.error('启动失败', err);
  const bootText = document.getElementById('boot-text');
  if (bootText) bootText.textContent = '启动失败：' + (err as Error).message;
});
