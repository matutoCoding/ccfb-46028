// WebGPU/WGSL 直检：在系统 Chrome 中编译 src/render/wgsl.ts 的着色器，
// 创建管线并用一套代表性 uniform 渲染一帧，截图目检。
// 用法：node scripts/wgpu-check.mjs [swiftshader]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';

const useSwift = process.argv[2] === 'swift';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9344;
const SHOT_DIR = join(process.cwd(), 'scripts', '.smoke');
mkdirSync(SHOT_DIR, { recursive: true });
const userDir = join(process.env.TEMP ?? '/tmp', `gflab-wgpu-${Date.now()}`);
mkdirSync(userDir, { recursive: true });

const wgslSrc = readFileSync(join(process.cwd(), 'src', 'render', 'wgsl.ts'), 'utf8');
const m = wgslSrc.match(/export const FLAME_WGSL = \/\* wgsl \*\/ `([\s\S]+)`;\s*$/);
if (!m) { console.error('无法从 wgsl.ts 提取着色器'); process.exit(1); }
const WGSL = m[1];
console.log('WGSL 长度:', WGSL.length);

const chromeArgs = [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1200,900',
  '--enable-unsafe-webgpu',
  'about:blank',
];
if (useSwift) chromeArgs.push('--use-angle=swiftshader', '--enable-features=Vulkan');
const chrome = spawn(CHROME, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', () => {});

async function getJSON(p) { const r = await fetch(`http://127.0.0.1:${PORT}${p}`); return r.json(); }
for (let i = 0; i < 50; i++) { try { await getJSON('/json/version'); break; } catch { await sleep(200); } }
const target = (await getJSON('/json/list')).find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
const evaljs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
await send('Runtime.enable');
await send('Page.enable');
// 必须在安全上下文（http://127.0.0.1）中 navigator.gpu 才存在
await send('Page.navigate', { url: 'http://127.0.0.1:4173/' });
await sleep(2500);

const testExpr = `(async () => {
  const wgsl = ${JSON.stringify(WGSL)};
  const out = { hasGpu: !!navigator.gpu, swift: ${useSwift} };
  if (!navigator.gpu) return out;
  let adapter = null;
  try { adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch (e) { out.adapterErr = String(e); }
  out.adapter = adapter ? { vendor: adapter.info?.vendor, arch: adapter.info?.architecture, device: adapter.info?.device, desc: adapter.info?.description } : null;
  if (!adapter) return out;
  const device = await adapter.requestDevice();
  out.device = true;
  const mod = device.createShaderModule({ code: wgsl });
  const info = await mod.getCompilationInfo();
  out.messages = info.messages.map((mm) => ({ type: mm.type, text: mm.message, line: mm.lineNum }));
  if (info.messages.some((mm) => mm.type === 'error')) return out;
  try {
    const format = navigator.gpu.getPreferredCanvasFormat();
    const pipeline = await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: mod, entryPoint: 'vs' },
      fragment: { module: mod, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    out.pipeline = 'ok';
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 400;
    const gctx = canvas.getContext('webgpu');
    gctx.configure({ device, format, alphaMode: 'premultiplied' });
    const buf = device.createBuffer({ size: 512, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const d = new Float32Array(128);
    d[0] = 640; d[1] = 400; d[2] = 0.0; d[3] = 44;
    const ppm = Math.min(640 / 330, 400 / 175);
    d[4] = ppm; d[5] = 320; d[6] = 320;
    // ringO: B1 外环 R55 H46 in10 n63, d1.6 intensity1
    d[16]=55; d[17]=46; d[18]=10; d[19]=63;
    d[20]=0; d[21]=0; d[22]=1.6; d[23]=1.0;
    // ringI: R24 H34 in9 n30 d1.4
    d[28]=24; d[29]=34; d[30]=9; d[31]=30;
    d[32]=0; d[33]=0; d[34]=1.4; d[35]=1.0;
    const pal = (off, c0, c1, c2, c3, c4) => {
      [c0,c1,c2,c3,c4].forEach((c, i) => { d[off+i*4]=c[0]; d[off+i*4+1]=c[1]; d[off+i*4+2]=c[2]; d[off+i*4+3]=1; });
    };
    pal(40,[0.66,0.9,1],[0.3,0.62,1],[0.09,0.33,0.95],[0.16,0.5,1],[0.14,0.4,1]);
    pal(60,[0.66,0.9,1],[0.3,0.62,1],[0.09,0.33,0.95],[0.16,0.5,1],[0.14,0.4,1]);
    device.queue.writeBuffer(buf, 0, d.buffer, 0, 80 * 4);
    const bg = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: buf } }] });
    const tex = gctx.getCurrentTexture();
    const view = tex.createView();
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(pipeline); pass.setBindGroup(0, bg); pass.draw(3); pass.end();
    device.queue.submit([enc.finish()]);
    await device.queue.onSubmittedWorkDone();
    out.render = 'ok';
    canvas.style.cssText = 'position:fixed;left:20px;top:20px;width:640px;height:400px;z-index:9999;border:2px solid #5ec8ff;background:#05070d';
    document.body.appendChild(canvas);
  } catch (e) { out.renderErr = String(e && e.stack || e); }
  return out;
})()`;

const result = await evaljs(testExpr);
console.log(JSON.stringify(result, null, 2));
await sleep(1200);
const shot = await send('Page.captureScreenshot', { format: 'png' });
const name = useSwift ? 'wgpu-direct-swift.png' : 'wgpu-direct.png';
writeFileSync(join(SHOT_DIR, name), Buffer.from(shot.data, 'base64'));
console.log('截图:', name);
ws.close();
chrome.kill();

const fatal = !result.hasGpu || !result.adapter || result.messages?.some((m) => m.type === 'error') || result.pipeline !== 'ok' || result.render !== 'ok';
process.exit(fatal ? 1 : 0);
