/**
 * exporter —— 导出 pet.json / spritesheet / zip 包。
 *
 * 设计：调用方先从 PetDB 取出 meta + 每态帧，再传入本模块，
 * 保持导出层与存储层解耦（Exporter ..> spriteComposer / AssetPipeline）。
 *
 * zip 内部路径（共享知识 #6）：pets/{pet-id}/pet.json + pets/{pet-id}/spritesheet.webp
 *
 * v1.2 变更：
 *  - 动态行：rows / height 随 buildPetConfig 自动生效（各状态 ceil(帧数/8) 之和）。
 *  - Codex 兼容导出（T07）：超 COLS(8) 帧的状态均匀降采样回 8 帧，保证外部 Codex Pet 可加载。
 */
import JSZip from 'jszip';
import type { Frame, PetConfig, PetMeta, PetState } from '../types';
import { COLS, ZIP_ROOT } from '../constants/pet';
import { compose } from '../assets/spriteComposer';
import { buildPetConfig } from '../assets/AssetPipeline';

/** 导出选项。 */
export interface ExportOptions {
  /** Codex 兼容导出：超 COLS(8) 帧的状态降采样回 8 帧，保证外部 Codex Pet 可加载。 */
  codexCompat?: boolean;
}

/** 均匀抽 n 帧的下标（k=0..n-1）：round(k*(len-1)/(n-1))。 */
function uniformIndices(len: number, n: number): number[] {
  if (len <= 0) return [];
  if (n <= 1) return [0];
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push(Math.round((k * (len - 1)) / (n - 1)));
  return out;
}

/** 将单态帧降采样到 ≤targetN 帧（默认 COLS=8，Codex 列上限）。超阈值才抽，否则原样返回。 */
export function downsampleStateFrames(frames: Frame[], targetN: number = COLS): Frame[] {
  if (frames.length <= targetN) return frames;
  return uniformIndices(frames.length, targetN).map((i) => frames[i]);
}

/**
 * 计算 Codex 兼容帧集：超 COLS(8) 帧状态降采样回 8；返回新 Map 与是否发生变更。
 */
export function downsampleForCodex(
  frames: Map<PetState, Frame[]>,
): { frames: Map<PetState, Frame[]>; changed: boolean } {
  let changed = false;
  const out = new Map<PetState, Frame[]>();
  for (const [state, arr] of frames) {
    const ds = downsampleStateFrames(arr, COLS);
    if (ds.length !== arr.length) changed = true;
    out.set(state, ds);
  }
  return { frames: out, changed };
}

/** 拼合并导出精灵图 Blob（webp，失败回退 png）。动态高度随 computeStateLayout 生效。 */
export async function buildSpriteSheet(
  frames: Map<PetState, Frame[]>,
  opts?: ExportOptions,
  lookFrames?: Frame[],
): Promise<Blob> {
  const eff = opts?.codexCompat ? downsampleForCodex(frames).frames : frames;
  return compose(eff, lookFrames);
}

/** 生成 PetConfig（pet.json 结构）。 */
export function buildConfig(
  meta: PetMeta,
  frames: Map<PetState, Frame[]>,
  opts?: ExportOptions,
  lookFrames?: Frame[],
): PetConfig {
  const eff = opts?.codexCompat ? downsampleForCodex(frames).frames : frames;
  return buildPetConfig(meta, eff, lookFrames);
}

/** 导出 pet.json 文本 Blob。 */
export async function buildPetJsonBlob(
  meta: PetMeta,
  frames: Map<PetState, Frame[]>,
  opts?: ExportOptions,
  lookFrames?: Frame[],
): Promise<Blob> {
  const config = buildConfig(meta, frames, opts, lookFrames);
  return new Blob([JSON.stringify(config, null, 2)], {
    type: 'application/json',
  });
}

/** 打包 zip（pets/{pet-id}/pet.json + spritesheet.webp）。 */
export async function exportZip(
  meta: PetMeta,
  frames: Map<PetState, Frame[]>,
  opts?: ExportOptions,
  lookFrames?: Frame[],
): Promise<Blob> {
  const eff = opts?.codexCompat ? downsampleForCodex(frames).frames : frames;
  const sheetBlob = await compose(eff, lookFrames);
  const config = buildPetConfig(meta, eff, lookFrames);
  const zip = new JSZip();
  const folder = zip.folder(`${ZIP_ROOT}/${meta.id}`);
  if (!folder) throw new Error('创建 zip 文件夹失败');
  folder.file('pet.json', JSON.stringify(config, null, 2));
  folder.file(config.spriteSheet.file, sheetBlob);
  return zip.generateAsync({ type: 'blob' });
}

/** 触发浏览器下载。 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
