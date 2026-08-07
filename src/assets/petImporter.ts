/**
 * petImporter —— 一键导入宠物包（zip）。
 *
 * 支持两种 zip 格式：
 *   1) App 原生 zip（即本项目的导出格式）：
 *        pets/{id}/pet.json（完整 PetConfig）+ pets/{id}/spritesheet.webp
 *        格式判定：pet.json 同时含 `spriteSheet` 与 `states` → 原生
 *   2) petdex / Hatch Pet zip（用户从 https://petdex.dev 下载，或用 ChatGPT 桌面 Hatch Pet 技能生成）：
 *        pet.json（简化：{ id, displayName, description, spritesheetPath, spriteVersionNumber? }）
 *        + spritesheet.webp（平铺在根，宽恒为 1536；行数可变：标准 9 行 1872，Hatch Pet v2 为 11 行 2288）
 *        + （可选）validation.json：含每格 cell→state 的权威映射，优先于逐格 alpha 检测
 *        格式判定：否则 → petdex
 *
 * 兼容性要点（v2.4 修正）：
 *   - 不再硬性要求 1536×1872；仅校验宽度 1536，行数按 actualRows=高/208 计算。
 *   - 优先读取 validation.json 的 cells（state 名与本项目 STATE_ORDER 完全一致，前 9 行即 idle…review），
 *     第 10/11 行 look-* 等扩展态本项目无对应状态，自动忽略。
 *   - 无 validation.json 时回退到逐格 alpha 检测（行号 i 对应 STATE_ORDER[i]），最多取 9 行。
 *   - 对可能存在的品红(#FF00FF)色度键背景自动抠透明，兼容 petdex 旧渲染管线产物。
 *
 * 设计：解析与裁切与存储解耦；核心算法（detectFrameCounts）为纯函数，便于测试；
 *   依赖（图片加载 / alpha 读取 / 裁切）可注入，浏览器走 canvas 默认实现，测试注入 fake。
 */
import JSZip from 'jszip';
import {
  COLS,
  DEFAULT_FPS,
  FRAME_H,
  FRAME_W,
  ROWS,
  SCHEMA_VERSION,
  SHEET_H,
  SHEET_W,
  STATE_ORDER,
  makePetId,
} from '../constants/pet';
import type { PetState } from '../constants/pet';
import type { Frame, PetConfig, PetMeta } from '../types';
import { buildPetConfig } from './AssetPipeline';
import { blobToImage, canvasToBlob } from '../utils/canvas';
import { db } from '../storage/db';

/** 非透明像素比例低于该阈值即判定为"空帧"。 */
export const EMPTY_ALPHA_RATIO_THRESHOLD = 0.01;

/** 导入错误（携带中文用户提示）。 */
export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

/** 逐格 alpha 比例读取器：(row, col) → 非透明像素比例 0..1。 */
export interface CellAlphaReader {
  ratio(row: number, col: number): number;
}

/** 导入依赖（可注入，便于测试与特殊运行环境）。 */
export interface ImporterDeps {
  /** 由图片 Blob 加载为 HTMLImageElement。 */
  loadImage(file: Blob): Promise<HTMLImageElement>;
  /** 由精灵图构建逐格 alpha 读取器（浏览器：canvas.getImageData）。 */
  makeAlphaReader(img: HTMLImageElement): CellAlphaReader;
  /** 从精灵图裁切单个单元格为 Frame（浏览器：canvas + toBlob）。chromaKey 为 true 时抠除品红背景。 */
  sliceCell(
    img: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
    chromaKey?: boolean,
  ): Promise<Frame>;
}

/** 导入结果（含 config 与逐态帧，供写入 IndexedDB）。 */
export interface ImportedPet {
  config: PetConfig;
  frames: Map<PetState, Frame[]>;
  /** 16 向 look 转头帧（Hatch Pet v2 第 9/10 行的素材；标准 9 行图为空数组）。 */
  lookFrames: Frame[];
}

// ---------------------------------------------------------------------------
// 浏览器默认依赖实现
// ---------------------------------------------------------------------------

const browserDeps: ImporterDeps = {
  loadImage: (file) => blobToImage(file),
  makeAlphaReader: (img) => makeCanvasAlphaReader(img),
  sliceCell: (img, x, y, w, h, chromaKey) => sliceCellToFrame(img, x, y, w, h, chromaKey),
};

