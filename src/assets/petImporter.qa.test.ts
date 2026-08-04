/**
 * QA 补充测试：petImporter 关键边界回归（独立于交付的 petImporter.test.ts）。
 *
 * 目标：补齐任务要求的边界覆盖缺口，独立验证源码行为正确。
 *  - 原生 zip：用 App 真实导出器 exportZip 生成 zip，导入后数据正确写入（闭环）。
 *  - 错误处理：缺 spritesheet（原生 & petdex）、JSON 非法、原生精灵图宽度异常 → 中文 ImportError。
 *  - ID 冲突第三次导入：自动重命名为 id-2，且原宠物不被覆盖。
 *  - 预览确认契约：importPetZipDetailed 仅解析「不写库」，saveImportedPet 才落地 IndexedDB。
 *
 * 环境：jsdom canvas 为 mock（无真实像素），故依赖注入 fakeDeps 驱动链路。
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
import { exportZip } from '../export/exporter';
import {
  importPetZipDetailed,
  saveImportedPet,
  ImportError,
  type CellAlphaReader,
  type ImporterDeps,
} from './petImporter';

// ---- 夹具（与本文件自洽，不依赖交付测试）----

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

/** 标准 petdex 网格：9 行 × 8 列，部分状态帧数 < 8（行尾透明）。 */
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

/** 浏览器默认依赖 fake：固定尺寸图片 + 合成读取器 + 占位帧。 */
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

// ---- 用例 ----

describe('petImporter QA 补充：原生 zip（App 真实导出器闭环）', () => {
  it('用 exportZip 生成原生 zip，导入后宠物数据正确写入且可回读', async () => {
    const id = makePetId('roundtrip');
    const counts: Partial<Record<PetState, number>> = {
      idle: 5,
      'running-right': 4,
      'running-left': 3,
      waving: 2,
      jumping: 1,
      failed: 0,
      waiting: 0,
      running: 8,
      review: 0,
    };
    const meta = makeMeta(id);
    meta.name = '往返喵';
    meta.description = '由 App 导出再导入';
    const frames = frameMap(counts);

    // 1) App 自己导出 zip
    const zipBlob = await exportZip(meta, frames);
    const file = new File([zipBlob], `${id}.zip`, { type: 'application/zip' });

    // 2) 导入解析（注入 fakeDeps 绕过真实像素）
    const deps = fakeDeps({ width: SHEET_W, height: SHEET_H });
    const { config, frames: importedFrames } = await importPetZipDetailed(file, deps);

    // 3) 解析结果字段正确
    expect(config.id).toBe(id);
    expect(config.name).toBe('往返喵');
    expect(config.states.idle.frameCount).toBe(5);
    expect(config.states.running.frameCount).toBe(8);
    expect(importedFrames.get('idle')!.length).toBe(5);

    // 4) 写入 IndexedDB 后可回读且帧数一致（数据正确写入）
    const petId = await saveImportedPet(config, importedFrames);
    expect(petId).toBe(id);
    const back = await db.getPet(petId);
    expect(back).toBeDefined();
    expect(back!.name).toBe('往返喵');
    const stored = await db.loadFrames(petId);
    expect(stored.get('idle')!.length).toBe(5);
    expect(stored.get('running')!.length).toBe(8);
    expect(stored.get('waiting')!.length).toBe(0);
  });
});

