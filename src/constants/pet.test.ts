/**
 * 测试：src/constants/pet.ts
 * 覆盖不变量：STATE_ORDER 长度=9 且顺序严格；FRAME/SHEET 尺寸常量；makePetId 格式与唯一性。
 */
import { describe, it, expect } from 'vitest';
import {
  STATE_ORDER,
  FRAME_W,
  FRAME_H,
  COLS,
  ROWS,
  SHEET_W,
  SHEET_H,
  MAX_FRAMES_PER_STATE,
  MP4_MAX_FRAMES,
  DEFAULT_STRIP_FRAMES,
  DEFAULT_FPS,
  SCHEMA_VERSION,
  AUTODEMO_POOL,
  makePetId,
} from './pet';

describe('STATE_ORDER 不变量', () => {
  it('长度严格为 9', () => {
    expect(STATE_ORDER.length).toBe(9);
  });

  it('顺序严格为 idle/running-right/running-left/waving/jumping/failed/waiting/running/review', () => {
    expect([...STATE_ORDER]).toEqual([
      'idle',
      'running-right',
      'running-left',
      'waving',
      'jumping',
      'failed',
      'waiting',
      'running',
      'review',
    ]);
  });

  it('每个状态下标 = 精灵图行号（row）', () => {
    STATE_ORDER.forEach((s, i) => {
      expect(STATE_ORDER.indexOf(s)).toBe(i);
    });
  });
});

describe('帧 / 精灵图尺寸常量', () => {
  it('单帧尺寸 FRAME_W=192, FRAME_H=208', () => {
    expect(FRAME_W).toBe(192);
    expect(FRAME_H).toBe(208);
  });

  it('网格 COLS=8, ROWS=9', () => {
    expect(COLS).toBe(8);
    expect(ROWS).toBe(9);
  });

  it('精灵图总尺寸 SHEET_W=1536, SHEET_H=1872 且由常量推导', () => {
    expect(SHEET_W).toBe(COLS * FRAME_W);
    expect(SHEET_H).toBe(ROWS * FRAME_H);
    expect(SHEET_W).toBe(1536);
    expect(SHEET_H).toBe(1872);
  });

  it('默认横条帧数 / 帧率 / schema 版本', () => {
    expect(DEFAULT_STRIP_FRAMES).toBe(8);
    expect(DEFAULT_FPS).toBe(12);
    expect(SCHEMA_VERSION).toBe('1.0');
  });
});

describe('v1.2 帧数上限', () => {
  it('MAX_FRAMES_PER_STATE = 64（单状态帧数硬上限）', () => {
    expect(MAX_FRAMES_PER_STATE).toBe(64);
  });

  it('MP4_MAX_FRAMES 复用 MAX_FRAMES_PER_STATE = 64（UI 输入上限与全局一致）', () => {
    expect(MP4_MAX_FRAMES).toBe(MAX_FRAMES_PER_STATE);
    expect(MP4_MAX_FRAMES).toBe(64);
  });

  it('COLS 仍为 8，列宽唯一真相源不变', () => {
    expect(COLS).toBe(8);
  });
});

describe('AUTODEMO_POOL', () => {
  it('仅包含 idle/waving/jumping', () => {
    expect([...AUTODEMO_POOL]).toEqual(['idle', 'waving', 'jumping']);
    for (const s of AUTODEMO_POOL) {
      expect(STATE_ORDER).toContain(s);
    }
  });
});

describe('makePetId', () => {
  it('格式为 slug + "-" + base36 时间戳', () => {
    const id = makePetId('My Pet');
    expect(id).toMatch(/^my-pet-[0-9a-z]+$/);
    const suffix = id.split('-').pop() as string;
    // base36 仅含 0-9a-z
    expect(suffix).toMatch(/^[0-9a-z]+$/);
    // 时间戳应为数值的 base36 表示
    expect(Number.parseInt(suffix, 36)).not.toBeNaN();
  });

  it('中文 / 空格 / 特殊字符被 slug 化（非字母数字被剥离，空 slug 回退 pet）', () => {
    // 中文等非 [a-z0-9] 字符被替换为 '-' 并坍缩为空，最终回退为 'pet'
    expect(makePetId('我的 宠物!!')).toMatch(/^pet-[0-9a-z]+$/);
    expect(makePetId('  Hello_World  ')).toMatch(/^hello-world-[0-9a-z]+$/);
  });

  it('空名回退为 pet slug', () => {
    expect(makePetId('   ')).toMatch(/^pet-[0-9a-z]+$/);
  });

  it('不同名称生成不同 id（格式内保证 slug 区分）', () => {
    const a = makePetId('Cat');
    const b = makePetId('Dog');
    expect(a).not.toBe(b);
    expect(a.startsWith('cat-')).toBe(true);
    expect(b.startsWith('dog-')).toBe(true);
  });

  it('批量不同名称均唯一', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) ids.add(makePetId(`pet-${i}`));
    expect(ids.size).toBe(1000);
  });
});
