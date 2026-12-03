// 试验记录页：记录列表、实测照片叠加对比、多记录对比报告导出
import { deleteRecord, getState, saveRecord } from '../state';
import type { ExperimentRecord, PhotoRef } from '../types';
import { conditionLabel, downloadText, fmt, h, uid } from '../util';
import { btn, card, conditionBadge, emptyHint, table, toast } from '../ui';

/** 读取本地图片为 dataURL（压缩到最长边 900px，控制 IndexedDB 体积） */
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 900;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = reject;
    img.src = url;
  });
}

/** 照片叠加对比视图：底部仿真火焰示意 + 可调透明度的实拍照片 */
function comparisonView(rec: Record<string, unknown> | ExperimentRecord): HTMLElement {
  const r = rec as ExperimentRecord;
  const wrap = h('div', { className: 'comparison' });
  const stage = h('div', { className: 'comparison-stage' });
  const canvas = h('canvas', { className: 'comparison-canvas' }) as HTMLCanvasElement;
  stage.appendChild(canvas);

  const photoLayers: HTMLImageElement[] = [];
  const rebuildLayers = () => {
    stage.querySelectorAll('.photo-layer').forEach((n) => n.remove());
    photoLayers.length = 0;
    for (const p of r.photos) {
      const img = h('img', { className: 'photo-layer' }) as HTMLImageElement;
      img.src = p.dataUrl;
      img.style.opacity = String(p.opacity);
      img.style.transform = `translate(${p.offsetX}px, ${p.offsetY}px) scale(${p.scale})`;
      img.style.left = '50%';
      img.style.top = '55%';
      stage.appendChild(img);
      photoLayers.push(img);
    }
  };

  // 仿真侧：用结果画 2D 火焰基准图（与 fallback 同源数据）
  const drawSim = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 560;
    const H = 380;
    canvas.style.width = '100%';
    canvas.style.aspectRatio = `${W}/${H}`;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0c0f16';
    ctx.fillRect(0, 0, W, H);
    const groundY = H * 0.8;
    const cx = W / 2;
    const scale = Math.min(W / 320, H / 240);
    const toX = (mm: number) => cx + mm * scale;
    const toY = (mm: number) => groundY - mm * scale;

    ctx.fillStyle = '#4a4640';
    ctx.beginPath();
    ctx.ellipse(cx, groundY, 70 * scale, 9 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    for (const ring of r.result.rings) {
      const yellow = ring.condition === 'yellow' || r.result.yellowIndex >= 0.5;
      const color = yellow ? 'rgba(255,183,56,0.8)' : 'rgba(80,150,255,0.75)';
      for (const side of [-1, 1]) {
        const bx = toX(side * ring.radius);
        const baseY = toY(ring.liftoffGap);
        const tipY = toY(ring.flameHeight + ring.liftoffGap);
        const baseW = ring.portDiameter * 3 * scale;
        const grad = ctx.createLinearGradient(bx, baseY, bx, tipY);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(40,80,200,0.05)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx - baseW, baseY);
        ctx.quadraticCurveTo(bx - baseW * 0.4, (baseY + tipY) / 2, bx, tipY);
        ctx.quadraticCurveTo(bx + baseW * 0.4, (baseY + tipY) / 2, bx + baseW, baseY);
        ctx.closePath();
        ctx.fill();
      }
    }
    const potY = toY(r.input.potDistance);
    ctx.strokeStyle = 'rgba(210,210,220,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(toX(-105), potY);
    ctx.lineTo(toX(105), potY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '12px system-ui';
    ctx.fillText(`仿真基准 · ${conditionLabel(r.result.condition)} · 指纹 ${r.result.fingerprint}`, 10, 18);
  };

  const controls = h('div', { className: 'photo-controls' });
  const fileInput = h('input', { type: 'file', accept: 'image/*' }) as HTMLInputElement;
  fileInput.style.display = 'none';
  const uploadBtn = btn('📷 上传实测照片');
  uploadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const dataUrl = await readImage(file);
    const photo: PhotoRef = {
      id: uid('photo'),
      name: file.name,
      dataUrl,
      opacity: 0.55,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
    };
    r.photos.push(photo);
    await saveRecord(r);
    rebuildLayers();
    buildPhotoControls();
    toast('照片已附加到记录');
  });

  const buildPhotoControls = () => {
    controls.innerHTML = '';
    if (r.photos.length === 0) {
      controls.appendChild(h('p', { className: 'sub', text: '暂无实测照片。上传后可调节透明度、缩放与平移，与仿真火焰叠加比对。' }));
      return;
    }
    for (const [i, p] of r.photos.entries()) {
      const op = h('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: String(p.opacity) }) as HTMLInputElement;
      const sc = h('input', { type: 'range', min: '0.3', max: '2.5', step: '0.05', value: String(p.scale) }) as HTMLInputElement;
      const ox = h('input', { type: 'range', min: '-120', max: '120', step: '2', value: String(p.offsetX) }) as HTMLInputElement;
      const oy = h('input', { type: 'range', min: '-120', max: '120', step: '2', value: String(p.offsetY) }) as HTMLInputElement;
      const sync = async () => {
        p.opacity = Number(op.value);
        p.scale = Number(sc.value);
        p.offsetX = Number(ox.value);
        p.offsetY = Number(oy.value);
        rebuildLayers();
        await saveRecord(r);
      };
      for (const el of [op, sc, ox, oy]) el.addEventListener('input', sync);
      const del = btn('移除', 'danger');
      del.addEventListener('click', async () => {
        r.photos.splice(i, 1);
        await saveRecord(r);
        rebuildLayers();
        buildPhotoControls();
      });
      controls.appendChild(
        h('div', { className: 'photo-item' },
          h('div', { className: 'photo-item-head' }, h('strong', { text: p.name }), del),
          h('div', { className: 'photo-slider' }, h('span', { text: '透明度' }), op),
          h('div', { className: 'photo-slider' }, h('span', { text: '缩放' }), sc),
          h('div', { className: 'photo-slider' }, h('span', { text: '水平偏移' }), ox),
          h('div', { className: 'photo-slider' }, h('span', { text: '垂直偏移' }), oy),
        ),
      );
    }
  };

  wrap.append(
    stage,
    h('div', { className: 'comparison-side' },
      h('div', { className: 'comparison-actions' }, uploadBtn, fileInput),
      controls,
    ),
  );
  setTimeout(() => {
    drawSim();
    rebuildLayers();
    buildPhotoControls();
  }, 30);
  return wrap;
}

