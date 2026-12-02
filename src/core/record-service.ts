// 试验记录保存服务：当前草稿 -> 确定性结果 -> 缩略图 -> IndexedDB
import { store } from '../state/store';
import { evaluateParams } from './physics';
import { idbPutRecord } from './db';
import { makeThumbDataUrl } from '../render/flame2d';
import { uid } from './rng';
import type { ExperimentRecord } from './types';

export interface SaveRecordOpts {
  name: string;
  note?: string;
  photoBlob?: Blob;
  photoName?: string;
  photoKind?: 'synthetic' | 'upload';
}

export async function saveDraftRecord(opts: SaveRecordOpts): Promise<ExperimentRecord> {
  const params = structuredClone(store.draft);
  const result = evaluateParams(params);
  const thumbDataUrl = makeThumbDataUrl(params, result);
  const rec: ExperimentRecord = {
    id: uid('rec'),
    name: opts.name,
    createdAt: Date.now(),
    params,
    result,
    thumbDataUrl,
    photoBlob: opts.photoBlob,
    photoName: opts.photoName,
    photoKind: opts.photoKind,
    note: opts.note,
    tags: [params.burner.model, params.gas.name, '当前工况'],
  };
  await idbPutRecord(rec);
  store.upsertRecord(rec);
  return rec;
}

/** 下载 JSON 备份 */
export function downloadJson(records: ExperimentRecord[], filename: string): void {
  const payload = records.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: new Date(r.createdAt).toISOString(),
    scenario: r.scenario,
    note: r.note,
    params: r.params,
    result: r.result,
    photoName: r.photoName ?? null,
  }));
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
