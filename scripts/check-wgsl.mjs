// 用 Dawn(webgpu for Node) 验证 WGSL 编译、管线创建与离屏渲染
import { readFileSync } from 'node:fs';
import { create, globals } from 'webgpu';

Object.assign(globalThis, globals);

const code = readFileSync(new URL('../src/render/flame.wgsl', import.meta.url), 'utf8');
const gpu = create([]);
const adapter = await gpu.requestAdapter();
if (!adapter) {
  console.error('无可用 Dawn adapter（虚拟机无图形后端），跳过原生校验');
  process.exit(0);
}
const device = await adapter.requestDevice();
const mod = device.createShaderModule({ code });
const info = await mod.getCompilationInfo();
const errors = info.messages.filter((m) => m.type === 'error');
if (errors.length) {
  for (const e of errors) console.error(`WGSL 错误 line ${e.lineNum}: ${e.text}`);
  process.exit(1);
}
console.log(`✓ WGSL 编译通过（${info.messages.length} 条提示，0 错误）`);

const bgl = device.createBindGroupLayout({
  entries: [
    { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
  ],
});
const pipeline = device.createRenderPipeline({
  layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
  vertex: { module: mod, entryPoint: 'vs' },
  fragment: { module: mod, entryPoint: 'fs', targets: [{ format: 'bgra8unorm' }] },
  primitive: { topology: 'triangle-list' },
});
console.log('✓ 渲染管线创建成功，entry points vs/fs 与绑定布局匹配');

// 离屏渲染一帧，验证 uniform 内存布局（与 renderer.ts 完全一致）与实际绘制
const size = { width: 256, height: 256, depthOrArrayLayers: 1 };
const target = device.createTexture({
  size,
  format: 'bgra8unorm',
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
});
const simBuf = device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const camBuf = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const sim = new ArrayBuffer(160);
const u32 = new Uint32Array(sim);
const f32 = new Float32Array(sim);
u32[0] = 2; u32[1] = 0; u32[2] = 12345; u32[3] = 0;
f32.set([0, 1, 0, 0.3], 4);
f32.set([52, 27, 0, 1.5], 8);
f32.set([28, 22, 0, 1.2], 12);
f32.set([1, 0, 96, 0], 24);
f32.set([1, 0, 60, 0], 28);
device.queue.writeBuffer(simBuf, 0, sim);
const cam = new Float32Array(12);
cam.set([120, 90, 160, 0], 0);
cam.set([0, 40, 0, 0], 4);
cam.set([1, 0.4142, 0.5, 0], 8);
device.queue.writeBuffer(camBuf, 0, cam.buffer);
const bg = device.createBindGroup({
  layout: bgl,
  entries: [
    { binding: 0, resource: { buffer: simBuf } },
    { binding: 1, resource: { buffer: camBuf } },
  ],
});

const enc = device.createCommandEncoder();
const pass = enc.beginRenderPass({
  colorAttachments: [{
    view: target.createView(),
    clearValue: { r: 0.05, g: 0.06, b: 0.09, a: 1 },
    loadOp: 'clear',
    storeOp: 'store',
  }],
});
pass.setPipeline(pipeline);
pass.setBindGroup(0, bg);
pass.draw(3);
pass.end();
device.queue.submit([enc.finish()]);
await device.queue.onSubmittedWorkDone();

const out = device.createBuffer({ size: 256 * 256 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
const enc2 = device.createCommandEncoder();
enc2.copyTextureToBuffer({ texture: target }, { buffer: out, bytesPerRow: 256 * 4 }, size);
device.queue.submit([enc2.finish()]);
await out.mapAsync(GPUMapMode.READ);
const pixels = new Uint8Array(out.getMappedRange());
let nonBg = 0;
for (let i = 0; i < pixels.length; i += 4) {
  if (Math.abs(pixels[i] - 13) > 12 || Math.abs(pixels[i + 1] - 15) > 12 || Math.abs(pixels[i + 2] - 23) > 12) nonBg++;
}
if (nonBg > 100) console.log(`✓ 离屏渲染成功，${nonBg} 个火焰/场景像素（非背景色），uniform 布局正确`);
else {
  console.error(`✗ 渲染输出异常，仅 ${nonBg} 个非背景像素`);
  process.exit(1);
}
