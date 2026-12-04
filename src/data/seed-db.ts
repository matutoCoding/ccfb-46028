// ============================================================
// 首次启动播种：3 炉头 + 2 气源写入目录表；10 条种子试验记录
// 写入 experiments 表，并为每条生成合成实测照片写入 photos 表。
// 已有数据时不重复播种（用户的修改/记录优先）。
// ============================================================
import type { PhotoAsset } from '../core/types';
import {
  STORE,
  idbCount,
  savePhoto,
  saveRecord,
  upsertBurner,
  upsertGas,
} from '../db/idb';
import { SEED_BURNERS, SEED_GASES } from './catalog';
import { buildSeedRecords } from './seed-records';
import { synthesizePhoto } from '../render/photo-synth';

export async function seedDatabaseIfNeeded(onProgress?: (msg: string) => void): Promise<void> {
  const burnerCount = await idbCount(STORE.burners);
  if (burnerCount === 0) {
    onProgress?.('写入炉头目录（3 种）…');
    for (const b of SEED_BURNERS) await upsertBurner(structuredClone(b));
  }

  const gasCount = await idbCount(STORE.gases);
  if (gasCount === 0) {
    onProgress?.('写入气源目录（天然气 / 液化气）…');
    for (const g of SEED_GASES) await upsertGas(structuredClone(g));
  }

  const recCount = await idbCount(STORE.experiments);
  if (recCount === 0) {
    onProgress?.('由仿真引擎计算 10 组种子试验…');
    const records = buildSeedRecords();
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      await saveRecord(rec);
      if (rec.photoId) {
        onProgress?.(`生成合成实测照片 ${i + 1}/${records.length}…`);
        try {
          const photo = await synthesizePhoto(rec.result);
          const asset: PhotoAsset = {
            id: rec.photoId,
            recordId: rec.id,
            blob: photo.blob,
            kind: 'synthetic',
            width: photo.width,
            height: photo.height,
            createdAt: rec.createdAt,
          };
          await savePhoto(asset);
        } catch (err) {
          console.warn('合成照片失败，跳过', rec.id, err);
        }
      }
    }
  }
}
