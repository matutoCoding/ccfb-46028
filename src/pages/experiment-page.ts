/** 试验记录页: 记录列表、实测照片叠加对比、评价、对比报告导出 */
import type { Experiment } from '../sim/types';
import { RATING_LABEL, REGIME_BADGE_CLASS, REGIME_LABEL } from '../sim/types';
import { getAll, put, remove } from '../db/indexeddb';
import { refreshAll } from '../ui/store';
import { downloadText, fmt, h, mount, selectField, toast } from '../ui/dom';
import { makeSyntheticPhoto } from '../db/synthetic-photo';

const view = (): HTMLElement => document.querySelector<HTMLElement>('#view')!;

export function renderExperimentPage(): void {
  const head = h('div', { class: 'page-head' },
    h('h2', {}, '试验记录'),
    h('p', {}, '每组参数与仿真结果快照持久化在 IndexedDB; 支持实测照片叠加对齐、人工评价与对比报告'),
  );

  const listCard = h('div', { class: 'card' });
  const detailCard = h('div', { class: 'card' });
  const compareCard = h('div', { class: 'card' });
  const compareSet = new Set<string>();

  const renderList = (selectedId?: string): void => {
    void getAll<Experiment>('experiments').then((exps) => {
      exps.sort((a, b) => b.createdAt - a.createdAt);
      mount(listCard,
        h('h3', {}, `试验记录 (${exps.length})`,
          h('button', {
            class: 'small ghost',
            onClick: () => exportIndex(exps),
          }, '导出索引 JSON'),
        ),
        ...exps.map((e) => {
          const checked = compareSet.has(e.id);
          return h('div', {
            class: `list-item ${e.id === selectedId ? 'sel' : ''}`,
            onClick: () => renderDetail(e.id),
          },
            h('div', { style: 'display:flex;gap:10px;align-items:center;min-width:0' },
              h('input', {
                type: 'checkbox',
                ...(checked ? { checked: true } : {}),
                style: 'width:auto',
                onClick: (ev: Event) => ev.stopPropagation(),
                onChange: (ev: Event) => {
                  const on = (ev.target as HTMLInputElement).checked;
                  if (on) {
                    if (compareSet.size >= 4) {
                      (ev.target as HTMLInputElement).checked = false;
                      toast('最多选择 4 条进行对比', 'err');
                      return;
                    }
                    compareSet.add(e.id);
                  } else compareSet.delete(e.id);
                  renderCompare();
                },
              }),
              h('div', { style: 'min-width:0' },
                h('div', { class: 'name' }, e.name, ' ',
                  h('span', { class: `badge ${REGIME_BADGE_CLASS[e.result.regime]}` }, REGIME_LABEL[e.result.regime]),
                  e.rating ? h('span', { class: `badge ${e.rating === 'bad' ? 'flash' : e.rating === 'good' ? 'ok' : 'lift'}`, style: 'margin-left:6px' }, RATING_LABEL[e.rating]) : null,
                ),
                h('div', { class: 'meta' }, `${new Date(e.createdAt).toLocaleDateString('zh-CN')} · α=${e.input.primaryAlpha} · ${e.input.heatInput}kW · 效率 ${(e.result.heat.efficiency * 100).toFixed(1)}%`),
              ),
            ),
            h('div', { class: 'list-actions' },
              h('button', {
                class: 'small danger',
                onClick: async (ev: Event) => {
                  ev.stopPropagation();
                  if (!confirm(`删除记录「${e.name}」?`)) return;
                  await remove('experiments', e.id);
                  compareSet.delete(e.id);
                  await refreshAll();
                  renderList();
                  renderCompare();
                  mount(detailCard, h('div', { class: 'empty' }, '选择左侧记录查看详情'));
                },
              }, '删除'),
            ),
          );
        }),
      );
    });
  };

  /* ---------------- 详情 + 叠加对比 ---------------- */
  const renderDetail = (id: string): void => {
    void getExp(id).then((e) => {
      if (!e) return;
      renderList(id);
      const overlayWrap = h('div', { class: 'compare-wrap' });
      const simCanvas = document.createElement('canvas');
      simCanvas.width = 560;
      simCanvas.height = 420;
      const photoImg = h('img', { alt: '实测照片' }) as HTMLImageElement;

      const drawSim = (): void => {
        const ctx = simCanvas.getContext('2d')!;
        ctx.clearRect(0, 0, simCanvas.width, simCanvas.height);
        drawSimProfile(ctx, simCanvas.width, simCanvas.height, e);
      };
      const applyOverlay = (): void => {
        const ov = e.overlay ?? { opacity: 0.5, scale: 1, offsetX: 0, offsetY: 0 };
        photoImg.style.opacity = String(ov.opacity);
        const s = ov.scale;
        photoImg.style.transform = `translate(${ov.offsetX}px, ${ov.offsetY}px) scale(${s})`;
      };
      const refreshPhoto = (): void => {
        if (e.photoDataUrl) {
          photoImg.src = e.photoDataUrl;
          photoImg.style.display = '';
        } else {
          photoImg.style.display = 'none';
        }
        applyOverlay();
      };

      overlayWrap.append(simCanvas, photoImg);
      drawSim();
      refreshPhoto();

      const fileInput = h('input', { type: 'file', accept: 'image/*', style: 'width:auto' }) as HTMLInputElement;
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        if (file.size > 4 * 1024 * 1024) { toast('图片需小于 4MB', 'err'); return; }
        const reader = new FileReader();
        reader.onload = (): void => {
          e.photoDataUrl = String(reader.result);
          void put('experiments', e).then(() => { refreshPhoto(); toast('照片已保存到记录', 'ok'); });
        };
        reader.readAsDataURL(file);
      });

      mount(detailCard,
        h('h3', {}, e.name),
        overlayWrap,
        h('div', { class: 'section-title' }, '照片对齐(实测照片叠加在仿真剖面上)'),
        h('div', { class: 'field-row' },
          slider('照片不透明度', e.overlay?.opacity ?? 0.5, 0, 1, 0.05, (v) => { e.overlay = ov(e, { opacity: v }); applyOverlay(); }),
          slider('照片缩放', e.overlay?.scale ?? 1, 0.5, 1.8, 0.02, (v) => { e.overlay = ov(e, { scale: v }); applyOverlay(); }),
        ),
        h('div', { class: 'field-row' },
          slider('水平偏移', e.overlay?.offsetX ?? 0, -80, 80, 1, (v) => { e.overlay = ov(e, { offsetX: v }); applyOverlay(); }),
          slider('垂直偏移', e.overlay?.offsetY ?? 0, -80, 80, 1, (v) => { e.overlay = ov(e, { offsetY: v }); applyOverlay(); }),
        ),
        h('div', { class: 'btn-row' },
          h('button', { class: 'small', onClick: () => void put('experiments', e).then(() => toast('对齐参数已保存', 'ok')) }, '保存对齐'),
          h('button', { class: 'small ghost', onClick: () => {
            e.photoDataUrl = makeSyntheticPhoto(e.result, e.input.windSpeed, 60);
            void put('experiments', e).then(() => { refreshPhoto(); toast('已重新生成合成照片', 'ok'); });
          } }, '重生成合成照片'),
          h('label', { class: 'small ghost', style: 'cursor:pointer;display:inline-block;padding:5px 10px;border:1px solid var(--border-strong);border-radius:7px' },
            '上传真实照片', fileInput),
        ),
        h('div', { class: 'section-title' }, '人工评价'),
        selectField('评级', e.rating, [
          { value: '', text: '未评价' },
          { value: 'good', text: '合格' },
          { value: 'acceptable', text: '可接受' },
          { value: 'bad', text: '不合格' },
        ], (v) => {
          e.rating = v as Experiment['rating'];
          void put('experiments', e).then(() => { renderList(id); toast('评价已保存', 'ok'); });
        }),
        h('div', { class: 'btn-row' },
          h('button', { onClick: () => exportReport(e) }, '导出单条报告 (HTML)'),
          h('button', { class: 'ghost', onClick: () => downloadText(`${e.name}.json`, JSON.stringify(e, null, 2), 'application/json') }, '导出原始 JSON'),
        ),
      );
    });
  };

  /* ---------------- 多选对比 ---------------- */
  const renderCompare = (): void => {
    void getAll<Experiment>('experiments').then((all) => {
      const picked = all.filter((e) => compareSet.has(e.id));
      if (!picked.length) {
        mount(compareCard, h('h3', {}, '对比报告'), h('div', { class: 'empty' }, '在左侧勾选 2~4 条记录进行参数与结果对比'));
        return;
      }
      const rows: [string, (e: Experiment) => string][] = [
        ['工况', (e) => REGIME_LABEL[e.result.regime]],
        ['一次空气系数 α', (e) => fmt(e.input.primaryAlpha)],
        ['热负荷 (kW)', (e) => fmt(e.input.heatInput)],
        ['风速 (m/s)', (e) => fmt(e.input.windSpeed)],
        ['总焰高 (mm)', (e) => fmt(e.result.flameHeight, 1)],
        ['孔速 (m/s)', (e) => fmt(e.result.mixtureVelocity)],
        ['黄焰指数', (e) => fmt(e.result.sootIndex)],
        ['热效率', (e) => `${(e.result.heat.efficiency * 100).toFixed(1)}%`],
        ['平均热流 (kW/m²)', (e) => fmt(e.result.heat.meanFlux)],
        ['评价', (e) => RATING_LABEL[e.rating]],
      ];
      mount(compareCard,
        h('h3', {}, `对比报告 (${picked.length} 条)`,
          h('button', { class: 'small', onClick: () => exportCompareReport(picked) }, '导出对比 HTML'),
        ),
        h('div', { class: 'scroll-x' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, '指标'), ...picked.map((e) => h('th', {}, e.name)))),
          h('tbody', {}, ...rows.map(([label, fn]) =>
            h('tr', {}, h('td', {}, label), ...picked.map((e) => h('td', { class: 'num' }, fn(e)))))),
        )),
      );
    });
  };

  renderList();
  mount(detailCard, h('div', { class: 'empty' }, '选择左侧记录查看详情与照片叠加'));
  renderCompare();
  mount(view(), head, h('div', { class: 'grid grid-side' },
    listCard,
    h('div', { class: 'grid' }, detailCard, compareCard),
  ));
}

