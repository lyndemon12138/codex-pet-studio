/**
 * 测试：src/assets/petImporter.ts
 *  - detectFrameCounts：纯函数，构造"精灵图"网格验证帧数检测（含连续空帧截断）。
 *  - importPetZipDetailed（原生 zip）：构造含完整 PetConfig 的 zip，验证切图与重建。
 *  - importPetZipDetailed（petdex zip）：构造 1536×1872 简化包，验证帧数检测与格式化。
 *  - 错误情况：缺 pet.json / 尺寸不对 / zip 解析失败 → ImportError。
 *  - saveImportedPet：写入 IndexedDB 后可读回（含每态帧数）。
 *
 * 说明：jsdom 下 canvas 为 mock（无真实像素），故通过注入 fakeDeps（合成 alpha 读取器 /
 * 固定尺寸图片 / 占位帧）来驱动 petdex 帧数检测与切图链路，确保逻辑不变量可断言。
 */
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  STATE_ORDER,
  FRAME_W,
  FRAME_H,
  SHEET_W,
  SHEET_H,
  COLS,
  ROWS,
  SCHEMA_VERSION,
  DEFAULT_FPS,
  makePetId,
} from '../constants/pet';
import type { PetState } from '../constants/pet';
import type { Frame, PetMeta, PetConfig } from '../types';
import { buildPetConfig } from './AssetPipeline';
import { db } from '../storage/db';
import {
  detectFrameCounts,
  importPetZipDetailed,
  saveImportedPet,
  ImportError,
  type CellAlphaReader,
  type ImporterDeps,
} from './petImporter';

// ---- 测试夹具 ----

function makeFrame(): Frame {
  return {
    width: FRAME_W,
    height: FRAME_H,
    blob: new Blob(['x'], { type: 'image/webp' }),
  };
}

function frameMap(counts: Partial<Record<PetState, number>>): Map<PetState, Frame[]> {
  const m = new Map<PetState, Frame[]>();
  for (const s of STATE_ORDER) {
    const n = counts[s] ?? 0;
    m.set(s, Array.from({ length: n }, makeFrame));
  }
  return m;
}

function makeMeta(id: string): PetMeta {
  const ts = new Date().toISOString();
  return {
    id,
    name: id,
    schemaVersion: SCHEMA_VERSION,
    defaultFps: DEFAULT_FPS,
    createdAt: ts,
    updatedAt: ts,
  };
}

/** 合成 alpha 读取器：grid[row][col] 为 true 表示该格为有效帧。 */
function sheetReader(grid: boolean[][]): CellAlphaReader {
  return {
    ratio: (row: number, col: number) => (grid[row]?.[col] ? 0.5 : 0),
  };
}

/** 构造浏览器默认依赖的 fake：固定尺寸图片 + 合成读取器 + 占位帧。 */
function fakeDeps(opts: {
  width?: number;
  height?: number;
  reader?: CellAlphaReader;
}): ImporterDeps {
  return {
    loadImage: async () =>
      ({
        naturalWidth: opts.width ?? SHEET_W,
        naturalHeight: opts.height ?? SHEET_H,
      }) as unknown as HTMLImageElement,
    makeAlphaReader: () => opts.reader ?? { ratio: () => 0 },
    sliceCell: async () => makeFrame(),
  };
}

/** 构造标准 petdex 网格：9 行 × 8 列，部分行故意留透明空位。 */
function petdexGrid(): boolean[][] {
  return [
    [true, true, true, true, true, true, false, false], // idle 6
    [true, true, true, true, false, false, false, false], // running-right 4
    [true, true, true, false, false, false, false, false], // running-left 3
    [true, true, true, true, false, false, false, false], // waving 4
    [true, true, false, false, false, false, false, false], // jumping 2
    [true, false, false, false, false, false, false, false], // failed 1
    [false, false, false, false, false, false, false, false], // waiting 0
    [true, true, true, true, true, true, true, true], // running 8
    [false, false, false, false, false, false, false, false], // review 0
  ];
}

