/**
 * 测试：src/assets/normalize.ts
 * 通过 mock ../utils/canvas 的 fileToImage 给每张图打上可识别的 naturalWidth 标签，
 * 再借助 setup 中记录的 ctx.drawImage 调用，验证：
 *  - PNG 序列按文件名排序后帧顺序正确；
 *  - 横条按指定帧数等分裁切得到正确帧数与 sx 间距；
 *  - 非 192×208 输入经 regionToFrame 后输出恒为 192×208。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// mock 整个 canvas 工具模块：fileToImage 按文件名数字标签 naturalWidth；
// canvasToBlob 返回非空 blob；blobToImage 仅占位（normalize 不直接用）。
vi.mock('../utils/canvas', () => ({
  canvasToBlob: vi.fn((_canvas: any, type = 'image/webp') =>
    Promise.resolve(new Blob(['x'], { type })),
  ),
  fileToImage: vi.fn(async (file: File) => {
    const m = String(file.name).match(/(\d+)/);
    const n = m ? Number(m[1]) : 1;
    // HTMLImageElement.prototype.naturalWidth 是只读 getter，必须用 defineProperty 赋值
    const img: any = Object.create(HTMLImageElement.prototype);
    Object.defineProperty(img, 'naturalWidth', { value: n, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 100, configurable: true });
    return img;
  }),
  blobToImage: vi.fn(async () => Object.create(HTMLImageElement.prototype)),
}));

import * as normalize from './normalize';
import { FRAME_W, FRAME_H } from '../constants/pet';
import type { PetState } from '../constants/pet';

function file(name: string): File {
  return new File([new Uint8Array([1])], name, { type: 'image/png' });
}

function drawLog(): any[] {
  return (globalThis as any).__drawLog;
}

beforeEach(() => {
  (globalThis as any).__drawLog.length = 0;
  (globalThis as any).__canvases.length = 0;
});

describe('normalizePngSequence —— 按文件名排序', () => {
  it('乱序输入按文件名升序产出帧，且帧数一致', async () => {
    const files = [file('f3.png'), file('f1.png'), file('f2.png')];
    const frames = await normalize.normalizePngSequence(files, 'idle' as PetState);

    expect(frames.length).toBe(3);
    // 每张输出帧恒为 192×208
    for (const f of frames) {
      expect(f.width).toBe(FRAME_W);
      expect(f.height).toBe(FRAME_H);
    }
    // 记录到的 drawImage(9参) 的 sw（= 源图 naturalWidth 标签）应按文件数字升序
    const swSeq = drawLog().map((d) => d.sw);
    expect(swSeq).toEqual([1, 2, 3]);
  });

  it('单张非 192×208 图，输出帧仍归一为 192×208', async () => {
    const frames = await normalize.normalizePngSequence([file('big400.png')], 'idle' as PetState);
    expect(frames.length).toBe(1);
    expect(frames[0].width).toBe(FRAME_W);
    expect(frames[0].height).toBe(FRAME_H);
    // 源图 naturalWidth=400 应被作为 sw 传入 drawImage（证明收到原始尺寸再做归一）
    expect(drawLog()[0].sw).toBe(400);
  });
});

describe('normalizeStrip —— 等分裁切', () => {
  it('指定 8 帧得到 8 张，且 sx 等距分布', async () => {
    const n = 8;
    const frames = await normalize.normalizeStrip(file('strip.png'), n, 'running' as PetState);
    expect(frames.length).toBe(n);

    const calls = drawLog(); // 9 参 drawImage
    expect(calls.length).toBe(n);
    // 横条宽 = naturalWidth = 1（mock 默认），cellW = 1/8；sx = i * cellW
    calls.forEach((d, i) => {
      expect(d.sx).toBeCloseTo((i * 1) / n, 6);
    });
  });

  it('frames 为 0 时按至少 1 帧处理（不崩溃）', async () => {
    const frames = await normalize.normalizeStrip(file('strip.png'), 0, 'idle' as PetState);
    expect(frames.length).toBe(1);
  });
});

describe('normalizeRawFrames —— 原始帧直接归一', () => {
  it('输入 N 张图产出 N 帧，尺寸 192×208', async () => {
    const imgs = [1, 2, 3].map((n) => {
      const img: any = Object.create(HTMLImageElement.prototype);
      Object.defineProperty(img, 'naturalWidth', { value: n * 50, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 100, configurable: true });
      return img as CanvasImageSource;
    });
    const frames = await normalize.normalizeRawFrames(imgs, 'waving' as PetState);
    expect(frames.length).toBe(3);
    for (const f of frames) {
      expect(f.width).toBe(FRAME_W);
      expect(f.height).toBe(FRAME_H);
    }
  });
});
