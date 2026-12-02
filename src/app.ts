// 应用外壳：顶栏导航 + 哈希路由 + 页面挂载/卸载 + 启动数据播种
import './styles.css';
import { h, icon } from './ui/dom';
import { toast } from './ui/components';
import { store, ROUTES, type Route } from './state/store';
import { mountBurnerPage } from './pages/burner';
import { mountGasPage } from './pages/gas';
import { mountHolesPage } from './pages/holes';
import { mountSimulatePage } from './pages/simulate';
import { mountHeatingPage } from './pages/heating';
import { mountRecordsPage } from './pages/records';
import { seedDemoRecords } from './core/seed-demo';

const PAGES: Record<Route, (root: HTMLElement) => () => void> = {
  burner: mountBurnerPage,
  gas: mountGasPage,
  holes: mountHolesPage,
  simulate: mountSimulatePage,
  heating: mountHeatingPage,
  records: mountRecordsPage,
};

export function startApp(): void {
  const app = document.getElementById('app');
  if (!app) return;

  // ---- 品牌 ----
  const brand = h('div', { class: 'brand', title: '回到火焰仿真', onClick: () => store.navigate('simulate') },
    h('div', { class: 'brand-mark' }, icon('flame', 22)),
    h('div', { class: 'brand-text' },
      h('div', { class: 'brand-title' }, '焰检实验室'),
      h('div', { class: 'brand-sub' }, 'GAS FLAME SIM · WebGPU / WGSL'),
    ),
  );

  // ---- 导航 ----
  const nav = h('nav', { class: 'nav', 'aria-label': '主导航' });
  const navTabs = ROUTES.map((r) => {
    const tab = h('button', {
      class: 'nav-tab', type: 'button', onClick: () => store.navigate(r.id),
      title: r.hint,
    }, icon(r.icon, 17), h('span', {}, r.label));
    nav.appendChild(tab);
    return tab;
  });

  // ---- 右侧状态 ----
  const gpuDot = h('span', { class: 'status-dot warn' });
  const gpuText = h('span', {}, 'WebGPU 检测中');
  const gpuChip = h('span', { class: 'status-chip hide-sm', id: 'gpu-chip' }, gpuDot, gpuText);
  const recChip = h('span', { class: 'status-chip', id: 'rec-chip' }, icon('records', 14), h('span', { id: 'rec-chip-text' }, '记录 0'));
  const topRight = h('div', { class: 'topbar-right' }, gpuChip, recChip);

  const header = h('header', { class: 'topbar' }, brand, nav, topRight);

  const pageRoot = h('div', { id: 'page-root' });
  const main = h('main', { class: 'main' }, pageRoot);

  const footer = h('footer', { class: 'footer' },
    h('span', {}, '焰检实验室 · 燃气灶火焰形态仿真与检测系统 · TypeScript + WebGPU(WGSL) + IndexedDB'),
    h('span', {}, '确定性引擎 v1.0 · 同参数两次仿真结果一致 · 体渲染自适应保帧'),
  );

  app.append(header, main, footer);

  // ---- 路由挂载 ----
  let cleanup: (() => void) | null = null;
  let currentRoute: Route = store.route;

  function renderRoute(): void {
    cleanup?.();
    cleanup = null;
    pageRoot.innerHTML = '';
    const mount = PAGES[store.route];
    try {
      cleanup = mount(pageRoot) ?? null;
    } catch (e) {
      console.error('页面挂载失败', e);
      pageRoot.appendChild(h('div', { class: 'empty-state' }, h('p', {}, '页面加载出错：' + String(e))));
    }
    navTabs.forEach((tab, i) => tab.classList.toggle('is-active', ROUTES[i].id === store.route));
    currentRoute = store.route;
    window.scrollTo({ top: 0 });
  }

  store.subscribe(() => {
    const recText = document.getElementById('rec-chip-text');
    if (recText) recText.textContent = `记录 ${store.records.length}`;
    if (store.route !== currentRoute) renderRoute();
  });

  // WebGPU 状态轮询（FlameView 初始化后写入 runtime）
  setInterval(() => {
    const rt = store.runtime;
    if (rt.renderer === 'webgpu') {
      gpuDot.className = 'status-dot';
      gpuText.textContent = `WebGPU · ${rt.fps || '—'} FPS`;
    } else if (rt.renderer === '2d') {
      gpuDot.className = 'status-dot warn';
      gpuText.textContent = `Canvas2D 回退 · ${rt.fps || '—'} FPS`;
    }
  }, 1000);

  renderRoute();

  // ---- 启动：读取记录 / 播种演示数据 ----
  void bootData();
}

async function bootData(): Promise<void> {
  try {
    await store.loadRecords();
    const recText = document.getElementById('rec-chip-text');
    if (recText) recText.textContent = `记录 ${store.records.length}`;
    if (store.records.length === 0) {
      toast('首次启动：正在生成 15 组标定试验数据（3 炉头 × 2 气源）…', 'info', 5000);
      const recs = await seedDemoRecords(false, (done, total) => {
        if (done === total) toast('标定数据生成完成，正在写入…', 'success', 2000);
      });
      store.replaceRecords(recs);
      toast(`标定数据就绪：${recs.length} 组试验，覆盖蓝焰/黄焰/离焰/回火`, 'success', 4200);
    }
  } catch (e) {
    console.error('启动数据加载失败', e);
    toast('试验数据初始化失败，可在「试验记录」页重置', 'error', 5000);
  }
}