async function buildNativeZip(): Promise<{ file: File; id: string }> {
  const id = makePetId('native');
  const counts: Partial<Record<PetState, number>> = {
    idle: 6,
    'running-right': 4,
    'running-left': 3,
    waving: 5,
    jumping: 2,
    failed: 1,
    waiting: 0,
    running: 8,
    review: 0,
  };
  const config = buildPetConfig(makeMeta(id), frameMap(counts));
  const zip = new JSZip();
  zip.folder(`pets/${id}`)!.file('pet.json', JSON.stringify(config));
  zip.folder(`pets/${id}`)!.file('spritesheet.webp', new Blob(['sheet']));
  const blob = await zip.generateAsync({ type: 'blob' });
  return { file: new File([blob], 'native.zip', { type: 'application/zip' }), id };
}

async function buildPetdexZip(): Promise<File> {
  const petJson = {
    id: 'petdex-abc',
    displayName: 'PetDex 喵',
    description: 'from petdex.dev',
    spritesheetPath: 'spritesheet.webp',
  };
  const zip = new JSZip();
  zip.file('pet.json', JSON.stringify(petJson));
  zip.file('spritesheet.webp', new Blob(['sheet']));
  const blob = await zip.generateAsync({ type: 'blob' });
  return new File([blob], 'petdex.zip', { type: 'application/zip' });
}

// ---- 用例 ----

describe('petImporter.detectFrameCounts', () => {
  it('按构造网格检测每行有效帧数（含空行 = 0）', () => {
    const grid = petdexGrid();
    const counts = detectFrameCounts(sheetReader(grid));
    expect(counts).toEqual([6, 4, 3, 4, 2, 1, 0, 8, 0]);
  });

  it('遇到连续 2 个空帧即截断，其后的有效帧不计入', () => {
    // [有效, 空, 空, 有效] → 第 1 帧有效后遇 2 空截断，count = 1（非 3）
    const grid = [[true, false, false, true, false, false, false, false]];
    const counts = detectFrameCounts(sheetReader(grid), { rows: 1 });
    expect(counts).toEqual([1]);
  });

  it('扫描上限由 cols 决定（petdex 默认 COLS=8，故最多计 8 帧）', () => {
    const grid = [[true, true, true, true, true, true, true, true, true, true]];
    // 默认 cols=COLS=8：第 9/10 列不被扫描，结果封顶 8
    const counts = detectFrameCounts(sheetReader(grid), { rows: 1 });
    expect(counts[0]).toBe(8);
    // 显式放宽 cols=10 时按实际有效格计数（封顶发生在下游切图/构建阶段）
    const countsWide = detectFrameCounts(sheetReader(grid), { rows: 1, cols: 10 });
    expect(countsWide[0]).toBe(10);
  });

  it('默认行数 = ROWS，列数 = COLS', () => {
    const counts = detectFrameCounts(sheetReader(petdexGrid()));
    expect(counts.length).toBe(ROWS);
    // 校验每列边界未越界
    for (const c of counts) expect(c).toBeLessThanOrEqual(COLS);
  });
});

describe('petImporter.importPetZipDetailed —— 原生 zip', () => {
  it('解析完整 PetConfig 并按 startRow/frameCount 切图，重建帧数一致', async () => {
    const { file, id } = await buildNativeZip();
    const deps = fakeDeps({ width: SHEET_W, height: SHEET_H });
    const { config, frames } = await importPetZipDetailed(file, deps);

    expect(config.id).toBe(id);
    expect(Object.keys(config.states).length).toBe(9);
    expect(config.states.idle.frameCount).toBe(6);
    expect(config.states['running-right'].frameCount).toBe(4);
    expect(config.states['running-left'].frameCount).toBe(3);
    expect(config.states.waving.frameCount).toBe(5);
    expect(config.states.jumping.frameCount).toBe(2);
    expect(config.states.failed.frameCount).toBe(1);
    expect(config.states.waiting.frameCount).toBe(0);
    expect(config.states.running.frameCount).toBe(8);
    expect(config.states.review.frameCount).toBe(0);

    // 逐态帧数与 config 一致
    expect(frames.get('idle')!.length).toBe(6);
    expect(frames.get('running')!.length).toBe(8);
    expect(frames.get('waiting')!.length).toBe(0);
  });
});

