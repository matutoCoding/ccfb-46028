/** 试验记录页交互巡检: 点击记录、验证详情/照片/评级渲染 */
import { spawn } from 'node:child_process';

const PORT = 9224;
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const child = spawn(chrome, [
  '--headless=new', '--no-sandbox',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=node_modules/.cache/cdp-exp',
  'about:blank',
], { stdio: 'ignore' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getWs(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json() as { webSocketDebuggerUrl?: string; type: string }[];
      const p = list.find((t) => t.type === 'page');
      if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('CDP 未就绪');
}
const ws = new WebSocket(await getWs());
let id = 0;
const pending = new Map<number, (v: unknown) => void>();
const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
  new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
const exceptions: string[] = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data as string) as { id?: number; method?: string; params?: { exceptionDetails?: { text?: string } } };
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)!(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params?.exceptionDetails?.text ?? 'err');
});
await new Promise<void>((r) => ws.addEventListener('open', () => r(), { once: true }));
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:5173/#/experiment' });
await sleep(2500);

// 点击第一条记录
await send('Runtime.evaluate', { expression: "document.querySelector('.list-item')?.click()" });
await sleep(1500);
const detail = await send('Runtime.evaluate', {
  expression: 'JSON.stringify({' +
    "compareWrap: !!document.querySelector('.compare-wrap')," +
    "img: !!document.querySelector('.compare-wrap img')," +
    "imgSrc: document.querySelector('.compare-wrap img')?.src?.slice(0,30) ?? null," +
    "sliders: document.querySelectorAll('input[type=range]').length," +
    "select: !!document.querySelector('select')," +
    "exportBtns: Array.from(document.querySelectorAll('button')).filter(b=>b.textContent.includes('导出')).length" +
    '})',
  returnByValue: true,
}) as { result?: { result?: { value?: string } } };
console.log('记录详情:', detail.result?.result?.value);

// 勾选两条做对比
await send('Runtime.evaluate', {
  expression: "document.querySelectorAll('.list-item input[type=checkbox]').forEach((c,i)=>{if(i<2)c.click()})",
});
await sleep(1200);
const compare = await send('Runtime.evaluate', {
  expression: 'JSON.stringify({' +
    "table: document.querySelectorAll('table').length," +
    "tableRows: document.querySelectorAll('table tr').length," +
    "compareTitle: Array.from(document.querySelectorAll('h3')).map(h=>h.textContent).find(t=>t.includes('对比')) ?? null" +
    '})',
  returnByValue: true,
}) as { result?: { result?: { value?: string } } };
console.log('对比报告:', compare.result?.result?.value);
console.log('异常:', exceptions.length ? exceptions.join(' | ') : '无');
ws.close();
child.kill();
process.exit(0);
