import { h } from './util';
import './style.css';
import { onRouteChange, parseHash, navigate, type RouteName } from './router';
import { renderBurners } from './pages/burners';
import { renderGases } from './pages/gases';
import { renderPorts } from './pages/ports';
import { renderSimulation } from './pages/simulation';
import { renderHeat } from './pages/heat';
import { renderRecords } from './pages/records';
import { initStore, subscribe } from './state';
import { runPageCleanup } from './lifecycle';

const NAV: { name: RouteName; label: string; icon: string }[] = [
  { name: 'burners', label: '炉头', icon: '◉' },
  { name: 'gases', label: '气源', icon: '◈' },
  { name: 'ports', label: '火孔布置', icon: '⊛' },
  { name: 'simulation', label: '火焰仿真', icon: '🔥' },
  { name: 'heat', label: '锅底受热', icon: '▦' },
  { name: 'records', label: '试验记录', icon: '☷' },
];

function shell(active: RouteName): HTMLElement {
  const nav = h(
    'nav',
    { className: 'side-nav' },
    h('div', { className: 'brand' }, h('div', { className: 'brand-mark', text: '火' }), h('div', {}, h('strong', { text: '火焰仿真检测' }), h('small', { text: 'WebGPU 体渲染' }))),
    ...NAV.map((item) => {
      const a = h(
        'a',
        {
          className: `nav-item ${item.name === active ? 'active' : ''}`,
          href: `#/${item.name}`,
        },
        h('span', { className: 'nav-icon', text: item.icon }),
        h('span', { text: item.label }),
      );
      return a;
    }),
  );
  const main = h('main', { id: 'page-root', className: 'page-root' });
  const wrap = h('div', { className: 'layout' }, nav, main);
  return wrap;
}

async function mount(): Promise<void> {
  const app = document.getElementById('app')!;
  app.innerHTML = '';
  app.appendChild(shell(parseHash().name));
  const root = document.getElementById('page-root')!;

  const renderPage = () => {
    const route = parseHash();
    // 高亮导航
    document.querySelectorAll('.nav-item').forEach((el, i) => {
      el.classList.toggle('active', NAV[i].name === route.name);
    });
    root.innerHTML = '';
    runPageCleanup();
    const mount2 = (node: Node) => root.appendChild(node);
    switch (route.name) {
      case 'burners':
        mount2(renderBurners());
        break;
      case 'gases':
        mount2(renderGases());
        break;
      case 'ports':
        mount2(renderPorts(route.params));
        break;
      case 'simulation':
        mount2(renderSimulation(route.params));
        break;
      case 'heat':
        mount2(renderHeat(route.params));
        break;
      case 'records':
        mount2(renderRecords());
        break;
      default:
        navigate('simulation');
    }
  };

  onRouteChange(renderPage);
  // 数据变化时只重渲染当前页（组件自行决定是否消费状态）
  subscribe(() => renderPage());
  renderPage();
}

async function boot(): Promise<void> {
  try {
    await initStore();
    if (!location.hash) location.hash = '#/simulation';
    await mount();
  } catch (e) {
    document.getElementById('app')!.innerHTML =
      `<div class="boot-error"><h2>初始化失败</h2><pre>${(e as Error).message}</pre><p>请确认浏览器支持 IndexedDB（Chrome/Edge 113+）。</p></div>`;
  }
}

boot();
