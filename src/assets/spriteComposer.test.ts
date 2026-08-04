/**
 * 测试：src/assets/spriteComposer.ts
 * 通过 mock ../utils/canvas 的 blobToImage 把 blob 上的 __id 透传到绘制用 Image，
 * 再借助 setup 记录的 5 参 drawImage 调用验证：
 *  - 输出画布尺寸严格 1536×1872；
 *  - 状态索引 i 的帧落在第 i 行（dy=i*208），列偏移 dx=col*192；
 *  - 某态为空时该态用 idle 帧兜底；
 *  - 合成产物 blob 非空（webp 或 png 回退）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../utils/canvas', () => ({
  canvasToBlob: vi.fn((_canvas: any, type = 'image/webp') => {
    const b = new Blob(['sheet'], { type });
    (b as any).__id = 'sheet';
    return Promise.resolve(b);
  }),
  blobToImage: vi.fn(async (blob: any) => {
    const img: any = Object.create(HTMLImageElement.prototype);
    img.__id = blob.__id;
    return img;
  }),
  fileToImage: vi.fn(),
}));

import { compose } from './spriteComposer';
import { STATE_ORDER, FRAME_W, FRAME_H, SHEET_W, SHEET_H } from '../constants/pet';
import type { PetState, Frame } from '../types';

function frame(id: number): Frame {
  const b = new Blob([`f${id}`], { type: 'image/webp' });
  (b as any).__id = id;
  return { width: FRAME_W, height: FRAME_H, blob: b };
}

/** 为全部 9 态提供帧（未指定则用 fallback 帧数），避免空态回落到 idle 干扰坐标断言。 */
function fullMap(
  counts: Partial<Record<PetState, number>>,
  fallback = 1,
): Map<PetState, Frame[]> {
  const m = new Map<PetState, Frame[]>();
  for (const s of STATE_ORDER) {
    const c = counts[s] ?? fallback;
    m.set(s, Array.from({ length: c }, (_, i) => frame((s as string).length * 100 + i)));
  }
  return m;
}

function log(): any[] {
  return (globalThis as any).__drawLog;
}
function canvases(): any[] {
  return (globalThis as any).__canvases;
}

beforeEach(() => {
  (globalThis as any).__drawLog.length = 0;
  (globalThis as any).__canvases.length = 0;
});

describe('compose 画布尺寸', () => {
  it('输出画布严格 1536×1872', async () => {
    await compose(fullMap({ idle: 3 }));
    const sheet = canvases().find((c) => c.width === SHEET_W);
    expect(sheet).toBeDefined();
    expect(sheet.width).toBe(SHEET_W);
    expect(sheet.height).toBe(SHEET_H);
  });
});

describe('compose 坐标不变量', () => {
  it('状态 i 的帧落在第 i 行（dy=i*208），列偏移 dx=col*192', async () => {
    // 为全部 9 态提供帧（idle 3 张、waving 2 张，其余各 1 张），避免空态回落干扰
    await compose(fullMap({ idle: 3, waving: 2 }));

    const calls = log().filter((d) => d.kind === '5');
    // 预期：idle 行 3 张 + waving 行 2 张 + 其余 7 行各 1 张 = 12
    expect(calls.length).toBe(12);

    // 校验每一行
    const byRow = new Map<number, number[]>();
    for (const d of calls) {
      const row = Math.round(d.dy / FRAME_H);
      const col = Math.round(d.dx / FRAME_W);
      expect(d.dy).toBe(row * FRAME_H);
      expect(d.dx).toBe(col * FRAME_W);
      if (!byRow.has(row)) byRow.set(row, []);
      byRow.get(row)!.push(col);
    }
    // idle 行（0）：列 0,1,2
    expect(byRow.get(0)!.sort((a, b) => a - b)).toEqual([0, 1, 2]);
    // waving 行（3）：列 0,1
    expect(byRow.get(3)!.sort((a, b) => a - b)).toEqual([0, 1]);
    // 其余 7 行各 1 张且落在第 0 列
    for (let r = 0; r < 9; r++) {
      if (r !== 0 && r !== 3) expect(byRow.get(r)).toEqual([0]);
    }
  });

  it('帧数超过 COLS(8) 时按真实帧数跨多行绘制（idle 10 帧 → 2 行共 10 张）', async () => {
    await compose(fullMap({ idle: 10 }));
    const idleDraws = log().filter((d) => d.kind === '5' && d.dy <= 1 * FRAME_H);
    expect(idleDraws.length).toBe(10); // 不再截断到 8
    const row0 = idleDraws.filter((d) => d.dy === 0);
    const row1 = idleDraws.filter((d) => d.dy === 1 * FRAME_H);
    expect(row0.length).toBe(8);
    expect(row1.length).toBe(2);
  });
});