function detail(rec: ExperimentRecord, onClose: () => void): HTMLElement {
  const wrap = h('div', { className: 'editor-overlay' }, h('div', { className: 'editor-modal wide record-modal' }));
  const modal = wrap.firstElementChild as HTMLElement;
  const { snapshot: snap, result: res, input } = rec;

  const paramRows = table(
    ['项目', '数值'],
    [
      ['炉头', `${snap.burner.name} (${snap.burner.model})`],
      ['气源', `${snap.gas.name} ${snap.gas.code}，热值 ${snap.gas.calorificValue} MJ/m³`],
      ['火孔布置', snap.layout.name],
      ['一次空气系数 λ', String(input.primaryAirRatio)],
      ['环境风速', `${input.windSpeed} m/s`],
      ['锅底高度', `${input.potDistance} mm`],
      ['热输入', `${fmt(res.heatInput, 2)} kW`],
      ['模型版本 / 指纹', `${res.modelVersion} / ${res.fingerprint}`],
    ],
  );
  const ringRows = table(
    ['火孔环', '孔径×孔数', '出口流速 m/s', '回火限', '离焰限', '火焰高度 mm', '黄焰指数', '工况'],
    res.rings.map((r) => [
      r.name,
      `φ${r.portDiameter}×${r.portCount}`,
      fmt(r.exitVelocity, 2),
      fmt(r.flashbackLimit, 2),
      fmt(r.liftoffLimit, 2),
      fmt(r.flameHeight, 1),
      fmt(r.yellowIndex, 2),
      h('span', {}, conditionBadge(r.condition)) as unknown as string,
    ]),
  );

  const close = btn('关闭');
  close.addEventListener('click', onClose);
  modal.append(
    h('h3', { text: rec.name }),
    h('p', { className: 'sub', text: `${new Date(rec.createdAt).toLocaleString('zh-CN')} · ${rec.note ?? ''}` }),
    card('输入参数', paramRows),
    card('分环仿真结果', ringRows),
    card('实测照片叠加对比', comparisonView(rec)),
    h('div', { className: 'modal-actions' }, close),
  );
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) onClose();
  });
  return wrap;
}

