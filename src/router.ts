/** Hash 路由：#/burners, #/gases, #/layout, #/sim, #/heat, #/compare, #/records */

export type Route =
  | 'burners'
  | 'gases'
  | 'layout'
  | 'sim'
  | 'heat'
  | 'compare'
  | 'records';

const ROUTES: Route[] = ['burners', 'gases', 'layout', 'sim', 'heat', 'compare', 'records'];

export function currentRoute(): Route {
  const raw = location.hash.replace(/^#\/?/, '') as Route;
  return ROUTES.includes(raw) ? raw : 'sim';
}

export function navigate(route: Route): void {
  if (currentRoute() === route) return;
  location.hash = `#/${route}`;
}

export function onRouteChange(cb: (route: Route) => void): () => void {
  const handler = (): void => cb(currentRoute());
  window.addEventListener('hashchange', handler);
  return () => window.removeEventListener('hashchange', handler);
}
