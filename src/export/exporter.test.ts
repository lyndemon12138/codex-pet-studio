/**
 * 测试：src/export/exporter.ts
 *  - buildConfig：结构对齐 PetConfig（9 态 / spritesheet 元信息 / fps）；
 *  - buildPetJsonBlob：产出可被解析的 JSON Blob；
 *  - buildSpriteSheet：返回非空 blob；
 *  - exportZip：打包后解压验证含 pets/{pet-id}/pet.json 与 pets/{pet-id}/spritesheet.webp。
 */
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  buildConfig,
  buildPetJsonBlob,
  buildSpriteSheet,
  exportZip,
  downsampleForCodex,
} from './exporter';
import {
  STATE_ORDER,
  FRAME_W,
  FRAME_H,
  SHEET_W,
  SHEET_H,
  COLS,
  ROWS,
  SCHEMA_VERSION,
  makePetId,
} from '../constants/pet';
import type { PetMeta, PetState, Frame } from '../types';

function makeMeta(): PetMeta {
  const id = makePetId('导出测试');
  const ts = new Date().toISOString();
  return {
    id,
    name: '导出测试',
    description: '导出测试用',
    schemaVersion: SCHEMA_VERSION,
    defaultFps: 12,
    createdAt: ts,
    updatedAt: ts,
  };
}

function frames(count: number): Frame[] {
  return Array.from({ length: count }, () => ({
    width: FRAME_W,
    height: FRAME_H,
    blob: new Blob(['x'], { type: 'image/webp' }),
  }));
}

function makeMap(): Map<PetState, Frame[]> {
  const m = new Map<PetState, Frame[]>();
  for (const s of STATE_ORDER) m.set(s, frames(8));
  return m;
}

/** 含高帧态的 map：waving 给 16 帧，其余 8 帧。 */
function makeMapHighFrame(): Map<PetState, Frame[]> {
  const m = new Map<PetState, Frame[]>();
  for (const s of STATE_ORDER) m.set(s, frames(8));
  m.set('waving', frames(16));
  return m;
}

/** jsdom 下安全的 Blob 文本读取（不依赖 Blob.text 支持情况）。 */
function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(blob);
  });
}

describe('exporter.buildConfig', () => {
  it('结构与 buildPetConfig 一致（9 态 / spritesheet / fps）', () => {
    const meta = makeMeta();
    const config = buildConfig(meta, makeMap());
    expect(config.schemaVersion).toBe(SCHEMA_VERSION);
    expect(Object.keys(config.states).length).toBe(9);
    expect(config.spriteSheet.width).toBe(SHEET_W);
    expect(config.spriteSheet.height).toBe(SHEET_H);
    expect(config.spriteSheet.columns).toBe(COLS);
    expect(config.spriteSheet.rows).toBe(ROWS);
    expect(config.defaultFps).toBe(meta.defaultFps);
  });
});

describe('exporter.buildPetJsonBlob', () => {
  it('产出可被解析的 JSON，且含全部 9 态', async () => {
    const blob = await buildPetJsonBlob(makeMeta(), makeMap());
    expect(blob).toBeInstanceOf(Blob);
    const text = await readBlobText(blob);
    const json = JSON.parse(text);
    expect(Object.keys(json.states).length).toBe(9);
    for (const s of STATE_ORDER) expect(json.states[s]).toBeDefined();
  });
});

describe('exporter.buildSpriteSheet', () => {
  it('返回非空 blob', async () => {
    const blob = await buildSpriteSheet(makeMap());
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
  });
});