/** 在精灵图上按下标裁切单格为 Frame（192×208）。chromaKey 为 true 时抠除品红(#FF00FF)背景。 */
async function sliceCellToFrame(
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  chromaKey = false,
): Promise<Frame> {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImportError('无法创建精灵图裁切画布上下文');
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);

  if (chromaKey) {
    // petdex / Hatch Pet 可能用纯品红作色度键背景，统一抠成透明。
    try {
      const data = ctx.getImageData(0, 0, w, h);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        const r = px[i], g = px[i + 1], b = px[i + 2];
        if (r > 200 && g < 60 && b > 200) px[i + 3] = 0;
      }
      ctx.putImageData(data, 0, 0);
    } catch {
      /* 跨域污染等异常时跳过抠图，保持原样 */
    }
  }

  let blob = await canvasToBlob(canvas, 'image/webp');
  if (!blob) blob = await canvasToBlob(canvas, 'image/png');
  if (!blob) throw new ImportError('精灵图裁切失败（canvas.toBlob 返回 null）');
  return { width: w, height: h, blob };
}

/**
 * 浏览器：基于 canvas.getImageData 构建逐格 alpha 读取器。
 * 一次性读取整张精灵图像素，再按单元格随机采样（步长 2）估算非透明比例。
 */
export function makeCanvasAlphaReader(img: HTMLImageElement): CellAlphaReader {
  const w = img.naturalWidth || SHEET_W;
  const h = img.naturalHeight || SHEET_H;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImportError('无法创建 alpha 检测画布上下文');
  ctx.drawImage(img, 0, 0);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    throw new ImportError('无法读取精灵图像素，alpha 检测失败');
  }
  const step = 2; // 每 2 像素采样，兼顾速度与精度
  const alphaCut = 16; // ~6%：低于该 alpha 视为透明
  return {
    ratio(row: number, col: number): number {
      const x0 = col * FRAME_W;
      const y0 = row * FRAME_H;
      let nonTransparent = 0;
      let total = 0;
      for (let y = y0; y < y0 + FRAME_H; y += step) {
        for (let x = x0; x < x0 + FRAME_W; x += step) {
          const idx = (y * w + x) * 4 + 3; // alpha 通道
          total += 1;
          if (data[idx] > alphaCut) nonTransparent += 1;
        }
      }
      return total > 0 ? nonTransparent / total : 0;
    },
  };
}

// ---------------------------------------------------------------------------
// 帧数检测（纯函数，可独立测试）
// ---------------------------------------------------------------------------

/**
 * 检测每行有效帧数：从第 0 列起扫描，遇连续 2 个空帧截断，每行最多 `cols` 帧。
 * @param reader 逐格 alpha 读取器
 * @param options rows/cols/emptyRatio 可覆盖（默认 ROWS/COLS/EMPTY_ALPHA_RATIO_THRESHOLD）
 * @returns 长度 = rows 的数组，每项为该行的有效帧数。
 */
export function detectFrameCounts(
  reader: CellAlphaReader,
  options: { rows?: number; cols?: number; emptyRatio?: number } = {},
): number[] {
  const rows = options.rows ?? ROWS;
  const cols = options.cols ?? COLS;
  const emptyRatio = options.emptyRatio ?? EMPTY_ALPHA_RATIO_THRESHOLD;
  const counts: number[] = [];
  for (let row = 0; row < rows; row += 1) {
    let count = 0;
    let consecutiveEmpty = 0;
    for (let col = 0; col < cols; col += 1) {
      const ratio = reader.ratio(row, col);
      if (ratio < emptyRatio) {
        consecutiveEmpty += 1;
        if (consecutiveEmpty >= 2) break;
      } else {
        consecutiveEmpty = 0;
        count += 1;
      }
    }
    counts.push(count);
  }
  return counts;
}

/** 汇总某 PetConfig 每态帧数（供 UI 预览展示）。 */
export function summarizeFrameCounts(config: PetConfig): Record<PetState, number> {
  const out = {} as Record<PetState, number>;
  for (const s of STATE_ORDER) out[s] = config.states[s]?.frameCount ?? 0;
  return out;
}

// ---------------------------------------------------------------------------
// zip 定位
// ---------------------------------------------------------------------------

function dirOf(name: string): string {
  return name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '';
}

/** 在 zip 中定位 pet.json，返回其文本与所在目录。 */
async function readPetJsonText(zip: JSZip): Promise<{ text: string; dir: string }> {
  const entries = Object.keys(zip.files)
    .map((name) => ({ name, file: zip.file(name)! }))
    .filter((e) => e.file && !e.file.dir);
  const jsonEntry = entries.find((e) => e.name.toLowerCase().endsWith('pet.json'));
  if (!jsonEntry) throw new ImportError('宠物包缺少 pet.json 文件');
  const text = await jsonEntry.file.async('string');
  return { text, dir: dirOf(jsonEntry.name) };
}