describe('petImporter QA 补充：错误处理 → 中文 ImportError', () => {
  it('缺精灵图（原生 zip 仅含 pet.json）抛 ImportError', async () => {
    const id = makePetId('nosheet');
    const config = buildPetConfig(makeMeta(id), frameMap({ idle: 2 }));
    const zip = new JSZip();
    zip.folder(`pets/${id}`)!.file('pet.json', JSON.stringify(config));
    const blob = await zip.generateAsync({ type: 'blob' });
    const file = new File([blob], 'nosheet.zip', { type: 'application/zip' });
    await expect(
      importPetZipDetailed(file, fakeDeps({})),
    ).rejects.toMatchObject({
      name: 'ImportError',
      message: expect.stringContaining('精灵图'),
    });
  });

  it('缺精灵图（petdex zip 仅含 pet.json）抛 ImportError', async () => {
    const zip = new JSZip();
    zip.file(
      'pet.json',
      JSON.stringify({ id: 'pd', displayName: 'P', description: 'd' }),
    );
    const blob = await zip.generateAsync({ type: 'blob' });
    const file = new File([blob], 'pd-nosheet.zip', { type: 'application/zip' });
    await expect(
      importPetZipDetailed(file, fakeDeps({})),
    ).rejects.toMatchObject({
      name: 'ImportError',
      message: expect.stringContaining('精灵图'),
    });
  });

  it('pet.json 内容非法 JSON 抛 ImportError', async () => {
    const zip = new JSZip();
    zip.file('pet.json', 'this is not valid json {{{');
    zip.file('spritesheet.webp', new Blob(['sheet']));
    const blob = await zip.generateAsync({ type: 'blob' });
    const file = new File([blob], 'badjson.zip', { type: 'application/zip' });
    await expect(
      importPetZipDetailed(file, fakeDeps({})),
    ).rejects.toMatchObject({
      name: 'ImportError',
      message: expect.stringContaining('pet.json 解析失败'),
    });
  });

  it('原生 zip 精灵图宽度异常抛 ImportError（应为 1536）', async () => {
    const id = makePetId('badw');
    const config = buildPetConfig(makeMeta(id), frameMap({ idle: 2 }));
    const zip = new JSZip();
    zip.folder(`pets/${id}`)!.file('pet.json', JSON.stringify(config));
    zip.folder(`pets/${id}`)!.file('spritesheet.webp', new Blob(['sheet']));
    const blob = await zip.generateAsync({ type: 'blob' });
    const file = new File([blob], 'badw.zip', { type: 'application/zip' });
    // 故意给出错误宽度
    const deps = fakeDeps({ width: 100, height: SHEET_H });
    await expect(importPetZipDetailed(file, deps)).rejects.toMatchObject({
      name: 'ImportError',
      message: expect.stringContaining('精灵图宽度异常'),
    });
  });
});

describe('petImporter QA 补充：ID 冲突第三次导入 + 不覆盖原宠物', () => {
  it('连续三次导入同名 id → dup / dup-1 / dup-2，且原 pet 帧未被覆盖', async () => {
    const counts = { idle: 2, running: 3 } as Partial<Record<PetState, number>>;
    const config: PetConfig = buildPetConfig(makeMeta('dup'), frameMap(counts));
    const frames = frameMap(counts);

    const first = await saveImportedPet(config, frames);
    const second = await saveImportedPet(config, frames);
    const third = await saveImportedPet(config, frames);
    expect(first).toBe('dup');
    expect(second).toBe('dup-1');
    expect(third).toBe('dup-2');

    // 三个宠物均独立存在
    expect(await db.getPet('dup')).toBeDefined();
    expect(await db.getPet('dup-1')).toBeDefined();
    expect(await db.getPet('dup-2')).toBeDefined();

    // 原宠物 dup 的帧未被任何后续导入覆盖（仍为原始 2 帧 idle）
    const orig = await db.loadFrames('dup');
    expect(orig.get('idle')!.length).toBe(2);
    expect(orig.get('running')!.length).toBe(3);
  });
});

describe('petImporter QA 补充：预览确认契约（解析不写库，确认才写库）', () => {
  it('importPetZipDetailed 仅解析不写库；saveImportedPet 才落地 IndexedDB', async () => {
    const file = await (async () => {
      const zip = new JSZip();
      const petJson = {
        id: 'preview-abc',
        displayName: '预览喵',
        description: 'preview',
        spritesheetPath: 'spritesheet.webp',
      };
      zip.file('pet.json', JSON.stringify(petJson));
      zip.file('spritesheet.webp', new Blob(['sheet']));
      const blob = await zip.generateAsync({ type: 'blob' });
      return new File([blob], 'preview.zip', { type: 'application/zip' });
    })();

    const deps = fakeDeps({
      width: SHEET_W,
      height: SHEET_H,
      reader: sheetReader(petdexGrid()),
    });

    // 解析阶段：不应写入任何宠物
    const { config, frames } = await importPetZipDetailed(file, deps);
    expect(config.id).toBe('preview-abc');
    expect(await db.getPet('preview-abc')).toBeUndefined();

    // 确认阶段：写入后才可读回
    const petId = await saveImportedPet(config, frames);
    expect(petId).toBe('preview-abc');
    expect(await db.getPet('preview-abc')).toBeDefined();
  });
});
