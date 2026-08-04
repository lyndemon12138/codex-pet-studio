/**
 * 测试：src/assets/videoExtractor.ts
 *  - computeFrameTimestamps（纯函数）：均匀性 / fps 推导+8 截断 / clamp / 空区间返回 [] / 单帧取中点
 *  - extractVideoFrames + MockVideoProvider：seek 顺序与时间戳一致、snap 次数、onProgress、
 *    finally 中 dispose、各错误码路径（UNSUPPORTED_CODEC/INVALID_DURATION/SEEK_FAILED/BLANK_FRAME/CANVAS_CTX）
 *  - 集成：MockVideoProvider 产出的原尺寸 canvas 经 normalize.normalizeRawFrames 产出 192×208
 */
import { describe, it, expect } from 'vitest';
import {
  computeFrameTimestamps,
  extractVideoFrames,
  ExtractError,
  MockVideoProvider,
} from './videoExtractor';
import * as normalize from './normalize';
import { FRAME_W, FRAME_H, MAX_FRAMES_PER_STATE } from '../constants/pet';
import type { PetState } from '../constants/pet';

const STATE: PetState = 'running' as PetState;

describe('computeFrameTimestamps —— 纯函数', () => {
  it('uniform：4 帧在 [0,10] 上均匀取点且间隔相等', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 4 });
    expect(ts).toHaveLength(4);
    expect(ts[0]).toBeCloseTo(0);
    expect(ts[3]).toBeCloseTo(10);
    const d1 = ts[1] - ts[0];
    const d2 = ts[2] - ts[1];
    const d3 = ts[3] - ts[2];
    expect(d1).toBeCloseTo(d2);
    expect(d2).toBeCloseTo(d3);
  });

  it('uniform：单帧取区间中点', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 1 });
    expect(ts).toHaveLength(1);
    expect(ts[0]).toBeCloseTo(5);
  });

  it('fps：无真实 fps 回退 DEFAULT_FPS(12)，1 秒跨度 → 推导 12 帧（受 MAX_FRAMES_PER_STATE=64 上限，不截断）', () => {
    const ts = computeFrameTimestamps({ duration: 1, mode: 'fps', videoFps: 12 });
    expect(ts).toHaveLength(12);
  });

  it('fps：按 videoFps 推导帧数，超出被 MAX_FRAMES_PER_STATE=64 截断', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'fps', videoFps: 100 });
    expect(ts).toHaveLength(MAX_FRAMES_PER_STATE); // 64
    expect(ts[ts.length - 1]).toBeCloseTo(10);
  });

  it('clamp：帧数超过 maxFrames 被截断到 MAX_FRAMES_PER_STATE=64', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 100 });
    expect(ts).toHaveLength(MAX_FRAMES_PER_STATE);
  });

  it('maxFrames 参数生效：限制为 4', () => {
    const ts = computeFrameTimestamps({
      duration: 10,
      mode: 'uniform',
      frames: 8,
      maxFrames: 4,
    });
    expect(ts).toHaveLength(4);
  });

  it('空区间返回 []：duration<=0', () => {
    expect(computeFrameTimestamps({ duration: 0, mode: 'uniform', frames: 4 })).toEqual([]);
  });

  it('空区间返回 []：start>=end', () => {
    expect(
      computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 4, start: 5, end: 3 }),
    ).toEqual([]);
  });

  it('空区间返回 []：非有限 duration', () => {
    expect(computeFrameTimestamps({ duration: Infinity, mode: 'uniform', frames: 4 })).toEqual(
      [],
    );
  });

  it('start/end 区间裁剪：仅 [2,6] 内抽帧', () => {
    const ts = computeFrameTimestamps({
      duration: 10,
      mode: 'uniform',
      frames: 3,
      start: 2,
      end: 6,
    });
    expect(ts).toHaveLength(3);
    expect(ts[0]).toBeCloseTo(2);
    expect(ts[2]).toBeCloseTo(6);
  });
});