/** 在 zip 中定位精灵图 Blob：优先同目录、再按 preferName 匹配，否则取首张图片。 */
async function findSheetBlob(
  zip: JSZip,
  dir: string,
  preferName?: string,
): Promise<Blob> {
  const entries = Object.keys(zip.files)
    .map((name) => ({ name, file: zip.file(name)! }))
    .filter((e) => e.file && !e.file.dir);
  const isImage = (n: string) => {
    const l = n.toLowerCase();
    return l.endsWith('.webp') || l.endsWith('.png');
  };
  const imageEntries = entries.filter((e) => isImage(e.name));
  if (imageEntries.length === 0) {
    throw new ImportError('宠物包缺少精灵图（spritesheet.webp）');
  }
  const inDir = imageEntries.filter((e) => dirOf(e.name) === dir);
  const pool = inDir.length > 0 ? inDir : imageEntries;
  const byName = preferName
    ? pool.find((e) => e.name.toLowerCase().endsWith(preferName.toLowerCase()))
    : undefined;
  const chosen = byName ?? pool[0];
  return chosen.file.async('blob');
}

// ---------------------------------------------------------------------------
// 裁切辅助
// ---------------------------------------------------------------------------

/** 按起始行 + 帧数，从精灵图裁切出该状态的全部帧。chromaKey 透传至 sliceCell。 */
async function sliceFramesForState(
  img: HTMLImageElement,
  startRow: number,
  frameCount: number,
  deps: ImporterDeps,
  chromaKey = false,
): Promise<Frame[]> {
  const out: Frame[] = [];
  const safe = Math.max(0, Math.floor(frameCount));
  for (let i = 0; i < safe; i += 1) {
    const row = startRow + Math.floor(i / COLS);
    const col = i % COLS;
    const x = col * FRAME_W;
    const y = row * FRAME_H;
    out.push(await deps.sliceCell(img, x, y, FRAME_W, FRAME_H, chromaKey));
  }
  return out;
}

/** 按显式单元格列表（来自 validation.json）裁切某状态的全部帧；单元格已按 row*COLS+col 排序。 */
async function sliceFramesForCells(
  img: HTMLImageElement,
  cells: { row: number; col: number }[],
  deps: ImporterDeps,
): Promise<Frame[]> {
  const out: Frame[] = [];
  for (const { row, col } of cells) {
    out.push(
      await deps.sliceCell(img, col * FRAME_W, row * FRAME_H, FRAME_W, FRAME_H, true),
    );
  }
  return out;
}

/**
 * 从 zip 读取 validation.json 的 cells，返回 state→已用单元格列表（仅 used 单元格）。
 * Hatch Pet v2 产物自带该文件，提供 cell→state 的权威映射，避免逐格 alpha 检测的边界误差。
 * 无文件或解析失败返回 null（调用方回退到行号检测）。
 */
async function readValidationCells(
  zip: JSZip,
): Promise<Map<string, { row: number; col: number }[]> | null> {
  const entries = Object.keys(zip.files)
    .map((name) => ({ name, file: zip.file(name)! }))
    .filter((e) => e.file && !e.file.dir);
  const entry = entries.find((e) => e.name.toLowerCase().endsWith('validation.json'));
  if (!entry) return null;
  try {
    const obj = JSON.parse(await entry.file.async('string'));
    if (!obj || !Array.isArray(obj.cells)) return null;
    const map = new Map<string, { row: number; col: number }[]>();
    for (const c of obj.cells) {
      if (!c || !c.used || typeof c.state !== 'string') continue;
      const col = typeof c.column === 'number' ? c.column : c.col;
      if (typeof c.row !== 'number' || typeof col !== 'number') continue;
      if (!map.has(c.state)) map.set(c.state, []);
      map.get(c.state)!.push({ row: c.row, col });
    }
    return map;
  } catch {
    return null;
  }
}

/**
 * 从精灵图最后两行切出 16 向 look 转头帧（Hatch Pet v2 第 9/10 行）。
 * 标准 9 行图（高/FRAME_H < 11）无此行，返回空数组。
 * 顺序：先第 9 行（dir 0..7）后第 10 行（dir 8..15），与引擎 quantizeDir / drawLook 对齐。
 * @param img 已加载的精灵图（宽 1536）
 * @param deps 注入依赖（chromaKey 抠除品红背景）
 */
