/** 哈希路由: #/burner, #/gas ... 无依赖、可直接刷新恢复 */
export type RouteId = 'burner' | 'gas' | 'layout' | 'sim' | 'heat' | 'experiment';

export const ROUTES: { id: RouteId; label: string; icon: string }[] = [
  { id: 'burner', label: '炉头管理', icon: '⚙️' },
  { id: 'gas', label: '气源参数', icon: '⛽' },
  { id: 'layout', label: '火孔布置', icon: '🕳️' },
  { id: 'sim', label: '火焰仿真', icon: '🔥' },
  { id: 'heat', label: '锅底受热', icon: '🍳' },
  { id: 'experiment', label: '试验记录', icon: '📒' },
];

export function currentRoute(): RouteId {
  const hash = location.hash.replace(/^#\/?/, '') as RouteId;
  return ROUTES.some((r) => r.id === hash) ? hash : 'sim';
}

export function navigate(id: RouteId): void {
  location.hash = `#/${id}`;
}
