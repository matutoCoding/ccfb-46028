/**
 * 最小 CDP 驱动: 启动 headless Chrome, 打开目标 URL,
 * 收集 console / 页面异常 / WebGPU 状态, 输出结构化结果。
 * 仅依赖 Node 22 内置 fetch 与 WebSocket。
 */
import { spawn } from 'node:child_process';

const URL = process.argv[2] ?? 'http://127.0.0.1:5173/';
const PORT = 9222;
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const child = spawn(chrome, [
  '--headless=old', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--enable-webgpu-developer-features',
  '--no-sandbox',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=node_modules/.cache/cdp-profile-gpu',
  '--enable-unsafe-swiftshader',
  '--use-angle=d3d11',
  '--enable-features=Vulkan',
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
  throw new Error('CDP 端点未就绪');
}

const wsUrl = await getWsUrl();
const ws = new WebSocket(wsUrl);
const logs: string[] = [];
let id = 0;
const pending = new Map<number, (v: unknown) => void>();
const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
  new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

ws.addEventListener('open', async () => {
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: URL });
});

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data as string) as {
    id?: number; method?: string;
    params?: { type?: string; text?: string; exceptionDetails?: { text?: string; exception?: { description?: string } } };
  };
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)!(msg);
    pending.delete(msg.id);
    return;
  }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = (msg.params as { args?: { value?: string; description?: string }[] }).args?.map((a) => a.value ?? a.description ?? '').join(' ');
    logs.push(`[console.${msg.params?.type}] ${text}`);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params?.exceptionDetails;
    logs.push(`[EXCEPTION] ${d?.exception?.description ?? d?.text ?? 'unknown'}`);
  } else if (msg.method === 'Log.entryAdded') {
    logs.push(`[log.${msg.params?.type}] ${msg.params?.text}`);
  }
});

await sleep(9000);

const evalRes = await send('Runtime.evaluate', {
  expression: `(async () => {
    const info = {
      title: document.title,
      navItems: document.querySelectorAll('.nav-item').length,
      head: document.querySelector('.page-head h2')?.textContent ?? null,
      dbStatus: document.querySelector('#db-status-text')?.textContent ?? null,
      hasFallback: !!document.querySelector('.fallback-note'),
      fallbackText: document.querySelector('.fallback-note')?.textContent ?? null,
      hasCanvas: !!document.querySelector('.stage-wrap canvas'),
      badges: Array.from(document.querySelectorAll('.badge')).slice(0, 6).map((b) => b.textContent),
      gpuPresent: 'gpu' in navigator,
      adapter: null,
      wgsl: 'not-tested',
      raymarch: 'not-tested',
    };
    if ('gpu' in navigator) {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        info.adapter = adapter ? 'ok' : 'null';
        if (adapter) {
          const device = await adapter.requestDevice();
          info.deviceVendor = adapter.info?.vendor ?? '?';
          const shader = [
            'struct P { t: f32 };',
            '@group(0) @binding(0) var<uniform> p: P;',
            '@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {',
            '  var p = array<vec2<f32>, 3>(vec2(-1.,-3.), vec2(3.,1.), vec2(-1.,1.));',
            '  return vec4(p[i], 0., 1.);',
            '}',
            '@fragment fn fs() -> @location(0) vec4<f32> { return vec4(p.t, 0.3, 0.7, 1.); }',
          ].join(String.fromCharCode(10));
          const mod = device.createShaderModule({ code: shader });
          const comp = await mod.getCompilationInfo();
          info.wgsl = comp.messages.length ? comp.messages.map((m) => m.message).join('; ') : 'compiles';

          // 编译项目真实的 raymarch 着色器
          const real = await fetch('/src/renderer/raymarch.wgsl').then((r) => r.text());
          const realMod = device.createShaderModule({ code: real });
          const realComp = await realMod.getCompilationInfo();
          info.raymarch = realComp.messages.length
            ? 'ERRORS: ' + realComp.messages.map((m) => '[' + m.type + '] ' + m.message).join(' || ')
            : 'compiles (' + real.length + ' chars)';
        }
      } catch (e) { info.adapter = 'error: ' + e.message; }
    }
    return JSON.stringify(info);
  })()`,
  awaitPromise: true,
  returnByValue: true,
}) as { result?: { result?: { value?: string } } };

console.log('RAW:', JSON.stringify(evalRes).slice(0, 1200));
console.log('--- browser logs (' + logs.length + ') ---');
for (const l of logs) console.log(l);

ws.close();
child.kill();
process.exit(0);
