/**
 * overlay 工具函数测试（v1.3 多浮层 ID 与错开摆放）。
 * 纯逻辑，不依赖 DOM 引擎，仅依赖 window 视口常量。
 */
import { describe, it, expect } from 'vitest';
import { genInstanceId, computeInitialPos } from './overlay';

describe('genInstanceId', () => {
  it('返回非空字符串', () => {
    const id = genInstanceId();
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  });

  it('连续生成 1000 个均唯一', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) ids.add(genInstanceId());
    expect(ids.size).toBe(1000);
  });

  it('任意两次调用结果不同', () => {
    expect(genInstanceId()).not.toBe(genInstanceId());
  });
});

describe('computeInitialPos', () => {
  it('index=0 落在锚点并位于视口内', () => {
    const p = computeInitialPos(0);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(window.innerWidth);
    expect(p.y).toBeLessThanOrEqual(window.innerHeight);
  });

  it('不同 index 在视口内错开（不重叠）', () => {
    const a = computeInitialPos(0);
    const b = computeInitialPos(1);
    expect(a.x).not.toBe(b.x);
    expect(a.y).not.toBe(b.y);
  });

  it('大 index 被 clamp 在视口内（不溢出）', () => {
    const p = computeInitialPos(10000);
    expect(p.x).toBeLessThanOrEqual(window.innerWidth - 1);
    expect(p.y).toBeLessThanOrEqual(window.innerHeight - 1);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeGreaterThanOrEqual(0);
  });

  it('非有限 index 按 0 处理（不抛错）', () => {
    const p = computeInitialPos(NaN);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
    expect(p.x).toBeGreaterThanOrEqual(0);
  });
});