async function sliceLookFrames(
  img: HTMLImageElement,
  deps: ImporterDeps,
): Promise<Frame[]> {
  const rows = Math.round(img.naturalHeight / FRAME_H);
  if (rows < 11) return [];
  const out: Frame[] = [];
  for (let r = rows - 2; r < rows; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      out.push(
        await deps.sliceCell(img, c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H, true),
      );
    }
  }
  return out;
}

/** 由 PetConfig 推导 PetMeta（缺省字段按当前时间 / 默认常量回填）。 */
function configToMeta(config: PetConfig): PetMeta {
  const now = new Date().toISOString();
  return {
    id: config.id,
    name: config.name,
    description: config.description,
    schemaVersion: config.schemaVersion || SCHEMA_VERSION,
    defaultFps: config.defaultFps || DEFAULT_FPS,
    createdAt: config.createdAt || now,
    updatedAt: config.updatedAt || now,
  };
}

// ---------------------------------------------------------------------------
// 两种格式的具体导入
// ---------------------------------------------------------------------------

function isNativeConfig(json: unknown): json is PetConfig {
  if (!json || typeof json !== 'object') return false;
  const j = json as Record<string, unknown>;
  return !!(j.spriteSheet && j.states);
}

/** 原生 zip 导入。 */
async function importNative(
  json: PetConfig,
  sheetBlob: Blob,
  deps: ImporterDeps,
): Promise<ImportedPet> {
  if (!json.id || !json.name || !json.spriteSheet || !json.states) {
    throw new ImportError('宠物包 pet.json 缺少必要字段（id / name / spriteSheet / states）');
  }
  if (!json.schemaVersion || !json.defaultFps) {
    throw new ImportError('宠物包 pet.json 缺少 schemaVersion 或 defaultFps');
  }
  const img = await deps.loadImage(sheetBlob);
  if (img.naturalWidth !== SHEET_W) {
    throw new ImportError(
      `精灵图宽度异常（应为 ${SHEET_W}，实际 ${img.naturalWidth}）`,
    );
  }

  const frames = new Map<PetState, Frame[]>();
  for (const state of STATE_ORDER) {
    const mapping = json.states[state];
    if (!mapping) {
      frames.set(state, []);
      continue;
    }
    const startRow =
      typeof mapping.startRow === 'number'
        ? mapping.startRow
        : typeof mapping.row === 'number'
          ? mapping.row
          : STATE_ORDER.indexOf(state);
    const frameCount = mapping.frameCount ?? 0;
    frames.set(state, await sliceFramesForState(img, startRow, frameCount, deps));
  }

  const built = buildPetConfig(configToMeta(json), frames);
  const lookFrames = await sliceLookFrames(img, deps);
  return { config: built, frames, lookFrames };
}

/**
 * petdex / Hatch Pet 简化格式导入（兼容 9 行标准包与 11 行 Hatch Pet v2 包）。
 * - 仅校验宽度 1536，行数按 actualRows = 高/208 计算，最多取 STATE_ORDER.length(9) 行。
 * - 优先用 validation.json 的 cells 做 cell→state 权威映射（Hatch Pet v2 自带）；
 *   无 validation 或某状态缺失时，回退到行号 i 对应 STATE_ORDER[i] 的逐格 alpha 检测。
 * - 全程启用品红色度键，兼容 petdex 旧渲染管线产物。
 */
