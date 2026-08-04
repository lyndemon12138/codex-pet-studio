/**
 * 测试：src/assets/AssetPipeline.ts 的 buildPetConfig
 * 纯逻辑：由宠物元数据 + 每态帧生成 pet.json 结构（PetConfig）。
 * 验证：含 STATE_ORDER 全部 9 态映射、spritesheet 元信息、fps、schema 版本、结构完整。
 */
import { describe, it, expect } from 'vitest';
import { buildPetConfig } from './AssetPipeline';
import {
  STATE_ORDER,
  FRAME_W,
  FRAME_H,
  SHEET_W,
  MAX_FRAMES_PER_STATE,
  SCHEMA_VERSION,
  makePetId,
} from '../constants/pet';
import type { PetMeta, PetState, Frame } from '../types';

function makeMeta(): PetMeta {
  const id = makePetId('测试宠物');
  const ts = new Date().toISOString();
  return {
    id,
    name: '测试宠物',
    description: '用于 buildPetConfig 测试',
    schemaVersion: SCHEMA_VERSION,
    defaultFps: 12,
    createdAt: ts,
    updatedAt: ts,
  };
}

function frames(count: number): Frame[] {
  return Array.from({ length: count }, () => ({
    width: FRAME_W,
    height: FRAME_H,
    blob: new Blob(['x'], { type: 'image/webp' }),
  }));
}

function makeMap(): Map<PetState, Frame[]> {
  // 部分态给 8 帧、一个态给 5 帧、一个态给 10 帧、其余 0 帧，
  // 用于验证 frameCount 截断（到 64）与动态 startRow / 动态总行数。
  const m = new Map<PetState, Frame[]>();
  STATE_ORDER.forEach((s) => m.set(s, []));
  m.set('idle', frames(8));
  m.set('waving', frames(5));
  m.set('jumping', frames(10)); // > 8，应保留为 10（上限 64）
  return m;
}

describe('buildPetConfig 结构不变量', () => {
  const meta = makeMeta();
  const map = makeMap();
  const config = buildPetConfig(meta, map);

  it('schemaVersion 与 id/name 正确透传', () => {
    expect(config.schemaVersion).toBe(SCHEMA_VERSION);
    expect(config.id).toBe(meta.id);
    expect(config.name).toBe(meta.name);
    expect(config.description).toBe(meta.description);
  });

  it('包含 STATE_ORDER 全部 9 态映射', () => {
    expect(Object.keys(config.states).length).toBe(9);
    for (const s of STATE_ORDER) {
      expect(config.states[s]).toBeDefined();
    }
  });

  it('每态 startRow 按帧数累计偏移（v1.1 回填规则）', () => {
    // idle(8→1行)=0, running-right(0→1)=1, running-left(0→1)=2,
    // waving(5→1)=3, jumping(10→2)=4, failed(0→1)=6 ...
    expect(config.states.idle.startRow).toBe(0);
    expect(config.states['running-right'].startRow).toBe(1);
    expect(config.states['running-left'].startRow).toBe(2);
    expect(config.states.waving.startRow).toBe(3);
    expect(config.states.jumping.startRow).toBe(4);
    expect(config.states.failed.startRow).toBe(6);
    expect(config.states.review.startRow).toBe(9);
  });

  it('frameCount 取 min(帧数, MAX_FRAMES_PER_STATE=64) 且 fps = defaultFps', () => {
    expect(config.states.idle.frameCount).toBe(8);
    expect(config.states.waving.frameCount).toBe(5);
    expect(config.states.jumping.frameCount).toBe(10); // 10 不超过 64，原样保留
    expect(config.states.failed.frameCount).toBe(0); // 未配置
    expect(config.states.jumping.frameCount).toBeLessThanOrEqual(MAX_FRAMES_PER_STATE);
    for (const s of STATE_ORDER) {
      expect(config.states[s].fps).toBe(meta.defaultFps);
    }
  });

  it('spritesheet 元信息：动态行（10 行）/ 宽 1536 / 高 10*208 / 8列 / 192×208', () => {
    expect(config.spriteSheet.file).toBe('spritesheet.webp');
    expect(config.spriteSheet.width).toBe(SHEET_W);
    expect(config.spriteSheet.height).toBe(10 * FRAME_H); // 动态总行数 10
    expect(config.spriteSheet.frameWidth).toBe(FRAME_W);
    expect(config.spriteSheet.frameHeight).toBe(FRAME_H);
    expect(config.spriteSheet.columns).toBe(8);
    expect(config.spriteSheet.rows).toBe(10); // 1+1+1+1+2+1+1+1+1
  });

  it('defaultFps / createdAt / updatedAt 透传', () => {
    expect(config.defaultFps).toBe(meta.defaultFps);
    expect(config.createdAt).toBe(meta.createdAt);
    expect(config.updatedAt).toBe(meta.updatedAt);
  });
});
