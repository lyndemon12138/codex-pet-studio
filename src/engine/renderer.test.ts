/**
 * 测试：src/engine/renderer.ts（v1.2 新增，回归护栏）
 *
 * 锁定：
 *  - 新坐标公式 row = startRow + floor(frameIndex / COLS)，col = frameIndex % COLS
 *  - startRow 缺省时回退 STATE_ORDER.indexOf(state)（v1.1 逐像素一致）
 *  - startRowOf 回填规则（startRow ?? row ?? index）
 *  - computeStateLayout / spanRows 不变量
 *  - normalizePetConfig 为 v1.1 数据补全 startRow
 */
import { describe, it, expect, beforeEach } from 'vitest';

import { drawFrame } from './renderer';
import {
  startRowOf,
  spanRows,
  computeStateLayout,
  normalizePetConfig,
} from '../assets/sheetLayout';
import {
  COLS,
  FRAME_W,
  FRAME_H,
  STATE_ORDER,
  MAX_FRAMES_PER_STATE,
} from '../constants/pet';
import type { StateMapping, PetConfig, PetMeta } from '../types';

function makeCtx(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = FRAME_W;
  canvas.height = FRAME_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ctx');
  return ctx;
}

function lastDraw9(): { sx: number; sy: number } | undefined {
  const log = (globalThis as any).__drawLog as any[];
  const d = [...log].reverse().find((x) => x.kind === '9');
  return d ? { sx: d.sx, sy: d.sy } : undefined;
}

function meta(): PetMeta {
  return {
    id: 't',
    name: 't',
    schemaVersion: '1.0',
    defaultFps: 12,
    createdAt: '',
    updatedAt: '',
  };
}

beforeEach(() => {
  (globalThis as any).__drawLog.length = 0;
});

describe('drawFrame 坐标公式（v1.2 动态行跨度）', () => {
  it('未传 startRow → 回退状态下标（v1.1 行为）', () => {
    const ctx = makeCtx();
    drawFrame(ctx, {} as CanvasImageSource, 'idle', 5);
    const d = lastDraw9()!;
    // idle 下标 0 → row 0, col 5
    expect(d.sx).toBe(5 * FRAME_W);
    expect(d.sy).toBe(0);
  });

  it('startRow=5, frameIndex=10 → row=5+1=6, col=2', () => {
    const ctx = makeCtx();
    drawFrame(ctx, {} as CanvasImageSource, 'idle', 10, 5);
    const d = lastDraw9()!;
    expect(d.sx).toBe(2 * FRAME_W);
    expect(d.sy).toBe(6 * FRAME_H);
  });

  it('startRow=0 但 frameIndex=8 → 跨入第 1 行（col 0, row 1）', () => {
    const ctx = makeCtx();
    drawFrame(ctx, {} as CanvasImageSource, 'idle', 8, 0);
    const d = lastDraw9()!;
    expect(d.sx).toBe(0);
    expect(d.sy).toBe(1 * FRAME_H);
  });

  it('列方向取模：frameIndex=COLS+3 → col 3, startRow 不变', () => {
    const ctx = makeCtx();
    drawFrame(ctx, {} as CanvasImageSource, 'waving', COLS + 3, 3);
    const d = lastDraw9()!;
    // waving 下标 3, startRow=3 → row 4, col 3
    expect(d.sx).toBe(3 * FRAME_W);
    expect(d.sy).toBe((3 + 1) * FRAME_H);
  });
});

describe('startRowOf 回填规则', () => {
  it('v1.2（有 startRow）→ 读 startRow', () => {
    const m: StateMapping = { startRow: 4, frameCount: 10, fps: 12 };
    expect(startRowOf(m, 1)).toBe(4);
  });

  it('v1.1（仅 row）→ 读 row（零迁移）', () => {
    const m: StateMapping = { row: 3, frameCount: 8, fps: 12 };
    expect(startRowOf(m, 1)).toBe(3);
  });

  it('两者皆缺 → 兜底 index', () => {
    const m: StateMapping = { frameCount: 0, fps: 12 };
    expect(startRowOf(m, 7)).toBe(7);
  });
});