/** 多记录对比报告（Markdown，含参数、工况、指标与判定依据） */
function buildReport(recs: ExperimentRecord[]): string {
  const lines: string[] = [];
  lines.push('# 燃气灶火焰仿真对比报告');
  lines.push('');
  lines.push(`生成时间：${new Date().toLocaleString('zh-CN')}　模型版本：${recs[0]?.result.modelVersion ?? '—'}`);
  lines.push('');
  lines.push('## 1. 工况与总指标对比');
  lines.push('');
  lines.push('| 试验 | 炉头 | 气源 | λ | 风速 m/s | 综合工况 | 热效率 | 有效受热 kW | 峰值热流 kW/m² | 指纹 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of recs) {
    lines.push(
      `| ${r.name} | ${r.snapshot.burner.model} | ${r.snapshot.gas.code} | ${r.input.primaryAirRatio} | ${r.input.windSpeed} | ${conditionLabel(r.result.condition)} | ${fmt(r.result.efficiency * 100, 1)}% | ${fmt(r.result.usefulHeat, 2)} | ${fmt(r.result.peakFlux, 1)} | ${r.result.fingerprint} |`,
    );
  }
  lines.push('');
  lines.push('## 2. 分环判定依据');
  lines.push('');
  for (const r of recs) {
    lines.push(`### ${r.name}`);
    lines.push('');
    lines.push('| 火孔环 | 出口流速 m/s | 回火临界 | 离焰临界 | 火焰高度 mm | 黄焰指数 | 判定 |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const ring of r.result.rings) {
      lines.push(
        `| ${ring.name} | ${fmt(ring.exitVelocity, 2)} | ${fmt(ring.flashbackLimit, 2)} | ${fmt(ring.liftoffLimit, 2)} | ${fmt(ring.flameHeight, 1)} | ${fmt(ring.yellowIndex, 2)} | ${conditionLabel(ring.condition)} |`,
      );
    }
    lines.push('');
  }
  lines.push('## 3. 火孔布置参数');
  lines.push('');
  for (const r of recs) {
    const desc = r.snapshot.layout.rings
      .map((x) => `${x.name}(R${x.radius} φ${x.portDiameter}×${x.portCount} 倾${fmt((x.tiltRad * 180) / Math.PI, 0)}°)`)
      .join('；');
    lines.push(`- **${r.name}**：${desc}`);
  }
  lines.push('');
  lines.push('> 本报告由浏览器端仿真系统自动生成，所有结果为输入参数的确定性推导；同参数重复仿真指纹不变。');
  return lines.join('\n');
}

export function renderRecords(): HTMLElement {
  const s = getState();
  const page = h('div', { className: 'page' });
  page.appendChild(
    h('div', { className: 'page-head' },
      h('div', {}, h('h2', { text: '试验记录' }),
        h('p', { text: '每组参数与仿真结果随记录持久化到 IndexedDB，支持实测照片叠加与多记录对比报告' })),
    ),
  );

  if (s.records.length === 0) {
    page.appendChild(emptyHint('暂无试验记录，请到火焰仿真页保存'));
    return page;
  }

  const selected = new Set<string>();
  const reportBtn = btn('📊 生成对比报告（勾选记录）', 'primary');
  reportBtn.addEventListener('click', () => {
    const recs = s.records.filter((r) => selected.has(r.id));
    if (recs.length < 2) return toast('请至少勾选两条记录', 'err');
    downloadText(`火焰仿真对比报告_${Date.now()}.md`, buildReport(recs), 'text/markdown');
    toast('对比报告已导出');
  });
  page.appendChild(h('div', { className: 'page-actions' }, reportBtn));

  const rows: (string | Node)[][] = s.records.map((r) => {
    const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
    cb.addEventListener('change', () => {
      if (cb.checked) selected.add(r.id);
      else selected.delete(r.id);
    });
    const open = btn('详情/对比');
    open.addEventListener('click', () => {
      const live = getState().records.find((x) => x.id === r.id) ?? r;
      document.body.appendChild(detail(live, () => {
        document.querySelectorAll('.editor-overlay').forEach((n) => n.remove());
      }));
    });
    const del = btn('删除', 'danger');
    del.addEventListener('click', async () => {
      if (!confirm(`确认删除记录「${r.name}」？照片将一并删除。`)) return;
      await deleteRecord(r.id);
      toast('记录已删除');
    });
    return [
      cb as unknown as string,
      h('div', {}, h('strong', { text: r.name }), h('div', { className: 'sub', text: new Date(r.createdAt).toLocaleString('zh-CN') })) as unknown as string,
      `${r.snapshot.burner.model} / ${r.snapshot.gas.code}`,
      `λ=${r.input.primaryAirRatio} 风${r.input.windSpeed}m/s`,
      h('span', {}, conditionBadge(r.result.condition)) as unknown as string,
      `${fmt(r.result.efficiency * 100, 1)}%`,
      `${fmt(r.result.peakFlux, 0)}`,
      h('span', { className: 'mono sub', text: r.result.fingerprint }) as unknown as string,
      r.photos.length ? `📷 ${r.photos.length}` : '—',
      h('div', { className: 'row-actions' }, open, del) as unknown as string,
    ];
  });

  page.appendChild(card(
    `记录列表（${s.records.length} 组）`,
    table(['选', '试验', '炉头/气源', '关键参数', '工况', '热效率', '峰值热流', '指纹', '照片', '操作'], rows),
  ));
  return page;
}
