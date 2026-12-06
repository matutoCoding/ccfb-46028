import './styles.css';
import { currentRoute, navigate, ROUTES, type RouteId } from './ui/router';
import { h, mount } from './ui/dom';
import { refreshAll, subscribe } from './ui/store';
import { seedIfNeeded } from './db/seed';
import { openDB } from './db/indexeddb';
import { renderBurnerPage } from './pages/burner-page';
import { renderGasPage } from './pages/gas-page';
import { renderLayoutPage } from './pages/layout-page';
import { renderSimPage } from './pages/sim-page';
import { renderHeatPage } from './pages/heat-page';
import { renderExperimentPage } from './pages/experiment-page';

const view = document.querySelector<HTMLElement>('#view')!;
const nav = document.querySelector<HTMLElement>('#nav')!;

function renderNav(): void {
  const active = currentRoute();
  mount(nav, ...ROUTES.map((r) =>
    h('button', {
      class: `nav-item ${r.id === active ? 'active' : ''}`,
      onClick: () => navigate(r.id),
    },
      h('span', { class: 'nav-icon' }, r.icon),
      h('span', {}, r.label),
    ),
  ));
}

const PAGE_RENDERERS: Record<RouteId, () => Promise<void> | void> = {
  burner: renderBurnerPage,
  gas: renderGasPage,
  layout: renderLayoutPage,
  sim: renderSimPage,
  heat: renderHeatPage,
  experiment: renderExperimentPage,
};

async function renderRoute(): Promise<void> {
  renderNav();
  const id = currentRoute();
  view.scrollTop = 0;
  mount(view, h('div', { class: 'muted' }, '加载中…'));
  try {
    await PAGE_RENDERERS[id]();
  } catch (err) {
    console.error(err);
    mount(view, h('div', { class: 'card danger-text' }, `页面渲染失败: ${(err as Error).message}`));
  }
}

async function boot(): Promise<void> {
  const statusDot = document.querySelector<HTMLElement>('#db-status')!;
  const statusText = document.querySelector<HTMLElement>('#db-status-text')!;
  try {
    await openDB();
    const seed = await seedIfNeeded();
    await refreshAll();
    statusDot.classList.add('ok');
    statusText.textContent = seed.skipped ? 'IndexedDB 已就绪' : `已写入演示数据(${seed.experiments} 条试验)`;
  } catch (err) {
    statusDot.classList.add('err');
    statusText.textContent = 'IndexedDB 不可用, 数据无法保存';
    console.error(err);
  }

  window.addEventListener('hashchange', renderRoute);
  subscribe(renderNav);
  await renderRoute();
}

void boot();