/* ---------------- helpers ---------------- */

function ov(e: Experiment, patch: Partial<NonNullable<Experiment['overlay']>>): Experiment['overlay'] {
  return { opacity: 0.5, scale: 1, offsetX: 0, offsetY: 0, ...e.overlay, ...patch };
}

async function getExp(id: string): Promise<Experiment | undefined> {
  const all = await getAll<Experiment>('experiments');
  return all.find((e) => e.id === id);
}

function slider(label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void): HTMLElement {
  const val = h('span', { class: 'val' }, String(value));
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) }) as HTMLInputElement;
  input.addEventListener('input', () => {
    val.textContent = input.value;
    onChange(Number(input.value));
  });
  return h('div', { class: 'field' }, h('label', {}, h('span', {}, label), val), input);
}

/** 在 canvas 上绘制与仿真结果一致的 2D 火焰剖面(确定性, 复用结果数据) */
function drawSimProfile(ctx: CanvasRenderingContext2D, W: number, H: number, e: Experiment): void {
  const r = e.result;
  ctx.fillStyle = '#07090c';
  ctx.fillRect(0, 0, W, H);
  const baseY = H * 0.82;
  const k = (H * 0.66) / Math.max(r.field.sizeMM[1], 1);
  const cx = W / 2;
  // 炉头
  ctx.fillStyle = '#2a3037';
  ctx.beginPath();
  ctx.ellipse(cx, baseY, r.field.sizeMM[0] * 0.3 * k, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  // 火焰锥(内外环)
  const [cr, cg, cb] = r.flameColor;
  for (const ring of r.rings) {
    const radius = (ring.zone === 'inner' ? r.field.sizeMM[0] * 0.1 : r.field.sizeMM[0] * 0.26) * k;
    const hgt = ring.flameHeight * k;
    const grad = ctx.createLinearGradient(cx, baseY, cx, baseY - hgt);
    grad.addColorStop(0, `rgba(${cr * 255},${cg * 255},${cb * 255},0.85)`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - radius, baseY);
    ctx.quadraticCurveTo(cx - radius * 0.5, baseY - hgt * 0.6, cx - radius * 0.18, baseY - hgt);
    ctx.lineTo(cx + radius * 0.18, baseY - hgt);
    ctx.quadraticCurveTo(cx + radius * 0.5, baseY - hgt * 0.6, cx + radius, baseY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#9aa7b4';
  ctx.font = '12px Consolas';
  ctx.fillText(`SIM PROFILE · ${REGIME_LABEL[r.regime]} · 焰高 ${r.flameHeight.toFixed(1)}mm`, 12, 20);
}

function exportIndex(exps: Experiment[]): void {
  const index = exps.map((e) => ({
    id: e.id, name: e.name, createdAt: e.createdAt, rating: e.rating,
    regime: e.result.regime, input: e.input, efficiency: e.result.heat.efficiency,
  }));
  downloadText('experiment-index.json', JSON.stringify(index, null, 2), 'application/json');
}

function reportHTML(e: Experiment): string {
  const r = e.result;
  const ringRows = r.rings.map((x) =>
    `<tr><td>${x.zone === 'inner' ? '内环' : '外环'}</td><td>${x.portCount}</td><td>${x.jetVelocity.toFixed(2)}</td><td>${x.flameHeight.toFixed(1)}</td><td>${REGIME_LABEL[x.regime]}</td><td>${x.margin.toFixed(3)}</td></tr>`).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${e.name} 试验报告</title>
<style>body{font-family:"Segoe UI","Microsoft YaHei",sans-serif;max-width:900px;margin:30px auto;color:#1c232d}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #bbb;padding:7px 10px;text-align:left}
h1{font-size:22px}h2{font-size:16px;margin-top:26px}.badge{padding:2px 10px;border-radius:20px;background:#e8f1ff}
img{max-width:100%;border:1px solid #ccc;border-radius:8px}.muted{color:#666;font-size:12px}</style></head><body>
<h1>火焰仿真试验报告 — ${e.name}</h1>
<p class="muted">生成时间 ${new Date().toLocaleString('zh-CN')} · 记录创建 ${new Date(e.createdAt).toLocaleString('zh-CN')}</p>
<h2>工况结论</h2><p><span class="badge">${REGIME_LABEL[r.regime]}</span> 人工评价: ${RATING_LABEL[e.rating]}</p>
<h2>输入参数</h2><table><tr><th>一次空气系数 α</th><td>${e.input.primaryAlpha}</td><th>热负荷</th><td>${e.input.heatInput} kW</td></tr>
<tr><th>风速</th><td>${e.input.windSpeed} m/s</td><th>锅底高度/直径</th><td>${e.input.potHeight}mm / ${e.input.potDiameter}mm</td></tr></table>
<h2>分环带结果</h2><table><thead><tr><th>环带</th><th>孔数</th><th>孔速 m/s</th><th>焰高 mm</th><th>工况</th><th>裕度</th></tr></thead><tbody>${ringRows}</tbody></table>
<h2>受热与效率</h2><table><tr><th>热效率</th><td>${(r.heat.efficiency * 100).toFixed(1)}%</td><th>有效受热功率</th><td>${r.heat.absorbedKW.toFixed(2)} kW</td></tr>
<tr><th>平均热流</th><td>${r.heat.meanFlux.toFixed(2)} kW/m²</td><th>峰值热流</th><td>${r.heat.peakFlux.toFixed(2)} kW/m²</td></tr></table>
<h2>判定依据</h2><ul>${r.reasons.map((x) => `<li>${x}</li>`).join('')}</ul>
<h2>备注</h2><p>${e.note || '—'}</p>
${e.photoDataUrl ? `<h2>实测照片</h2><img src="${e.photoDataUrl}" alt="photo">` : ''}
<p class="muted">本报告由燃气灶火焰形态仿真与检测系统生成, 仿真为工程经验关联式标定模型。</p></body></html>`;
}

function exportReport(e: Experiment): void {
  downloadText(`${e.name}-report.html`, reportHTML(e), 'text/html');
  toast('HTML 报告已导出', 'ok');
}

function exportCompareReport(picked: Experiment[]): void {
  const body = picked.map((e) => reportHTML(e).replace(/^[\s\S]*<body>/, '').replace(/<\/body>[\s\S]*$/, '')).join('<hr>');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>对比报告</title>
<style>body{font-family:"Segoe UI","Microsoft YaHei",sans-serif;max-width:960px;margin:30px auto;color:#1c232d}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #bbb;padding:7px 10px}
hr{margin:40px 0;border:none;border-top:2px solid #4f9cff}</style></head><body>
<h1>多记录对比报告 (${picked.length} 条)</h1>${body}</body></html>`;
  downloadText('compare-report.html', html, 'text/html');
  toast('对比报告已导出', 'ok');
}
