/**
 * 全页面巡检: 通过 CDP 依次切换 6 个哈希路由,
 * 捕获每个页面的未处理异常与关键 DOM 是否渲染。
 */
import { spawn } from 'node:child_process';

const BASE = 'http://127.0.0.1:5173/';
const PORT = 9223;
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const child = spawn(chrome, [
  '--headless=new', '--no-sandbox',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=node_modules/.cache/cdp-pages',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json() as { webSocketDebuggerUrl?: string; type: string }[];
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('CDP 未就绪');
}

const ws = new WebSocket(await getWsUrl());
let id = 0;
const pending = new Map<number, (v: unknown) => void>();
const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
  new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

const exceptions: string[] = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data as string) as {
    id?: number; method?: string;
    params?: { exceptionDetails?: { exception?: { description?: string }; text?: string } };
  };
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)!(msg);
    pending.delete(msg.id);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params?.exceptionDetails;
    exceptions.push(d?.exception?.description ?? d?.text ?? 'unknown');
  }
});

await new Promise<void>((resolve) => ws.addEventListener('open', () => resolve(), { once: true }));
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: BASE });
await sleep(2500);

const routes = ['burner', 'gas', 'layout', 'sim', 'heat', 'experiment'];
const results: string[] = [];
for (const route of routes) {
  exceptions.length = 0;
  await send('Runtime.evaluate', { expression: `location.hash = '#/${route}'` });
  await sleep(1400);
  const evalRes = await send('Runtime.evaluate', {
    expression: 'JSON.stringify({' +
      "head: document.querySelector('.page-head h2')?.textContent ?? null," +
      "cards: document.querySelectorAll('.card').length," +
      "empty: document.querySelector('.empty')?.textContent ?? null," +
      "canvas: document.querySelectorAll('canvas').length" +
      '})',
    returnByValue: true,
  }) as { result?: { result?: { value?: string } } };
  const val = evalRes.result?.result?.value ?? '{}';
  const status = exceptions.length ? 'EXC: ' + exceptions[0].slice(0, 80) : val;
  results.push(`#/${route.padEnd(10)} -> ${status}`);
}

console.log(results.join('\n'));
ws.close();
child.kill();
process.exit(0);
