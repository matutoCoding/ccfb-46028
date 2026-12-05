// 页面 6：照片叠加对比 —— 实测/种子照片与仿真火焰同屏叠加，
// 对齐变换 + 火焰掩码 IoU 评分 + 粗精搜索自动对齐，评分可回写试验记录。
import { h, card, button, sliderRow, selectRow, toast } from '../dom';
import { db, uid, photoURL } from '../../core/db';
import { evaluate } from '../../core/physics';
import { imageFileToPhotoBlob } from '../../core/photoGen';
import { extractFlameMask, maskIoU, paintFlames } from '../../render/flame2d';
import { REGIME_META } from '../../core/constants';
import { parseHash } from '../router';
import type { PageModule } from '../router';
import type { ComparisonResult, ExperimentRecord, OverlayMode, PhotoRecord, SimResult } from '../../core/types';
import type { Snapshot as EngineSnapshot } from '../../core/engine';

const CW = 960;
const CH = 600;
const RW = 240;
const RH = 150;

export const ComparePage: PageModule = {
  mount(root, ctx) {
    const { store, engine } = ctx;
    root.classList.add('page', 'page-compare');
    const query = parseHash().query;
    const focusRecord = query.get('record');

    root.appendChild(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title', text: '实测照片叠加对比' }),
          h('p', { class: 'page-desc', text: '选择试验室照片（种子照片由同源模型生成，或上传相机实拍），将仿真火焰以轮廓/掩码/原色叠加；调整缩放与位移对齐，系统按火焰掩码计算 IoU 吻合度并可自动对齐。' }),
        ),
      ),
    );

    // ---------- 状态 ----------
    let photos: PhotoRecord[] = [];
    let experiments: ExperimentRecord[] = [];
    let selectedPhoto: PhotoRecord | null = null;
    const bitmapCache = new Map<string, ImageBitmap>();
    const urlCache = new Map<string, string>();

    let simSource: 'current' | 'record' = focusRecord ? 'record' : 'current';
    let selectedRecordId = focusRecord ?? '';
    let simSnap: EngineSnapshot = engine.snapshot();
    let simResult: SimResult = engine.result;

    const align = { scale: 1, dx: 0, dy: 0, opacity: 0.85, threshold: 0 };
    let mode: OverlayMode = 'contour';

    let photoMaskFull: Uint8Array | null = null;
    let photoMaskSmall: Uint8Array | null = null;
    let simMaskSmall: Uint8Array | null = null;
    let lastScore = 0;

    // ---------- 布局 ----------
    const toolbar = h('div', { class: 'compare-toolbar' });
    root.appendChild(toolbar);

    const mainGrid = h('div', { class: 'compare-layout' });
    root.appendChild(mainGrid);

    const stageCard = card('叠加视图');
    const canvasWrap = h('div', { class: 'compare-canvas-wrap' });
    const canvas = h('canvas', { class: 'compare-canvas', attrs: { width: String(CW), height: String(CH) } }) as HTMLCanvasElement;
    canvasWrap.appendChild(canvas);
    const scoreHud = h('div', { class: 'compare-score-hud' });
    canvasWrap.appendChild(scoreHud);
    stageCard.body.appendChild(canvasWrap);
    mainGrid.appendChild(stageCard.el);

    const sideCol = h('div', { class: 'compare-side' });
    mainGrid.appendChild(sideCol);

    const photoCard = card('实测照片库');
    const photoListHost = h('div', { class: 'photo-list' });
    const uploadInput = h('input', { attrs: { type: 'file', accept: 'image/*', multiple: 'false', style: 'display:none' } }) as HTMLInputElement;
    uploadInput.addEventListener('change', async () => {
      const file = uploadInput.files?.[0];
      uploadInput.value = '';
      if (!file) return;
      try {
        const { blob, width, height } = await imageFileToPhotoBlob(file);
        const p: PhotoRecord = {
          id: uid('photo'), name: file.name.slice(0, 40) || '上传照片.jpg', mime: 'image/jpeg',
          blob, width, height, source: 'upload', createdAt: Date.now(),
        };
        await db.putPhoto(p);
        photos = await db.getAllPhotos();
        renderPhotoList();
        selectPhoto(p);
        toast('照片已存入 IndexedDB 并选中', 'success');
      } catch (e) {
        toast('照片读取失败：' + (e as Error).message, 'error');
      }
    });
    photoCard.body.appendChild(photoListHost);
    photoCard.body.appendChild(h('div', { class: 'photo-actions' },
      button('上传实拍照片', () => uploadInput.click(), { variant: 'primary', size: 'sm', icon: 'upload' }),
      uploadInput,
    ));
    sideCol.appendChild(photoCard.el);

    const simCard = card('仿真来源');
    const simSourceHost = h('div');
    simCard.body.appendChild(simSourceHost);
    sideCol.appendChild(simCard.el);

    const alignCard = card('对齐与叠加');
    const alignHost = h('div', { class: 'slider-group' });
    alignCard.body.appendChild(alignHost);
    const modeSeg = h('div', { class: 'segmented mode-seg' });
    alignCard.body.appendChild(h('div', { class: 'field-row', style: { 'flex-direction': 'column', 'align-items': 'stretch', marginTop: '10px' } },
      h('label', { class: 'field-label', text: '叠加方式' }), modeSeg));
    const alignActions = h('div', { class: 'align-actions' });
    alignCard.body.appendChild(alignActions);
    sideCol.appendChild(alignCard.el);

    const saveCard = card('对比结论');
    const saveHost = h('div');
    saveCard.body.appendChild(saveHost);
    sideCol.appendChild(saveCard.el);

    // ---------- 控件 ----------
    const scaleRow = sliderRow({ label: '缩放', value: 1, min: 0.6, max: 1.6, step: 0.01, format: (v) => `${v.toFixed(2)}×`, onChange: (v) => { align.scale = v; render(); } });
    const dxRow = sliderRow({ label: '水平位移', value: 0, min: -120, max: 120, step: 1, unit: ' px', onChange: (v) => { align.dx = v; render(); } });
    const dyRow = sliderRow({ label: '垂直位移', value: 0, min: -90, max: 90, step: 1, unit: ' px', onChange: (v) => { align.dy = v; render(); } });
    const opRow = sliderRow({ label: '叠加不透明度', value: 0.85, min: 0.1, max: 1, step: 0.01, format: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { align.opacity = v; render(); } });
    const thRow = sliderRow({ label: '照片火焰掩码灵敏度', value: 0, min: -0.5, max: 0.5, step: 0.02, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`, onChange: (v) => { align.threshold = v; rebuildPhotoMask(); render(); } });
    alignHost.appendChild(scaleRow.el);
    alignHost.appendChild(dxRow.el);
    alignHost.appendChild(dyRow.el);
    alignHost.appendChild(opRow.el);
    alignHost.appendChild(thRow.el);

    const modes: Array<{ id: OverlayMode; label: string }> = [
      { id: 'contour', label: '轮廓' },
      { id: 'mask', label: '掩码' },
      { id: 'color', label: '火焰原色' },
    ];
    for (const m of modes) {
      modeSeg.appendChild(h('button', {
        class: `seg-btn ${mode === m.id ? 'active' : ''}`, attrs: { type: 'button' }, text: m.label,
        on: { click: () => { mode = m.id; modeSeg.querySelectorAll('.seg-btn').forEach((b, i) => b.classList.toggle('active', modes[i].id === mode)); render(); } },
      }));
    }

    const autoBtn = button('自动对齐（掩码搜索）', () => autoAlign(), { variant: 'primary', size: 'sm', icon: 'check' });
    const resetAlignBtn = button('重置对齐', () => {
      Object.assign(align, { scale: 1, dx: 0, dy: 0 });
      scaleRow.setValue(1); dxRow.setValue(0); dyRow.setValue(0);
      render();
    }, { variant: 'ghost', size: 'sm', icon: 'refresh' });
    alignActions.appendChild(autoBtn);
    alignActions.appendChild(resetAlignBtn);

    // ---------- 数据加载 ----------
    async function loadData() {
      photos = await db.getAllPhotos();
      experiments = await db.getAllExperiments();
      renderPhotoList();
      buildSimSourceSelect();
      // 选中照片：query.record 关联照片 > 第一张种子照片
      let target: PhotoRecord | undefined;
      if (focusRecord) {
        const rec = experiments.find((e) => e.id === focusRecord);
        if (rec?.photoId) target = photos.find((p) => p.id === rec.photoId);
      }
      if (!target) target = photos.find((p) => p.source === 'seed') ?? photos[0];
      if (target) selectPhoto(target);
      else {
        canvas.getContext('2d')!.fillStyle = '#0a0f18';
        canvas.getContext('2d')!.fillRect(0, 0, CW, CH);
        scoreHud.textContent = '暂无照片，请上传';
      }
    }

    function renderPhotoList() {
      photoListHost.innerHTML = '';
      if (!photos.length) {
        photoListHost.appendChild(h('div', { class: 'muted-text', text: '照片库为空（种子数据初始化后会有 17 张）。' }));
        return;
      }
      for (const p of photos) {
        let url = urlCache.get(p.id);
        if (!url) { url = photoURL(p); urlCache.set(p.id, url); }
        const item = h('button', {
          class: `photo-item ${selectedPhoto?.id === p.id ? 'active' : ''}`, attrs: { type: 'button' },
          on: { click: () => selectPhoto(p) },
        },
          h('img', { class: 'photo-thumb', attrs: { src: url, alt: p.name } }),
          h('div', { class: 'photo-meta' },
            h('div', { class: 'photo-name', text: p.name, title: p.name }),
            h('div', { class: 'photo-tag', text: p.source === 'seed' ? '种子模拟实测' : '用户上传' }),
          ),
        );
        photoListHost.appendChild(item);
      }
    }

    function buildSimSourceSelect() {
      simSourceHost.innerHTML = '';
      const opts = [
        { value: 'current' as const, label: '当前工作台参数（实时）' },
        ...experiments.map((e) => ({ value: `rec:${e.id}` as const, label: `${e.name}〔${REGIME_META[e.summary.regime].short}〕` })),
      ];
      const sel = selectRow('仿真参数来源', opts, simSource === 'current' ? 'current' : `rec:${selectedRecordId}`, (v) => {
        if (v === 'current') {
          simSource = 'current';
          syncCurrentSim();
        } else {
          simSource = 'record';
          selectedRecordId = v.slice(4);
          const rec = experiments.find((e) => e.id === selectedRecordId)!;
          simSnap = rec.snapshot as EngineSnapshot;
          simResult = evaluate(rec.snapshot);
          rebuildSimMask();
          render();
        }
      });
      simSourceHost.appendChild(sel);
    }

    function syncCurrentSim() {
      simSnap = engine.snapshot();
      simResult = engine.result;
      rebuildSimMask();
      render();
    }

    async function getBitmap(p: PhotoRecord): Promise<ImageBitmap> {
      let bm = bitmapCache.get(p.id);
      if (!bm) { bm = await createImageBitmap(p.blob); bitmapCache.set(p.id, bm); }
      return bm;
    }

    /** 照片按 contain 绘制到 960×600 的目标矩形 */
    function photoRect(p: PhotoRecord): { x: number; y: number; w: number; h: number } {
      const k = Math.min(CW / p.width, CH / p.height);
      const w = p.width * k;
      const h = p.height * k;
      return { x: (CW - w) / 2, y: (CH - h) / 2, w, h };
    }

    async function selectPhoto(p: PhotoRecord) {
      selectedPhoto = p;
      renderPhotoList();
      await rebuildPhotoMask();
      // 若照片关联试验且当前是 record 来源，保持；否则若有关联记录则切到该记录
      if (p.experimentId) {
        const rec = experiments.find((e) => e.id === p.experimentId);
        if (rec && (simSource === 'current' || !selectedRecordId)) {
          simSource = 'record';
          selectedRecordId = rec.id;
          simSnap = rec.snapshot as EngineSnapshot;
          simResult = evaluate(rec.snapshot);
          buildSimSourceSelect();
          rebuildSimMask();
        }
      }
      render();
    }

    // ---------- 掩码 ----------
    async function rebuildPhotoMask() {
      if (!selectedPhoto) return;
      const bm = await getBitmap(selectedPhoto);
      const off = document.createElement('canvas');
      off.width = CW; off.height = CH;
      const octx = off.getContext('2d')!;
      octx.fillStyle = '#000';
      octx.fillRect(0, 0, CW, CH);
      const r = photoRect(selectedPhoto);
      octx.drawImage(bm, r.x, r.y, r.w, r.h);
      photoMaskFull = extractFlameMask(octx, CW, CH, align.threshold);
      // 4×4 降采样到 240×150
      photoMaskSmall = downsampleMask(photoMaskFull, CW, CH, RW, RH);
      render();
    }

    function rebuildSimMask() {
      // 在 240×150 离屏上以同源视图绘制仿真火焰并提取掩码
      const off = document.createElement('canvas');
      off.width = RW; off.height = RH;
      const ctx = off.getContext('2d')!;
      // 用与 flame2d.computeView 同构的比例（240/960=0.25）直接绘制
      const v = { w: RW, h: RH, scale: Math.min(RW / 330, RH / 175), baseX: RW / 2, baseY: RH * 0.8 };
      paintFlames(ctx, v, simSnap.burner, simResult, 0, false);
      const full = extractFlameMask(ctx, RW, RH, 0);
      simMaskSmall = full; // 已是小尺寸
      render();
    }

    function downsampleMask(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
      const out = new Uint8Array(dw * dh);
      const bx = sw / dw;
      const by = sh / dh;
      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
          let cnt = 0;
          const x0 = Math.floor(x * bx), x1 = Math.min(sw, Math.floor((x + 1) * bx));
          const y0 = Math.floor(y * by), y1 = Math.min(sh, Math.floor((y + 1) * by));
          for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) if (src[yy * sw + xx]) cnt++;
          out[y * dw + x] = cnt > ((x1 - x0) * (y1 - y0)) * 0.18 ? 1 : 0;
        }
      }
      return out;
    }

    /** 用对齐变换把 sim 小掩码 warp 到 240×150 坐标系并算 IoU */
    function scoreAt(scale: number, dx960: number, dy960: number): number {
      if (!photoMaskSmall || !simMaskSmall) return 0;
      const dx = dx960 * (RW / CW);
      const dy = dy960 * (RH / CH);
      const cx = RW / 2, cy = RH / 2;
      const warped = new Uint8Array(RW * RH);
      for (let py = 0; py < RH; py++) {
        for (let px = 0; px < RW; px++) {
          // aligned = center + scale*(sim-center) + offset => 反解 sim 坐标
          const sx = cx + (px - cx - dx) / scale;
          const sy = cy + (py - cy - dy) / scale;
          const ix = Math.round(sx);
          const iy = Math.round(sy);
          if (ix >= 0 && ix < RW && iy >= 0 && iy < RH && simMaskSmall[iy * RW + ix]) warped[py * RW + px] = 1;
        }
      }
      return maskIoU(photoMaskSmall, warped);
    }

    // ---------- 主合成 ----------
    function render() {
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#05070b';
      ctx.fillRect(0, 0, CW, CH);
      if (!selectedPhoto) return;

      // 照片（位图可能尚未解码完成时跳过）
      const bm = bitmapCache.get(selectedPhoto.id);
      if (bm) {
        const r = photoRect(selectedPhoto);
        ctx.drawImage(bm, r.x, r.y, r.w, r.h);
      } else {
        getBitmap(selectedPhoto).then(() => render());
        return;
      }

      // 仿真叠加层（960×600 离屏）
      const simOff = document.createElement('canvas');
      simOff.width = CW; simOff.height = CH;
      const sctx = simOff.getContext('2d')!;
      const v = { w: CW, h: CH, scale: Math.min(CW / 330, CH / 175), baseX: CW / 2, baseY: CH * 0.8 };
      paintFlames(sctx, v, simSnap.burner, simResult, 0, false);

      ctx.save();
      ctx.translate(CW / 2 + align.dx, CH / 2 + align.dy);
      ctx.scale(align.scale, align.scale);
      ctx.translate(-CW / 2, -CH / 2);

      if (mode === 'color') {
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = align.opacity;
        ctx.drawImage(simOff, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      } else if (mode === 'mask') {
        const m = extractFlameMask(sctx, CW, CH, 0);
        const mc = document.createElement('canvas');
        mc.width = CW; mc.height = CH;
        const mctx = mc.getContext('2d')!;
        const img = mctx.createImageData(CW, CH);
        for (let i = 0; i < m.length; i++) {
          if (m[i]) {
            img.data[i * 4] = 94; img.data[i * 4 + 1] = 200; img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = Math.round(220 * align.opacity);
          }
        }
        mctx.putImageData(img, 0, 0);
        ctx.drawImage(mc, 0, 0);
      } else {
        // contour：掩码边缘
        const m = extractFlameMask(sctx, CW, CH, 0);
        ctx.strokeStyle = `rgba(126,240,212,${0.9 * align.opacity + 0.1})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let y = 1; y < CH - 1; y += 2) {
          for (let x = 1; x < CW - 1; x += 2) {
            const k = y * CW + x;
            if (m[k] && (!m[k - 1] || !m[k + 1] || !m[k - CW] || !m[k + CW])) {
              ctx.moveTo(x, y);
              // 画小十字/点连边：用 2px 线段近似轮廓
              ctx.lineTo(x + 1.6, y + 0.4);
            }
          }
        }
        ctx.stroke();
      }
      ctx.restore();

      // 评分
      lastScore = scoreAt(align.scale, align.dx, align.dy);
      const pct = (lastScore * 100).toFixed(1);
      const color = lastScore >= 0.7 ? '#5ec8ff' : lastScore >= 0.45 ? '#ffb63d' : '#ff6b6b';
      scoreHud.innerHTML = '';
      scoreHud.appendChild(h('div', { class: 'score-big', style: { color }, text: `${pct}%` }));
      scoreHud.appendChild(h('div', { class: 'score-label', text: '火焰掩码 IoU 吻合度' }));

      renderSavePanel(color, pct);
    }

    function renderSavePanel(color: string, pct: string) {
      saveHost.innerHTML = '';
      const linked = selectedPhoto?.experimentId ? experiments.find((e) => e.id === selectedPhoto!.experimentId) : undefined;
      saveHost.appendChild(h('div', { class: 'kv-grid' },
        h('div', { class: 'kv-row' }, h('span', { class: 'kv-k', text: '当前照片' }), h('span', { class: 'kv-v', text: selectedPhoto?.name ?? '—' })),
        h('div', { class: 'kv-row' }, h('span', { class: 'kv-k', text: '关联试验' }), h('span', { class: 'kv-v', text: linked?.name ?? '未关联（上传照片）' })),
        h('div', { class: 'kv-row' }, h('span', { class: 'kv-k', text: '对齐' }), h('span', { class: 'kv-v', text: `×${align.scale.toFixed(2)} (${align.dx.toFixed(0)},${align.dy.toFixed(0)})` })),
        h('div', { class: 'kv-row' }, h('span', { class: 'kv-k', text: 'IoU' }), h('span', { class: 'kv-v', style: { color }, text: `${pct}%` })),
      ));
      if (linked) {
        const existing = linked.comparison;
        if (existing) {
          saveHost.appendChild(h('div', { class: 'muted-text', text: `已存对比评分 ${(existing.score * 100).toFixed(1)}%（${new Date(existing.alignedAt).toLocaleString('zh-CN', { hour12: false })}）` }));
        }
        saveHost.appendChild(button('把当前对齐与评分写回试验记录', async () => {
          const result: ComparisonResult = {
            score: lastScore, scale: align.scale, offsetX: align.dx, offsetY: align.dy,
            opacity: align.opacity, threshold: align.threshold, mode, alignedAt: Date.now(),
          };
          linked.comparison = result;
          await db.putExperiment(linked);
          toast(`对比结果已写入记录「${linked.name}」`, 'success');
        }, { variant: 'primary', size: 'sm', icon: 'save' }));
      } else {
        saveHost.appendChild(h('div', { class: 'muted-text', text: '上传照片不关联试验记录；可在仿真页/受热页把当前工况另存为记录后再对比。' }));
      }
    }

    /** 粗搜 + 细搜自动对齐（纯掩码 IoU，确定性） */
    function autoAlign() {
      autoBtn.disabled = true;
      autoBtn.textContent = '对齐搜索中…';
      setTimeout(() => {
        let best = { s: 1, dx: 0, dy: 0, score: -1 };
        for (let s = 0.8; s <= 1.251; s += 0.05) {
          for (let dx = -60; dx <= 60; dx += 10) {
            for (let dy = -40; dy <= 40; dy += 8) {
              const sc = scoreAt(Math.round(s * 100) / 100, dx, dy);
              if (sc > best.score) best = { s: Math.round(s * 100) / 100, dx, dy, score: sc };
            }
          }
        }
        for (let s = best.s - 0.04; s <= best.s + 0.041; s += 0.02) {
          for (let dx = best.dx - 10; dx <= best.dx + 10; dx += 2) {
            for (let dy = best.dy - 8; dy <= best.dy + 8; dy += 2) {
              const sc = scoreAt(Math.round(s * 100) / 100, dx, dy);
              if (sc > best.score) best = { s: Math.round(s * 100) / 100, dx, dy, score: sc };
            }
          }
        }
        align.scale = best.s; align.dx = best.dx; align.dy = best.dy;
        scaleRow.setValue(best.s); dxRow.setValue(best.dx); dyRow.setValue(best.dy);
        render();
        autoBtn.disabled = false;
        autoBtn.innerHTML = '';
        autoBtn.appendChild(h('span', { class: 'btn-icon', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5 5L20 6"/></svg>' }));
        autoBtn.appendChild(document.createTextNode('自动对齐（掩码搜索）'));
        toast(`自动对齐完成：IoU ${(best.score * 100).toFixed(1)}%（scale ${best.s.toFixed(2)}）`, best.score > 0.6 ? 'success' : 'warn', 3200);
      }, 30);
    }

    // 当前工作台变化且来源为 current 时实时刷新
    const unsubEngine = engine.subscribe(() => {
      if (simSource === 'current') {
        syncCurrentSim();
      }
    });

    // ---------- 启动 ----------
    rebuildSimMask();
    loadData();

    return () => {
      unsubEngine();
      bitmapCache.forEach((bm) => bm.close?.());
      urlCache.forEach((u) => URL.revokeObjectURL(u));
    };
  },
};
