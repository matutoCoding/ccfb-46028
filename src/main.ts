// ============================================================
// 应用入口：构建外壳（侧边导航 + 顶栏）、哈希路由、首次种子入库
// ============================================================
import './styles.css';
import { h, iconSpan } from './ui/dom';
import { parseHash, NAV_ITEMS, type RouteId } from './ui/router';
import { WorkspaceStore } from './core/store';
import { SimEngine } from './core/engine';
import { db } from './core/db';
import { seedDatabase } from './core/seed';
import { APP_NAME, APP_SUBTITLE, SEED_VERSION } from './core/constants';

import { BurnerPage } from './ui/pages/BurnerPage';
import { GasPage } from './ui/pages/GasPage';
import { PortsPage } from './ui/pages/PortsPage';
import { SimPage } from './ui/pages/SimPage';
import { HeatPage } from './ui/pages/HeatPage';
import { ComparePage } from './ui/pages/ComparePage';
import { RecordsPage } from './ui/pages/RecordsPage';
import type { PageModule } from './ui/router';

const PAGES: Record<RouteId, PageModule> = {
  burner: BurnerPage,
  gas: GasPage,
  ports: PortsPage,
  sim: SimPage,
  heat: HeatPage,
  compare: ComparePage,
  records: RecordsPage,
};

function bootOverlay(): { el: HTMLElement; setText: (t: string) => void; close: () => void } {
  const bar = h('div', { class: 'boot-bar' }, h('div', { class: 'boot-bar-fill' }));
  const text = h('div', { class: 'boot-text', text: '正在初始化…' });
  const el = h('div', { class: 'boot-overlay' },
    h('div', { class: 'boot-card' },
      h('div', { class: 'boot-flame', html: iconSpan('sim').outerHTML }),
      h('div', { class: 'boot-title', text: APP_NAME }),
      h('div', { class: 'boot-sub', text: APP_SUBTITLE }),
      bar,
      text,
    ),
  );
  document.body.appendChild(el);
  return {
    el,
    setText: (t) => { text.textContent = t; },
    close: () => { el.classList.add('hide'); setTimeout(() => el.remove(), 400); },
  };
}

async function main() {
  const app = document.getElementById('app')!;
  const store = new WorkspaceStore();
  const engine = new SimEngine(store);
  const webgpuOk = typeof navigator !== 'undefined' && 'gpu' in navigator && !!navigator.gpu;

  // ---------- 外壳 ----------
  const navEl = h('nav', { class: 'side-nav' });
  const navButtons = new Map<RouteId, HTMLButtonElement>();
  for (const item of NAV_ITEMS) {
    const btn = h('button', {
      class: 'nav-item',
      attrs: { type: 'button', 'data-route': item.id },
      on: { click: () => { location.hash = `/${item.id}`; } },
    },
      h('span', { class: 'nav-icon', html: iconSpan(item.icon).outerHTML }),
      h('span', { class: 'nav-label' },
        h('span', { class: 'nav-name', text: item.label }),
        h('span', { class: 'nav-desc', text: item.desc }),
      ),
    ) as HTMLButtonElement;
    navButtons.set(item.id, btn);
    navEl.appendChild(btn);
  }

  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' },
      h('div', { class: 'brand-icon', html: iconSpan('sim').outerHTML }),
      h('div', { class: 'brand-text' },
        h('div', { class: 'brand-name', text: '火焰仿真实验室' }),
        h('div', { class: 'brand-en', text: 'GAS FLAME LAB' }),
      ),
    ),
    navEl,
    h('div', { class: 'side-foot' },
      h('div', { class: 'tech-tags' },
        h('span', { text: 'TypeScript' }), h('span', { text: 'WebGPU' }),
        h('span', { text: 'WGSL' }), h('span', { text: 'IndexedDB' }),
      ),
      h('div', { class: 'side-version', text: `v1.0 · 种子数据 v${SEED_VERSION}` }),
    ),
  );

  const topStatus = h('div', { class: 'top-status' },
    h('span', { class: `status-pill ${webgpuOk ? 'ok' : 'warn'}`, text: webgpuOk ? 'WebGPU 可用' : 'WebGPU 不可用·2D 回退' }),
    h('span', { class: 'status-pill ok', text: '确定性模型' }),
    h('span', { class: 'status-pill', text: '30fps 自适应' }),
  );
  const topbar = h('header', { class: 'topbar' },
    h('div', { class: 'topbar-title', text: APP_NAME }),
    topStatus,
  );

  const pageRoot = h('main', { id: 'page-root', class: 'page-root' });
  const shell = h('div', { class: 'app-shell' }, sidebar, h('div', { class: 'main-col' }, topbar, pageRoot));
  app.appendChild(shell);

  // ---------- 路由 ----------
  let cleanup: (() => void) | null = null;
  function route() {
    const { route: id } = parseHash();
    navButtons.forEach((btn, rid) => btn.classList.toggle('active', rid === id));
    cleanup?.();
    cleanup = null;
    pageRoot.innerHTML = '';
    try {
      const ret = PAGES[id].mount(pageRoot, { store, engine });
      cleanup = typeof ret === 'function' ? ret : null;
    } catch (err) {
      console.error('[router] 页面挂载失败', err);
      pageRoot.appendChild(h('div', { class: 'empty-state error' }, `页面加载失败：${(err as Error).message}`));
    }
    pageRoot.scrollTop = 0;
    window.scrollTo({ top: 0 });
  }
  window.addEventListener('hashchange', route);
  if (!location.hash) location.hash = '#/sim';
  route();

  // ---------- 种子数据（首次或版本升级） ----------
  const overlay = bootOverlay();
  try {
    const seededVersion = await db.getMeta('seedVersion');
    if (seededVersion !== SEED_VERSION) {
      overlay.setText('正在生成 3 炉头 × 2 气源试验数据与实测照片…');
      await seedDatabase((done, total, name) => {
        overlay.setText(`种子试验数据 ${done}/${total}：${name}`);
      });
      overlay.setText('试验库就绪');
    } else {
      overlay.setText('试验库已就绪');
    }
  } catch (err) {
    console.error('[seed] 种子数据初始化失败', err);
    overlay.setText('IndexedDB 初始化失败，记录页功能受限（仿真仍可用）');
  }
  setTimeout(() => overlay.close(), 350);
}

main().catch((err) => {
  console.error(err);
  document.getElementById('app')?.appendChild(
    h('div', { class: 'boot-overlay' }, h('div', { class: 'boot-card' }, h('div', { class: 'boot-title', text: '应用启动失败' }), h('div', { class: 'boot-text', text: String(err) }))),
  );
});
