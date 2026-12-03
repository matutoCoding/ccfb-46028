// Hash 路由
export type RouteName =
  | 'burners'
  | 'gases'
  | 'ports'
  | 'simulation'
  | 'heat'
  | 'records';

export interface Route {
  name: RouteName;
  params: Record<string, string>;
}

export function parseHash(): Route {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const seg = path.split('/').filter(Boolean);
  const name = (seg[0] || 'simulation') as RouteName;
  const params: Record<string, string> = {};
  if (query) {
    for (const pair of query.split('&')) {
      const [k, v] = pair.split('=');
      if (k) params[decodeURIComponent(k)] = decodeURIComponent(v ?? '');
    }
  }
  return { name, params };
}

export function navigate(name: RouteName, params?: Record<string, string>): void {
  const qs = params
    ? '?' + Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    : '';
  location.hash = `#/${name}${qs}`;
}

export function onRouteChange(fn: (r: Route) => void): () => void {
  const handler = () => fn(parseHash());
  window.addEventListener('hashchange', handler);
  return () => window.removeEventListener('hashchange', handler);
}
