/**
 * 测试：src/engine/StateSource.ts + ManualStateSource.ts + AutoDemoStateSource.ts
 *  - Manual.set 即时改变 getCurrentState，并通过 onChange 回调通知；
 *  - AutoDemo.getCurrentState 始终落在 AUTODEMO_POOL（idle/waving/jumping）；
 *  - StateSourceRegistry / registerStateSource 可插拔注入。
 */
import { describe, it, expect, vi } from 'vitest';
import {
  StateSourceRegistry,
  registerStateSource,
  stateSourceRegistry,
} from './StateSource';
import { ManualStateSource } from './ManualStateSource';
import { AutoDemoStateSource } from './AutoDemoStateSource';
import { AUTODEMO_POOL } from '../constants/pet';
import type { PetState } from '../constants/pet';
import type { StateSource } from '../types';

describe('ManualStateSource', () => {
  it('初始状态为 idle', () => {
    const s = new ManualStateSource();
    expect(s.getCurrentState()).toBe('idle');
    expect(s.type).toBe('manual');
  });

  it('set 即时改变 getCurrentState', () => {
    const s = new ManualStateSource();
    s.set('waving');
    expect(s.getCurrentState()).toBe('waving');
    s.set('jumping');
    expect(s.getCurrentState()).toBe('jumping');
  });

  it('set 同态不触发 onChange；切态触发 onChange', () => {
    const s = new ManualStateSource();
    const cb = vi.fn();
    s.onChange(cb);
    s.set('idle'); // 与初始相同，不应触发
    expect(cb).not.toHaveBeenCalled();
    s.set('waving');
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith('waving');
  });

  it('start/stop 为无操作且不抛错', () => {
    const s = new ManualStateSource();
    expect(() => {
      s.start();
      s.stop();
    }).not.toThrow();
  });
});

describe('AutoDemoStateSource', () => {
  it('初始状态在 AUTODEMO_POOL 内', () => {
    const s = new AutoDemoStateSource();
    expect(AUTODEMO_POOL).toContain(s.getCurrentState());
  });

  it('start 后立即切换到的状态仍在 AUTODEMO_POOL 内', () => {
    const s = new AutoDemoStateSource();
    s.start();
    expect(AUTODEMO_POOL).toContain(s.getCurrentState());
    s.stop();
  });

  it('多次切换后 getCurrentState 始终落在 AUTODEMO_POOL（不变量）', () => {
    const s = new AutoDemoStateSource();
    // 禁用真实定时器，避免遗留 handle；tick 同步挑选下一态
    const orig = (window as any).setTimeout;
    (window as any).setTimeout = (() => 0) as any;
    try {
      let ok = true;
      for (let i = 0; i < 500; i++) {
        (s as any).tick();
        if (!(AUTODEMO_POOL as readonly PetState[]).includes(s.getCurrentState())) {
          ok = false;
          break;
        }
      }
      expect(ok).toBe(true);
    } finally {
      (window as any).setTimeout = orig;
      s.stop();
    }
  });

  it('onChange 在切换时被调用且参数为池内状态', () => {
    const s = new AutoDemoStateSource();
    const seen: PetState[] = [];
    s.onChange((st) => seen.push(st));
    const orig = (window as any).setTimeout;
    (window as any).setTimeout = (() => 0) as any;
    try {
      (s as any).tick();
    } finally {
      (window as any).setTimeout = orig;
      s.stop();
    }
    expect(seen.length).toBeGreaterThanOrEqual(1);
    for (const st of seen) expect(AUTODEMO_POOL).toContain(st);
  });
});

describe('StateSourceRegistry / registerStateSource', () => {
  it('注册后可按类型取出，list 包含类型', () => {
    const reg = new StateSourceRegistry();
    const manual = new ManualStateSource();
    reg.register('manual', manual);
    expect(reg.get('manual')).toBe(manual);
    expect(reg.list()).toContain('manual');
  });

  it('unregister 移除；get 返回 undefined', () => {
    const reg = new StateSourceRegistry();
    const manual = new ManualStateSource();
    reg.register('manual', manual);
    reg.unregister('manual');
    expect(reg.get('manual')).toBeUndefined();
  });

  it('registerStateSource 全局入口可注入并供引擎消费', () => {
    const fake: StateSource = {
      type: 'fake',
      start() {},
      stop() {},
      getCurrentState: () => 'idle',
      onChange() {},
    };
    registerStateSource('fake', fake);
    expect(stateSourceRegistry.get('fake')).toBe(fake);
    stateSourceRegistry.unregister('fake');
  });
});
