/**
 * 测试：src/engine/PetEngine.ts（v1.2 新增，覆盖 frameCountFor 夹 64 不夹 8）
 *
 * frameCountFor 为私有方法，这里通过 (engine as any) 直接访问以做单元断言；
 * 构造 PetConfig 后注入 engine.config，验证：
 *  - 单态 64 帧 → 返回 64（不被夹到 COLS=8，回归 v1.1 截断 Bug）
 *  - 单态超 64 → 夹到 MAX_FRAMES_PER_STATE（64）
 *  - 0 帧态回退 idle 帧数
 *  - 全 8 帧态 → 返回 8
 */
import { describe, it, expect } from 'vitest';
import { PetEngine } from './PetEngine';
import { MAX_FRAMES_PER_STATE, STATE_ORDER } from '../constants/pet';
import type { PetConfig, PetState } from '../types';

function makeConfig(overrides: Partial<Record<PetState, number>> = {}): PetConfig {
  const states = {} as Record<PetState, any>;
  STATE_ORDER.forEach((s, i) => {
    states[s] = { startRow: i, frameCount: overrides[s] ?? 8, fps: 12 };
  });
  return {
    schemaVersion: '1.0',
    id: 't',
    name: 't',
    spriteSheet: {
      file: 'spritesheet.webp',
      width: 1536,
      height: 1872,
      frameWidth: 192,
      frameHeight: 208,
      columns: 8,
      rows: 9,
    },
    states,
    defaultFps: 12,
    createdAt: '',
    updatedAt: '',
  };
}

function makeEngine(config: PetConfig): PetEngine {
  const engine = new PetEngine(document.createElement('canvas'));
  (engine as any).config = config;
  return engine;
}

describe('PetEngine.frameCountFor（v1.2 夹 64，不夹到 8）', () => {
  it('单态 64 帧 → 返回 64（不被夹到 COLS=8）', () => {
    const engine = makeEngine(makeConfig({ idle: 64 }));
    expect((engine as any).frameCountFor('idle')).toBe(64);
  });

  it('单态超 64（如 100）被夹到 MAX_FRAMES_PER_STATE=64', () => {
    const engine = makeEngine(makeConfig({ idle: 100 }));
    expect((engine as any).frameCountFor('idle')).toBe(MAX_FRAMES_PER_STATE);
  });

  it('0 帧态回退 idle 帧数', () => {
    const engine = makeEngine(makeConfig({ idle: 5, failed: 0 })); // idle=5, failed 显式 0 帧→触发回退
    expect((engine as any).frameCountFor('failed')).toBe(5); // 回退 idle
  });

  it('全 8 帧态 → 返回 8', () => {
    const engine = makeEngine(makeConfig()); // 默认 8
    expect((engine as any).frameCountFor('idle')).toBe(8);
  });
});
