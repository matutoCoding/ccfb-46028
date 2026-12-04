// 探测无头 Edge 在不同启动参数下的 WebGPU 可用性，并直接在页面里
// 编译应用的 WGSL（通过加载仿真页后读取渲染器标签判断）。
import { chromium } from 'playwright-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'http://127.0.0.1:46028/#/sim';

const profiles = [
  { name: 'A-unsafe+swiftshader-angle', args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] },
  { name: 'B-unsafe-only', args: ['--enable-unsafe-webgpu', '--no-sandbox'] },
  { name: 'C-unsafe+swift+vulkan', args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--no-sandbox'] },
];

for (const p of profiles) {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: p.args });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  try {
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const tag = document.querySelector('.nav-item[data-route="records"] .nav-tag');
      return tag && tag.textContent === '10';
    }, undefined, { timeout: 120000 });
    await page.waitForTimeout(4000);
    const probe = await page.evaluate(async () => {
      if (!navigator.gpu) return { gpu: false };
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) return { gpu: true, adapter: null };
        const device = await adapter.requestDevice();
        // 编译一个最小 WGSL 验证着色器管线
        const mod = device.createShaderModule({ code: '@vertex fn vs() -> @builtin(position) vec4f { return vec4f(0.0); } @fragment fn fs() -> @location(0) vec4f { return vec4f(1.0); }' });
        const info = await mod.getCompilationInfo();
        const errs = info.messages.filter((m) => m.type === 'error').map((m) => m.message);
        return { gpu: true, adapter: !!adapter, info: adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture, device: adapter.info.device, description: adapter.info.description } : null, wgslErrors: errs };
      } catch (e) {
        return { gpu: true, ex: String(e) };
      }
    });
    const tag = await page.textContent('.renderer-tag').catch(() => 'NO_TAG');
    const fps = await page.textContent('.fps-value').catch(() => '?');
    console.log(`\n[${p.name}]`);
    console.log('  probe:', JSON.stringify(probe));
    console.log('  renderer tag:', tag.trim(), '| FPS:', fps.trim());
    const gpuWarns = logs.filter((l) => /gpu|adapter|webgpu|swift|vulkan/i.test(l)).slice(0, 6);
    gpuWarns.forEach((l) => console.log('  log:', l.slice(0, 220)));
    await page.screenshot({ path: `scripts/shots/probe-${p.name[0]}.png` });
  } catch (e) {
    console.log(`\n[${p.name}] FAILED:`, String(e).slice(0, 300));
  } finally {
    await browser.close();
  }
}
console.log('\nprobe done');
process.exit(0);