describe('compose 动态行跨度（v1.2）', () => {
  it('某态 16 帧 → 占 2 行，总行数 = 2 + 8 = 10，画布高 10*208', async () => {
    await compose(fullMap({ idle: 16 }));
    const sheet = canvases().find((c) => c.width === SHEET_W);
    expect(sheet).toBeDefined();
    expect(sheet.height).toBe(10 * FRAME_H);

    const idleDraws = log().filter((d) => d.kind === '5' && d.dy <= 1 * FRAME_H);
    expect(idleDraws.length).toBe(16); // 跨两行（8 + 8）
    expect(idleDraws.filter((d) => d.dy === 0).length).toBe(8);
    expect(idleDraws.filter((d) => d.dy === 1 * FRAME_H).length).toBe(8);
  });

  it('高帧态（41 帧）正确落位到 ceil(41/8)=6 行，起始行沿用累计 startRow', async () => {
    // idle 41 帧 → 占 6 行（startRow 0..5）；
    // running-right / running-left 各 1 行，故 waving 落 startRow=8
    await compose(fullMap({ idle: 41, waving: 3 }));
    const waving = log().filter((d) => d.kind === '5' && d.dy === 8 * FRAME_H);
    expect(waving.length).toBe(3); // waving 占 startRow=8 行，列 0..2
    // idle 跨 6 行共 41 张
    const idleDraws = log().filter(
      (d) => d.kind === '5' && d.dy >= 0 && d.dy <= 5 * FRAME_H,
    );
    expect(idleDraws.length).toBe(41);
  });
});

describe('compose 空态兜底', () => {
  it('某态为空时整行用 idle 帧填充', async () => {
    // idle 有 3 帧（ids 300,301,302）；review(行8) 为空，应回落到 idle
    const idleIds = [300, 301, 302];
    const m = new Map<PetState, Frame[]>();
    for (const s of STATE_ORDER) m.set(s, []);
    m.set('idle', idleIds.map((id) => frame(id)));
    // review 留空

    await compose(m);

    const reviewRow = log().filter((d) => d.kind === '5' && d.dy === 8 * FRAME_H);
    expect(reviewRow.length).toBe(3); // 用 idle 的 3 帧
    for (const d of reviewRow) {
      expect(idleIds).toContain(d.source.__id);
    }
  });

  it('idle 也为空时走灰块兜底且不抛错，产物非空', async () => {
    const m = new Map<PetState, Frame[]>();
    for (const s of STATE_ORDER) m.set(s, []);
    const blob = await compose(m);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
  });
});

describe('compose 产物', () => {
  it('返回非空 blob（webp 路径）', async () => {
    const blob = await compose(fullMap({ idle: 8 }));
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
    expect((blob as any).__id).toBe('sheet');
  });
});

describe('compose 超大精灵图预警（P1-02 / TOTAL_ROWS_WARN=36）', () => {
  it('总行数 > 36 时触发 console.warn（含阈值信息）', async () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const m = new Map<PetState, Frame[]>();
      const big = Array.from({ length: 64 }, () => frame(90001));
      const one = [frame(90002)];
      (['idle', 'running-right', 'running-left', 'waving', 'jumping'] as PetState[]).forEach(
        (s) => m.set(s, big),
      );
      (['failed', 'waiting', 'running', 'review'] as PetState[]).forEach((s) => m.set(s, one));
      await compose(m); // 5 态×8 行 + 4 态×1 行 = 44 行 > 36
      expect(spy).toHaveBeenCalled();
      const msg = spy.mock.calls.map((c) => String(c[0])).join(' ');
      expect(msg).toContain(String(36)); // 阈值出现于提示
    } finally {
      spy.mockRestore();
    }
  });

  it('总行数 = 9（全 1 帧）时不触发 console.warn', async () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await compose(fullMap({})); // 9 态各 1 帧 → 9 行
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('compose 单态 64 帧（v1.2 上限，Case 2）', () => {
  it('64 帧占 8 行，渲染 64 个不同帧，不被截断到 8', async () => {
    const m = new Map<PetState, Frame[]>();
    // 每态先给 1 帧（避免 idle 兜底干扰），idle 单独覆盖为 64 帧
    for (const s of STATE_ORDER) {
      m.set(s, [frame((s as string).length * 1000 + 1)]);
    }
    m.set('idle', Array.from({ length: 64 }, (_, i) => frame(800 + i))); // 800..863
    await compose(m);

    const idleDraws = log().filter(
      (d) => d.kind === '5' && d.source && d.source.__id >= 800 && d.source.__id < 864,
    );
    expect(idleDraws.length).toBe(64); // 64 帧全部绘制，未截断
    const rows = new Set(idleDraws.map((d) => Math.round(d.dy / FRAME_H)));
    expect([...rows].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]); // 占 8 行
    for (let r = 0; r < 8; r++) {
      expect(idleDraws.filter((d) => Math.round(d.dy / FRAME_H) === r).length).toBe(8);
    }
    // 画布总高 = idle 8 行 + 其余 8 态各 1 行 = 16 行
    const sheet = canvases().find((c) => c.width === SHEET_W);
    expect(sheet.height).toBe(16 * FRAME_H);
  });
});
