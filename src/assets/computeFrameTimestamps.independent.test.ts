/**
 * 独立复核：src/assets/videoExtractor.ts 的 computeFrameTimestamps（纯函数）
 *
 * 本文件刻意「手工推导预期值」重新校验，不复制 engineer 的断言口径，以达成 QA 独立验证：
 *  - uniform 均匀性（端点 + 等距）
 *  - 单帧取中点
 *  - fps 模式帧数推导 + 截断到 MAX_FRAMES_PER_STATE=64（已放宽，不再限定 8）
 *  - frames 越界（100 / 0 / 负）clamp 到 [1, maxFrames]
 *  - maxFrames 硬上限
 *  - 空区间（duration<=0 / Infinity / start>=end / start==end）返回 []
 *  - start/end 边界外溢被 clamp
 *  - 指定子区间抽帧
 */
import { describe, it, expect } from 'vitest';
import { computeFrameTimestamps } from './videoExtractor';
import { MAX_FRAMES_PER_STATE } from '../constants/pet';

describe('computeFrameTimestamps —— QA 独立复核（手工预期值）', () => {
  it('uniform 5 帧 [0,10]：端点 0 与 10，内部等距 2.5', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 5 });
    expect(ts).toHaveLength(5);
    expect(ts[0]).toBeCloseTo(0);
    expect(ts[4]).toBeCloseTo(10);
    const step = 10 / (5 - 1);
    ts.forEach((t, i) => expect(t).toBeCloseTo(i * step));
  });

  it('uniform 单帧取区间中点（[0,10] → 5）', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 1 });
    expect(ts).toEqual([5]);
  });

  it('fps 模式：videoFps=10, duration=2 → round(20)=20（受 MAX_FRAMES_PER_STATE=64 上限，不截断）', () => {
    const ts = computeFrameTimestamps({ duration: 2, mode: 'fps', videoFps: 10 });
    expect(ts).toHaveLength(20);
    expect(ts[ts.length - 1]).toBeCloseTo(2);
  });

  it('fps 模式：无 videoFps → 回退 DEFAULT_FPS=12, duration=1 → 推导 12 帧', () => {
    const ts = computeFrameTimestamps({ duration: 1, mode: 'fps' });
    expect(ts).toHaveLength(12);
  });

  it('frames=100 → 截断到 MAX_FRAMES_PER_STATE=64（硬上限）', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 100 });
    expect(ts).toHaveLength(MAX_FRAMES_PER_STATE);
  });

  it('frames=0 或负数 → 下限钳到 1 帧（取中点）', () => {
    const z = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 0 });
    expect(z).toHaveLength(1);
    expect(z[0]).toBeCloseTo(5);
    const neg = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: -3 });
    expect(neg).toHaveLength(1);
  });

  it('maxFrames 硬上限：frames=8 但 maxFrames=3 → 仅 3 帧', () => {
    const ts = computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 8, maxFrames: 3 });
    expect(ts).toHaveLength(3);
  });

  it('空区间：duration=0 → []', () => {
    expect(computeFrameTimestamps({ duration: 0, mode: 'uniform', frames: 4 })).toEqual([]);
  });

  it('空区间：duration=Infinity → []', () => {
    expect(computeFrameTimestamps({ duration: Infinity, mode: 'uniform', frames: 4 })).toEqual([]);
  });

  it('空区间：start>=end → []', () => {
    expect(
      computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 4, start: 5, end: 3 }),
    ).toEqual([]);
  });

  it('空区间：start==end（退化为同点）→ []', () => {
    expect(
      computeFrameTimestamps({ duration: 10, mode: 'uniform', frames: 4, start: 4, end: 4 }),
    ).toEqual([]);
  });

  it('start 负越界被钳到 0，end 超界被钳到 duration', () => {
    const ts = computeFrameTimestamps({
      duration: 10,
      mode: 'uniform',
      frames: 3,
      start: -5,
      end: 100,
    });
    expect(ts).toHaveLength(3);
    expect(ts[0]).toBeCloseTo(0);
    expect(ts[2]).toBeCloseTo(10);
  });

  it('指定子区间 [2,6] 抽 3 帧 → 精确 [2,4,6]', () => {
    const ts = computeFrameTimestamps({
      duration: 10,
      mode: 'uniform',
      frames: 3,
      start: 2,
      end: 6,
    });
    expect(ts).toEqual([2, 4, 6]);
  });
});
