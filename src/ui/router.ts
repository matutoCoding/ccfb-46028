// 页面上下文与哈希路由
import type { WorkspaceStore } from '../core/store';
import type { SimEngine } from '../core/engine';

export interface AppCtx {
  store: WorkspaceStore;
  engine: SimEngine;
}

export interface PageModule {
  /** 挂载页面，返回清理函数（取消订阅/观察器/RAF） */
  mount(root: HTMLElement, ctx: AppCtx): () => void;
}

export type RouteId = 'burner' | 'gas' | 'ports' | 'sim' | 'heat' | 'compare' | 'records';

export const NAV_ITEMS: Array<{ id: RouteId; label: string; icon: string; desc: string }> = [
  { id: 'burner', label: '炉头', icon: 'burner', desc: '内外环结构与尺寸' },
  { id: 'gas', label: '气源', icon: 'gas', desc: '天然气 / 液化气参数' },
  { id: 'ports', label: '火孔布置', icon: 'ports', desc: '孔径 · 孔距 · 倾角' },
  { id: 'sim', label: '火焰仿真', icon: 'sim', desc: 'WebGPU 体渲染与工况判定' },
  { id: 'heat', label: '锅底受热', icon: 'heat', desc: '热流分布与热效率' },
  { id: 'compare', label: '照片对比', icon: 'compare', desc: '实测照片叠加校验' },
  { id: 'records', label: '试验记录', icon: 'records', desc: 'IndexedDB 试验库与报告' },
];

export function parseHash(): { route: RouteId; query: URLSearchParams } {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const id = (NAV_ITEMS.find((n) => n.id === path)?.id ?? 'sim') as RouteId;
  return { route: id, query: new URLSearchParams(qs ?? '') };
}

export function navigate(route: RouteId, query?: Record<string, string>): void {
  const q = query ? '?' + new URLSearchParams(query).toString() : '';
  const target = `#/${route}${q}`;
  if (location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = `/${route}${q}`;
  }
}
