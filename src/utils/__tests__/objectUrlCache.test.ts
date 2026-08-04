/**
 * objectUrlCache 单测：URL 缓存复用 / 按态失效 / 整宠失效 / 全部回收。
 * 用 spy 替身 URL.createObjectURL / revokeObjectURL 断言调用次数与回收对象。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getFrameUrl,
  invalidateState,
  invalidatePet,
  revokeAll,
} from '../objectUrlCache';

function makeBlob(): Blob {
  return new Blob(['x'], { type: 'image/webp' });
}

describe('objectUrlCache', () => {
  const created: string[] = [];
  const revoked: string[] = [];

  beforeEach(() => {
    revokeAll();
    created.length = 0;
    revoked.length = 0;
    let counter = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const u = `blob:mock-${counter++}`;
      created.push(u);
      return u;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u: string) => {
      revoked.push(u);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('同一键复用同一 URL（不重复创建）', () => {
    const blob = makeBlob();
    const a = getFrameUrl('p1', 'idle', 0, blob);
    const b = getFrameUrl('p1', 'idle', 0, blob);
    expect(a).toBe(b);
    expect(created).toHaveLength(1);
  });

  it('不同键（不同 index / 不同 state）创建不同 URL', () => {
    const a = getFrameUrl('p1', 'idle', 0, makeBlob());
    const b = getFrameUrl('p1', 'idle', 1, makeBlob());
    const c = getFrameUrl('p1', 'running', 0, makeBlob());
    expect(new Set([a, b, c]).size).toBe(3);
    expect(created).toHaveLength(3);
  });

  it('invalidateState 回收该态 URL 并失效（下次重建新 URL）', () => {
    const url = getFrameUrl('p1', 'idle', 0, makeBlob());
    invalidateState('p1', 'idle');
    expect(revoked).toContain(url);
    const again = getFrameUrl('p1', 'idle', 0, makeBlob());
    expect(again).not.toBe(url);
    expect(created).toHaveLength(2);
  });

  it('invalidateState 不影响其他态（仍复用）', () => {
    const idle = getFrameUrl('p1', 'idle', 0, makeBlob());
    const run = getFrameUrl('p1', 'running', 0, makeBlob());
    invalidateState('p1', 'idle');
    expect(revoked).toContain(idle);
    expect(revoked).not.toContain(run);
    expect(getFrameUrl('p1', 'running', 0, makeBlob())).toBe(run);
  });

  it('invalidatePet 回收整宠所有态，不动其他宠物', () => {
    const a = getFrameUrl('p1', 'idle', 0, makeBlob());
    const b = getFrameUrl('p1', 'running', 0, makeBlob());
    const c = getFrameUrl('p2', 'idle', 0, makeBlob());
    invalidatePet('p1');
    expect(revoked).toEqual(expect.arrayContaining([a, b]));
    expect(revoked).not.toContain(c);
  });

  it('revokeAll 回收全部（下次重建新 URL）', () => {
    const a = getFrameUrl('p1', 'idle', 0, makeBlob());
    const b = getFrameUrl('p2', 'idle', 0, makeBlob());
    revokeAll();
    expect(revoked).toEqual(expect.arrayContaining([a, b]));
    expect(getFrameUrl('p1', 'idle', 0, makeBlob())).not.toBe(a);
  });
});
