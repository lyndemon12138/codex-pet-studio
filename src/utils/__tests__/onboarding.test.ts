/**
 * onboarding 单测：引导 key 判定 / 写入，含无 localStorage 环境容错。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ONBOARD_KEY, hasOnboarded, markOnboarded } from '../onboarding';

describe('onboarding', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('首启（无 key）应判定为未引导', () => {
    expect(hasOnboarded()).toBe(false);
  });

  it('markOnboarded 后 hasOnboarded 返回 true', () => {
    markOnboarded();
    expect(hasOnboarded()).toBe(true);
    expect(localStorage.getItem(ONBOARD_KEY)).not.toBeNull();
  });

  it('markOnboarded 幂等（重复调用无害）', () => {
    markOnboarded();
    markOnboarded();
    expect(hasOnboarded()).toBe(true);
  });

  it('无 localStorage 环境（getItem 抛错）→ 视为已引导，不弹', () => {
    const spy = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    expect(hasOnboarded()).toBe(true);
    spy.mockRestore();
  });

  it('无 localStorage 环境（setItem 抛错）→ markOnboarded 静默忽略', () => {
    const spy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    expect(() => markOnboarded()).not.toThrow();
    spy.mockRestore();
  });
});
