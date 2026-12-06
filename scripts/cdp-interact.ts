/** 精简交互验证: alpha 滑块 → 种子/工况必须变化 */
import { spawn } from 'node:child_process';

const PORT = 9240;
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = 'node_modules/.cache/cdp-interact';
const child = spawn(chrome, [
  '--headless=new', '--no-sandbox',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + profile,
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const getWs = async (): Promise<string> => {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/list`).catch(() => null);
    if (res) {
      const list = await res.json() as { webSocketDebuggerUrl?: string; type: string }[];
      const p = list.find((t) => t.type === 'page');
      if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
    }
    await sleep(250);
  }
  throw new Error('CDP 未就绪');
};

const ws = new WebSocket(await getWs());
let id = 0;
const pending = new Map<number, (v: unknown) => void>();
const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
  new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data as string) as { id?: number };
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)!(msg); pending.delete(msg.id); }
});
await new Promise<void>((r) => ws.addEventListener('open', () => r(), { once: true }));
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:5173/' });
await sleep(3000);
await send('Runtime.evaluate', { expression: "location.hash='#/sim'" });
await sleep(2000);

const q = async (expr: string): Promise<unknown> => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }) as { result?: { result?: { value?: unknown } } };
  return r.result?.result?.value;
};

await send('Runtime.evaluate', { expression: "document.querySelector('#btn-run').click()" });
await sleep(1500);
const seed0 = await q("document.querySelector('#hud-seed')?.textContent");

// 用原型 setter 赋值, 确保触发 input 事件
await q(`(function(){
  var r = document.querySelector('input[type=range]');
  var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(r, '0.42');
  r.dispatchEvent(new Event('input', { bubbles: true }));
  return r.value;
})()`);
await sleep(300);
const label = await q("document.querySelector('.field .val')?.textContent");
await send('Runtime.evaluate', { expression: "document.querySelector('#btn-run').click()" });
await sleep(1500);
const seed1 = await q("document.querySelector('#hud-seed')?.textContent");
const verdict = await q("document.querySelector('.verdict .badge')?.textContent");
const allNums = await q(`Array.from(document.querySelectorAll('.field input[type=number]')).map(function(n){return n.value;}).join(',')`);
const selects = await q(`Array.from(document.querySelectorAll('select')).map(function(s){return s.value;}).join(',')`);
const reasons = await q(`Array.from(document.querySelectorAll('ul li')).slice(0,4).map(function(l){return l.textContent;}).join(' || ')`);
const kv = await q(`Array.from(document.querySelectorAll('.kv dd')).slice(0,3).map(function(d){return d.textContent;}).join(' | ')`);

console.log(JSON.stringify({ seed0, alphaLabel: label, seed1, verdict, seedChanged: seed0 !== seed1, allNums, selects, reasons, kv }));
ws.close();
child.kill();
setTimeout(() => process.exit(0), 300);
