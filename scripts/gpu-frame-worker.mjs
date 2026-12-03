// 单帧渲染 worker：由 gpu-render-check.ts 以子进程方式按场景调用
// 用法: node gpu-frame-worker.mjs <scenarioIndex>
// 隔离 node-webgpu 原生绑定的间歇性段错误，不影响主校验流程
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import zlib from 'node:zlib';
import { create, globals } from 'webgpu';

Object.assign(globalThis, globals);
const idx = Number(process.argv[2] ?? 0);

// 物理结果由父进程通过 stdin 传入（JSON）
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function savePng(path, rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  writeFileSync(path, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

const COND_CODE = { normal: 0, yellow: 1, liftoff: 2, flashback: 3 };
const gpu = create([]);
const adapter = await gpu.requestAdapter();
if (!adapter) { console.error('no adapter'); process.exit(2); }
const device = await adapter.requestDevice();
const W = 512, H = 512;
const target = device.createTexture({
  size: { width: W, height: H, depthOrArrayLayers: 1 }, format: 'bgra8unorm',
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
});
const code = readFileSync('src/render/flame.wgsl', 'utf8');
const mod = device.createShaderModule({ code });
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
const simBuf = device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const camBuf = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const bg = device.createBindGroup({ layout: bgl, entries: [
  { binding: 0, resource: { buffer: simBuf } },
  { binding: 1, resource: { buffer: camBuf } },
]});
device.queue.writeBuffer(camBuf, 0, new Float32Array(payload.cam).buffer);
device.queue.writeBuffer(simBuf, 0, new Float32Array(payload.sim).buffer);

const out = device.createBuffer({ size: W * H * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
const enc = device.createCommandEncoder();
const pass = enc.beginRenderPass({ colorAttachments: [{
  view: target.createView(), clearValue: { r: 0.05, g: 0.06, b: 0.09, a: 1 }, loadOp: 'clear', storeOp: 'store',
}]});
pass.setPipeline(pipeline);
pass.setBindGroup(0, bg);
pass.draw(3);
pass.end();
enc.copyTextureToBuffer({ texture: target }, { buffer: out, bytesPerRow: W * 4 }, { width: W, height: H, depthOrArrayLayers: 1 });
device.queue.submit([enc.finish()]);
await device.queue.onSubmittedWorkDone();
await out.mapAsync(GPUMapMode.READ);
const bgra = new Uint8Array(out.getMappedRange()).slice();
out.unmap();
out.destroy();

const rgba = new Uint8Array(bgra.length);
for (let i = 0; i < bgra.length; i += 4) {
  rgba[i] = bgra[i + 2]; rgba[i + 1] = bgra[i + 1]; rgba[i + 2] = bgra[i]; rgba[i + 3] = 255;
}
mkdirSync('scripts/out', { recursive: true });
const file = `scripts/out/${payload.file}-${payload.condition}.png`;
savePng(file, rgba, W, H);
let bright = 0;
for (let i = 0; i < rgba.length; i += 4) if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 260) bright++;
console.log(JSON.stringify({ ok: true, idx, file, bright }));
void COND_CODE;
