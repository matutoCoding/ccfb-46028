import './styles.css';
import { ensureSeedData } from './db';
import { hydrate, getState } from './store';
import { currentRoute, navigate, onRouteChange, type Route } from './router';
import { h } from './dom';
import { renderBurnersPage } from './pages/burners';
import { renderGasesPage } from './pages/gases';
import { renderLayoutPage } from './pages/layout';
import { renderSimPage, stopSimRenderer } from './pages/sim';
import { renderHeatPage } from './pages/heat';
import { renderComparePage } from './pages/compare';
import { renderRecordsPage } from './pages/records';
import { initSessionFor } from './session';

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: 'sim', label: '火焰仿真', icon: '🔥' },
  { route: 'burners', label: '炉头', icon: '🔩' },
  { route: 'gases', label: '气源', icon: '⛽' },
  { route: 'layout', label: '火孔布置', icon: '🕳️' },
  { route: 'heat', label: '锅底受热', icon: '🍳' },
  { route: 'compare', label: '实测对比', icon: '📷' },
  { route: 'records', label: '试验记录', icon: '📋' },
];

function renderNav(active: Route): HTMLElement {
  return h('nav', { class: 'side-nav' },
    h('div', { class: 'brand' },
      h('div', { class: 'brand-mark' }, '灶'),
      h('div', {},
        h('strong', {}, '燃气灶火焰仿真'),
        h('small', { class: 'muted' }, 'WebGPU 体渲染 · 检测系统'),
      ),
    ),
    ...NAV.map((item) =>
      h('button', {
        class: `nav-item ${item.route === active ? 'active' : ''}`,
        onclick: () => navigate(item.route),
      },
        h('span', { class: 'nav-icon' }, item.icon),
        h('span', {}, item.label),
      ),
    ),
    h('div', { class: 'nav-footer muted' },
      h('span', {}, '确定性物理模型'),
      h('span', {}, 'IndexedDB 本地存储'),
    ),
  );
}

function renderPage(route: Route, root: HTMLElement): void {
  // 离开仿真页时停止 GPU 渲染循环，避免后台占用
  if (route !== 'sim') stopSimRenderer();
  switch (route) {
    case 'burners': renderBurnersPage(root); break;
    case 'gases': renderGasesPage(root); break;
    case 'layout': renderLayoutPage(root); break;
    case 'sim': renderSimPage(root); break;
    case 'heat': renderHeatPage(root); break;
    case 'compare': renderComparePage(root); break;
    case 'records': renderRecordsPage(root); break;
  }
}

async function boot(): Promise<void> {
  const app = document.getElementById('app')!;
  const loading = h('div', { class: 'boot-loading' }, '正在初始化 IndexedDB 与种子数据…');
  app.append(loading);

  await ensureSeedData();
  await hydrate();
  const s = getState();
  if (s.burners[0] && s.gases[0]) {
    initSessionFor(s.burners[0].id, s.gases[0].id);
  }
  loading.remove();

  const pageRoot = h('main', { id: 'page-root', class: 'page-root' });
  const shell = h('div', { class: 'app-shell' });
  app.append(shell, pageRoot);

  const syncNav = (): void => {
    const route = currentRoute();
    shell.replaceChildren(renderNav(route));
    pageRoot.replaceChildren();
    renderPage(route, pageRoot);
  };
  onRouteChange(syncNav);
  syncNav();
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('app')!.replaceChildren(
    h('div', { class: 'fatal' },
      h('h2', {}, '系统启动失败'),
      h('pre', {}, String(err?.message ?? err)),
    ),
  );
});