describe('exporter.exportZip —— zip 回环', () => {
  it('解压后含 pets/{pet-id}/pet.json 与 pets/{pet-id}/spritesheet.webp', async () => {
    const meta = makeMeta();
    const zipBlob = await exportZip(meta, makeMap());
    expect(zipBlob).toBeInstanceOf(Blob);
    expect(zipBlob.size).toBeGreaterThan(0);

    const zip = await JSZip.loadAsync(zipBlob);
    const prefix = `pets/${meta.id}`;
    const jsonFile = zip.file(`${prefix}/pet.json`);
    const sheetFile = zip.file(`${prefix}/spritesheet.webp`);
    expect(jsonFile).toBeTruthy();
    expect(sheetFile).toBeTruthy();

    const jsonText = await jsonFile!.async('string');
    const json = JSON.parse(jsonText);
    expect(json.id).toBe(meta.id);
    expect(Object.keys(json.states).length).toBe(9);
  });
});

describe('exporter 动态行（v1.2）', () => {
  it('含 16 帧态时 rows 大于 9，且每态写 startRow', () => {
    const meta = makeMeta();
    const config = buildConfig(meta, makeMapHighFrame());
    // waving 16 帧占 2 行 → 总行数 = 9 + 1 = 10
    expect(config.spriteSheet.rows).toBe(10);
    expect(config.spriteSheet.height).toBe(10 * FRAME_H);
    for (const s of STATE_ORDER) {
      expect(typeof config.states[s].startRow).toBe('number');
    }
    expect(config.states.waving.frameCount).toBe(16);
  });
});

describe('exporter Codex 兼容降采样（T07）', () => {
  it('codexCompat 时超 8 帧态被均匀降采样回 8 帧', () => {
    const meta = makeMeta();
    const config = buildConfig(meta, makeMapHighFrame(), { codexCompat: true });
    expect(config.states.waving.frameCount).toBe(8); // 16 → 8
    expect(config.spriteSheet.rows).toBe(9); // 全部 ≤8 → 9 行
  });

  it('codexCompat 导出 zip 后 pet.json 反映降采样', async () => {
    const meta2 = makeMeta();
    const zipBlob = await exportZip(meta2, makeMapHighFrame(), { codexCompat: true });
    const zip = await JSZip.loadAsync(zipBlob);
    const jsonText = await zip.file(`pets/${meta2.id}/pet.json`)!.async('string');
    const json = JSON.parse(jsonText);
    expect(json.states.waving.frameCount).toBe(8);
  });

  it('未开启 codexCompat 时保留高帧', () => {
    const meta = makeMeta();
    const config = buildConfig(meta, makeMapHighFrame());
    expect(config.states.waving.frameCount).toBe(16);
  });
});

describe('exporter Codex 兼容降采样（64 帧，T07 强化 / Case 4）', () => {
  /** 带原始下标的可追踪帧（__seq）。 */
  function framesSeq(count: number): Frame[] {
    return Array.from({ length: count }, (_, i) => ({
      width: FRAME_W,
      height: FRAME_H,
      blob: Object.assign(new Blob(['x'], { type: 'image/webp' }), { __seq: i }),
    }));
  }

  it('codexCompat 时 64 帧态被均匀降采样回 8 帧', () => {
    const meta = makeMeta();
    const m = new Map<PetState, Frame[]>();
    for (const s of STATE_ORDER) m.set(s, frames(8));
    m.set('waving', frames(64));
    const config = buildConfig(meta, m, { codexCompat: true });
    expect(config.states.waving.frameCount).toBe(8); // 64 → 8
    expect(config.spriteSheet.rows).toBe(9); // 全部 ≤8 → 9 行
  });

  it('downsampleForCodex 对 64 帧态返回 8 帧且 changed=true（均匀抽下标 0,9,18,27,36,45,54,63）', () => {
    const m = new Map<PetState, Frame[]>();
    m.set('idle', framesSeq(64));
    const { frames: out, changed } = downsampleForCodex(m);
    expect(changed).toBe(true);
    expect(out.get('idle')!.length).toBe(8);
    const idxs = out.get('idle')!.map((f) => (f.blob as any).__seq);
    expect(idxs).toEqual([0, 9, 18, 27, 36, 45, 54, 63]); // 均匀抽 8 帧
  });
});