describe('extractVideoFrames —— MockVideoProvider 编排', () => {
  it('seek 顺序与时间戳一致，snap 次数=帧数，finally 中 dispose', async () => {
    const provider = new MockVideoProvider({ meta: { duration: 10, width: 400, height: 300 } });
    const canvases = await extractVideoFrames(new File([], 'v.mp4'), {
      mode: 'uniform',
      frames: 4,
      provider,
    });
    expect(canvases).toHaveLength(4);
    expect(provider.snaps).toBe(4);
    expect(provider.disposed).toBe(true);
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 4 });
    expect(provider.seeks).toHaveLength(4);
    provider.seeks.forEach((t, i) => expect(t).toBeCloseTo(ts[i]));
  });

  it('onProgress 收到 (done,total)，末次为 (N,N)，done 递增', async () => {
    const provider = new MockVideoProvider({ meta: { duration: 10, width: 100, height: 100 } });
    const calls: [number, number][] = [];
    await extractVideoFrames(
      new File([], 'v.mp4'),
      { mode: 'uniform', frames: 3, provider },
      (done, total) => calls.push([done, total]),
    );
    expect(calls).toHaveLength(3);
    expect(calls[calls.length - 1]).toEqual([3, 3]);
    calls.forEach(([done], i) => expect(done).toBe(i + 1));
  });

  it('区间无效（start>=end）→ 抛 INVALID_DURATION 且 dispose', async () => {
    const provider = new MockVideoProvider({ meta: { duration: 10, width: 1, height: 1 } });
    await expect(
      extractVideoFrames(new File([], 'v.mp4'), {
        mode: 'uniform',
        frames: 4,
        start: 8,
        end: 3,
        provider,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_DURATION' });
    expect(provider.disposed).toBe(true);
  });

  it('loadError(UNSUPPORTED_CODEC) 透传且 dispose', async () => {
    const provider = new MockVideoProvider({
      meta: { duration: 10, width: 1, height: 1 },
      loadError: new ExtractError('UNSUPPORTED_CODEC', '不支持'),
    });
    await expect(
      extractVideoFrames(new File([], 'v.mp4'), { provider }),
    ).rejects.toBeInstanceOf(ExtractError);
    expect(provider.disposed).toBe(true);
  });

  it('loadError(INVALID_DURATION) 透传', async () => {
    const provider = new MockVideoProvider({
      meta: { duration: 10, width: 1, height: 1 },
      loadError: new ExtractError('INVALID_DURATION', '时长无效'),
    });
    await expect(
      extractVideoFrames(new File([], 'v.mp4'), { provider }),
    ).rejects.toMatchObject({ code: 'INVALID_DURATION' });
    expect(provider.disposed).toBe(true);
  });

  it('seekError(SEEK_FAILED) 透传且 dispose', async () => {
    const provider = new MockVideoProvider({
      meta: { duration: 10, width: 1, height: 1 },
      seekError: new ExtractError('SEEK_FAILED', '定位失败'),
    });
    await expect(
      extractVideoFrames(new File([], 'v.mp4'), { mode: 'uniform', frames: 2, provider }),
    ).rejects.toMatchObject({ code: 'SEEK_FAILED' });
    expect(provider.disposed).toBe(true);
  });

  it('snapError(BLANK_FRAME) 透传且 dispose', async () => {
    const provider = new MockVideoProvider({
      meta: { duration: 10, width: 1, height: 1 },
      snapError: new ExtractError('BLANK_FRAME', '空白帧'),
    });
    await expect(
      extractVideoFrames(new File([], 'v.mp4'), { mode: 'uniform', frames: 2, provider }),
    ).rejects.toMatchObject({ code: 'BLANK_FRAME' });
    expect(provider.disposed).toBe(true);
  });

  it('snapError(CANVAS_CTX) 透传且 dispose', async () => {
    const provider = new MockVideoProvider({
      meta: { duration: 10, width: 1, height: 1 },
      snapError: new ExtractError('CANVAS_CTX', '无画布'),
    });
    await expect(
      extractVideoFrames(new File([], 'v.mp4'), { mode: 'uniform', frames: 2, provider }),
    ).rejects.toMatchObject({ code: 'CANVAS_CTX' });
    expect(provider.disposed).toBe(true);
  });
});

describe('集成：extractVideoFrames + normalizeRawFrames → 192×208', () => {
  it('原尺寸 canvas 经归一化后全部为 192×208', async () => {
    const provider = new MockVideoProvider({ meta: { duration: 4, width: 640, height: 480 } });
    const canvases = await extractVideoFrames(new File([], 'v.mp4'), {
      mode: 'uniform',
      frames: 3,
      provider,
    });
    expect(canvases).toHaveLength(3);
    const frames = await normalize.normalizeRawFrames(canvases, STATE);
    expect(frames).toHaveLength(3);
    for (const f of frames) {
      expect(f.width).toBe(FRAME_W);
      expect(f.height).toBe(FRAME_H);
    }
  });
});