describe('spanRows 不变量', () => {
  it('0 帧占 1 行；8 帧占 1 行；9 帧占 2 行；64 帧占 8 行；超 64 夹到 8 行', () => {
    expect(spanRows(0)).toBe(1);
    expect(spanRows(8)).toBe(1);
    expect(spanRows(9)).toBe(2);
    expect(spanRows(64)).toBe(8);
    expect(spanRows(100)).toBe(8);
    expect(spanRows(MAX_FRAMES_PER_STATE)).toBe(8);
  });
});

describe('computeStateLayout 累计 startRow', () => {
  it('全 8 帧态 → startRow == 状态下标，totalRows=9', () => {
    const m = new Map<string, unknown[]>();
    STATE_ORDER.forEach((s) => m.set(s, new Array(8).fill(0)));
    const { layout, totalRows } = computeStateLayout(m as any);
    STATE_ORDER.forEach((s, i) => expect(layout[s].startRow).toBe(i));
    expect(totalRows).toBe(9);
  });

  it('idle 10 帧 → idle 占 2 行，waving 的 startRow=4（中间含 2 个 0 帧态各占 1 行）', () => {
    const m = new Map<string, unknown[]>();
    STATE_ORDER.forEach((s) => m.set(s, new Array(0).fill(0)));
    m.set('idle', new Array(10).fill(0));
    const { layout, totalRows } = computeStateLayout(m as any);
    expect(layout.idle.frameCount).toBe(10);
    expect(layout.idle.startRow).toBe(0);
    expect(layout.waving.startRow).toBe(4);
    expect(totalRows).toBe(10);
  });
});

describe('normalizePetConfig 回填 v1.1 数据', () => {
  it('v1.1 配置（只有 row）→ 每态 startRow 被回填为 row', () => {
    const config: PetConfig = {
      ...meta(),
      spriteSheet: {
        file: 'spritesheet.webp',
        width: 1536,
        height: 1872,
        frameWidth: FRAME_W,
        frameHeight: FRAME_H,
        columns: COLS,
        rows: 9,
      },
      states: {} as any,
      defaultFps: 12,
    };
    STATE_ORDER.forEach((s, i) => {
      (config.states as any)[s] = { row: i, frameCount: 8, fps: 12 };
    });
    const out = normalizePetConfig(config);
    STATE_ORDER.forEach((s, i) => {
      expect(out.states[s].startRow).toBe(i);
    });
  });
});

describe('v1.1 向后兼容：渲染坐标逐像素一致（Case 1）', () => {
  it('v1.1 pet.json（仅 row）→ 回填 startRow 后，第 N 态第 i 帧落在 row=N, col=i%8', () => {
    // 构造 v1.1 配置：每个状态只有 row，无 startRow
    const config: PetConfig = {
      ...meta(),
      spriteSheet: {
        file: 'spritesheet.webp',
        width: 1536,
        height: 1872,
        frameWidth: FRAME_W,
        frameHeight: FRAME_H,
        columns: COLS,
        rows: 9,
      },
      states: {} as any,
      defaultFps: 12,
    };
    STATE_ORDER.forEach((s, i) => {
      (config.states as any)[s] = { row: i, frameCount: 8, fps: 12 };
    });
    const out = normalizePetConfig(config); // 回填 startRow = row
    for (const s of STATE_ORDER) {
      const idx = STATE_ORDER.indexOf(s);
      const startRow = startRowOf(out.states[s], idx);
      expect(startRow).toBe(idx); // 回填即原行号 N
      for (let i = 0; i < 8; i++) {
        (globalThis as any).__drawLog.length = 0;
        const ctx = makeCtx();
        drawFrame(ctx, {} as CanvasImageSource, s, i, startRow);
        const d = lastDraw9()!;
        expect(d.sx).toBe((i % COLS) * FRAME_W);
        expect(d.sy).toBe(startRow * FRAME_H); // = 原行号 N，与 v1.1 一致
      }
    }
  });
});