describe('petImporter.importPetZipDetailed —— petdex zip', () => {
  it('检测每态帧数正确，并格式化为标准 PetConfig', async () => {
    const file = await buildPetdexZip();
    const deps = fakeDeps({
      width: SHEET_W,
      height: SHEET_H,
      reader: sheetReader(petdexGrid()),
    });
    const { config, frames } = await importPetZipDetailed(file, deps);

    // 来自 simplified pet.json 的字段映射
    expect(config.id).toBe('petdex-abc');
    expect(config.name).toBe('PetDex 喵');
    expect(config.description).toBe('from petdex.dev');
    expect(config.schemaVersion).toBe(SCHEMA_VERSION);
    expect(config.defaultFps).toBe(DEFAULT_FPS);

    // 帧数检测（与构造网格一致）
    expect(config.states.idle.frameCount).toBe(6);
    expect(config.states['running-right'].frameCount).toBe(4);
    expect(config.states['running-left'].frameCount).toBe(3);
    expect(config.states.waving.frameCount).toBe(4);
    expect(config.states.jumping.frameCount).toBe(2);
    expect(config.states.failed.frameCount).toBe(1);
    expect(config.states.waiting.frameCount).toBe(0);
    expect(config.states.running.frameCount).toBe(8);
    expect(config.states.review.frameCount).toBe(0);
    expect(frames.get('idle')!.length).toBe(6);
    expect(frames.get('running')!.length).toBe(8);
  });
});

describe('petImporter 错误情况', () => {
  it('缺 pet.json 抛 ImportError', async () => {
    const zip = new JSZip();
    zip.file('spritesheet.webp', new Blob(['sheet']));
    const blob = await zip.generateAsync({ type: 'blob' });
    const file = new File([blob], 'nojson.zip', { type: 'application/zip' });
    await expect(importPetZipDetailed(file, fakeDeps({}))).rejects.toBeInstanceOf(
      ImportError,
    );
  });

  it('petdex 精灵图尺寸不对抛 ImportError', async () => {
    const file = await buildPetdexZip();
    const deps = fakeDeps({ width: 100, height: 100 }); // 故意错误尺寸
    await expect(importPetZipDetailed(file, deps)).rejects.toMatchObject({
      name: 'ImportError',
    });
  });

  it('zip 解析失败抛 ImportError', async () => {
    const file = new File(['not a zip'], 'bad.zip', { type: 'application/zip' });
    await expect(importPetZipDetailed(file, fakeDeps({}))).rejects.toBeInstanceOf(
      ImportError,
    );
  });
});

describe('petImporter.saveImportedPet —— 写入 IndexedDB', () => {
  it('导入原生 zip 后写入，可经 db 读回且每态帧数一致', async () => {
    const { file, id } = await buildNativeZip();
    const deps = fakeDeps({ width: SHEET_W, height: SHEET_H });
    const { config, frames } = await importPetZipDetailed(file, deps);

    const petId = await saveImportedPet(config, frames);
    expect(petId).toBe(id);

    const meta = await db.getPet(petId);
    expect(meta).toBeDefined();
    expect(meta!.id).toBe(id);
    expect(meta!.name).toBe(id);

    const stored = await db.loadFrames(petId);
    expect(stored.get('idle')!.length).toBe(6);
    expect(stored.get('running')!.length).toBe(8);
    expect(stored.get('waiting')!.length).toBe(0);
  });

  it('id 已存在时自动追加后缀，避免覆盖', async () => {
    const counts = { idle: 2 } as Partial<Record<PetState, number>>;
    const config: PetConfig = buildPetConfig(makeMeta('dup'), frameMap(counts));
    const frames = frameMap(counts);

    const first = await saveImportedPet(config, frames);
    const second = await saveImportedPet(config, frames);
    expect(first).toBe('dup');
    expect(second).toBe('dup-1');

    const a = await db.getPet('dup');
    const b = await db.getPet('dup-1');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    // name 同步加后缀
    expect((await db.getPet('dup'))!.name).toBe('dup');
    expect((await db.getPet('dup-1'))!.name).toBe('dup-1');
  });
});