async function importPetdex(
  json: Record<string, unknown>,
  sheetBlob: Blob,
  zip: JSZip,
  deps: ImporterDeps,
): Promise<ImportedPet> {
  const img = await deps.loadImage(sheetBlob);
  if (img.naturalWidth !== SHEET_W) {
    throw new ImportError(
      `petdex 精灵图宽度应为 ${SHEET_W}，实际为 ${img.naturalWidth}`,
    );
  }

  const validationCells = await readValidationCells(zip);
  const reader = deps.makeAlphaReader(img);
  const actualRows = Math.round(img.naturalHeight / FRAME_H);
  const cappedRows = Math.min(actualRows, STATE_ORDER.length);
  const counts = detectFrameCounts(reader, { rows: cappedRows });

  const frames = new Map<PetState, Frame[]>();
  for (let i = 0; i < STATE_ORDER.length; i += 1) {
    const state = STATE_ORDER[i];
    const cells = validationCells?.get(state);
    if (cells && cells.length > 0) {
      const sorted = cells
        .slice()
        .sort((a, b) => a.row * COLS + a.col - (b.row * COLS + b.col));
      frames.set(state, await sliceFramesForCells(img, sorted, deps));
    } else {
      const count = counts[i] ?? 0;
      frames.set(state, await sliceFramesForState(img, i, count, deps, true));
    }
  }

  const now = new Date().toISOString();
  const id = json.id ? String(json.id) : makePetId(String(json.displayName || '导入宠物'));
  const name = json.displayName ? String(json.displayName) : '导入宠物';
  const meta: PetMeta = {
    id,
    name,
    description: json.description ? String(json.description) : undefined,
    schemaVersion: SCHEMA_VERSION,
    defaultFps: DEFAULT_FPS,
    createdAt: now,
    updatedAt: now,
  };

  const built = buildPetConfig(meta, frames);
  const lookFrames = await sliceLookFrames(img, deps);
  return { config: built, frames, lookFrames };
}

// ---------------------------------------------------------------------------
// 对外主入口
// ---------------------------------------------------------------------------

/**
 * 解析 zip 并产出导入结果（含 config 与逐态帧），不写库。
 * @param zipFile 用户选择的 zip 文件
 * @param deps 注入依赖（测试用）；缺省走浏览器 canvas 实现
 */
export async function importPetZipDetailed(
  zipFile: File,
  deps: ImporterDeps = browserDeps,
): Promise<ImportedPet> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipFile);
  } catch {
    throw new ImportError('压缩包解析失败，请确认文件为有效的 .zip');
  }

  const { text, dir } = await readPetJsonText(zip);

  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ImportError('pet.json 解析失败，文件内容不是合法 JSON');
  }

  if (isNativeConfig(json)) {
    const sheetBlob = await findSheetBlob(zip, dir, json.spriteSheet.file);
    return importNative(json, sheetBlob, deps);
  }

  // petdex 简化格式
  const sheetName = json.spritesheetPath
    ? String(json.spritesheetPath)
    : 'spritesheet.webp';
  const sheetBlob = await findSheetBlob(zip, dir, sheetName);
  return importPetdex(json, sheetBlob, zip, deps);
}

/** 主入口（规范要求签名）：返回 PetConfig（不写库）。 */
export async function importPetZip(zipFile: File): Promise<PetConfig> {
  const { config } = await importPetZipDetailed(zipFile);
  return config;
}

// ---------------------------------------------------------------------------
// 写入 IndexedDB（含 id 冲突处理）
// ---------------------------------------------------------------------------

/**
 * 解析无冲突的宠物 id / name：若 id 已存在，则追加 -1 / -2 后缀（name 同步加后缀）。
 * 以 id 作为唯一性依据（IndexedDB 主键），避免覆盖既有宠物。
 */
async function resolveUniqueId(
  baseId: string,
  baseName: string,
): Promise<{ id: string; name: string }> {
  let suffix = 0;
  let id = baseId;
  let name = baseName;
  while (await db.getPet(id)) {
    suffix += 1;
    id = `${baseId}-${suffix}`;
    name = `${baseName}-${suffix}`;
  }
  return { id, name };
}

/** 将导入结果写入 IndexedDB（处理 id 冲突），返回最终宠物 id。 */
export async function saveImportedPet(
  config: PetConfig,
  frames: Map<PetState, Frame[]>,
  lookFrames: Frame[] = [],
): Promise<string> {
  const { id, name } = await resolveUniqueId(config.id, config.name);
  const now = new Date().toISOString();
  const meta: PetMeta = {
    id,
    name,
    description: config.description,
    schemaVersion: config.schemaVersion || SCHEMA_VERSION,
    defaultFps: config.defaultFps || DEFAULT_FPS,
    createdAt: config.createdAt || now,
    updatedAt: now,
  };
  await db.putPet(meta);
  for (const state of STATE_ORDER) {
    await db.saveFrames(id, state, frames.get(state) ?? []);
  }
  await db.saveLookFrames(id, lookFrames);
  return id;
}

/** 便捷入口：导入并直接写入 IndexedDB。 */
export async function importAndSavePet(
  zipFile: File,
): Promise<{ config: PetConfig; petId: string }> {
  const imported = await importPetZipDetailed(zipFile);
  const petId = await saveImportedPet(
    imported.config,
    imported.frames,
    imported.lookFrames,
  );
  return { config: imported.config, petId };
}
