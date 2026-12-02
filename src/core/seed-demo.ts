// 首次启动时生成 15 组确定性演示试验（3 炉头 × 2 气源，覆盖四类工况），
// 每组含完整参数快照、仿真结果、缩略图与合成“实测照片”，写入 IndexedDB。
import { SEED_SCENARIOS, buildScenarioParams } from './data';
import { evaluateParams } from './physics';
import { idbBulkPutRecords, idbCountRecords, idbGetAllRecords, idbClearRecords } from './db';
import { makeThumbDataUrl } from '../render/flame2d';
import { generateSyntheticPhotoBlob } from '../render/photo';
import { REGIME_META, type ExperimentRecord } from './types';

const BASE_TIME = new Date(2026, 10, 18, 9, 5).getTime(); // 2026-11-18 起的实验室排期

export async function seedDemoRecords(force = false, onProgress?: (done: number, total: number) => void): Promise<ExperimentRecord[]> {
  const count = await idbCountRecords();
  if (count > 0 && !force) return idbGetAllRecords();
  if (force) await idbClearRecords();

  const recs: ExperimentRecord[] = [];
  const total = SEED_SCENARIOS.length;
  for (let i = 0; i < total; i++) {
    const s = SEED_SCENARIOS[i];
    const params = buildScenarioParams(s);
    const result = evaluateParams(params);
    // 缩略图（确定性渲染）
    let thumbDataUrl = '';
    try {
      thumbDataUrl = makeThumbDataUrl(params, result);
    } catch (e) {
      console.warn('缩略图生成失败', e);
    }
    // 合成标定实测照片
    let photoBlob: Blob | undefined;
    try {
      photoBlob = await generateSyntheticPhotoBlob(
        params,
        result,
        params.seed,
        `SEED-${String(i + 1).padStart(2, '0')} ${params.gas.kind === 'lpg' ? 'LPG' : 'NG'}`,
      );
    } catch (e) {
      console.warn('合成照片生成失败', e);
    }
    recs.push({
      id: `seed-${s.key}`,
      name: s.name,
      createdAt: BASE_TIME + i * 47 * 60 * 1000,
      scenario: s.key,
      builtinSeed: true,
      params,
      result,
      thumbDataUrl,
      photoBlob,
      photoName: `synthetic-${s.key}.jpg`,
      photoKind: 'synthetic',
      note: s.note,
      tags: [params.burner.model, params.gas.name, REGIME_META[result.regime].label],
    });
    onProgress?.(i + 1, total);
  }
  await idbBulkPutRecords(recs);
  return recs.sort((a, b) => b.createdAt - a.createdAt);
}
