/**
 * 测试：src/storage/db.ts（原生 IndexedDB 封装）
 * 使用 fake-indexeddb（已在 vitest.setup.ts 全局引入）验证：
 *  - 宠物 CRUD（put/get/list/delete）；
 *  - 帧写入 / 读出 / loadFrames 保证 9 态齐全；
 *  - 当前选中宠物（localStorage）读写。
 */
import { describe, it, expect } from 'vitest';
import { db } from './db';
import { STATE_ORDER, SCHEMA_VERSION, makePetId } from '../constants/pet';
import type { PetMeta, PetState, Frame } from '../types';

function makeMeta(name: string): PetMeta {
  const id = makePetId(name);
  const ts = new Date().toISOString();
  return {
    id,
    name,
    description: 'db 测试',
    schemaVersion: SCHEMA_VERSION,
    defaultFps: 12,
    createdAt: ts,
    updatedAt: ts,
  };
}

function frames(count: number): Frame[] {
  return Array.from({ length: count }, (_, i) => ({
    width: 192,
    height: 208,
    blob: new Blob([`f${i}`], { type: 'image/webp' }),
  }));
}

describe('宠物元数据 CRUD', () => {
  it('putPet 后可 getPet 取回', async () => {
    const meta = makeMeta('数据库宠物A');
    await db.putPet(meta);
    const got = await db.getPet(meta.id);
    expect(got).toBeDefined();
    expect(got!.id).toBe(meta.id);
    expect(got!.name).toBe('数据库宠物A');
  });

  it('listPets 按 createdAt 升序', async () => {
    const a = makeMeta('orderA');
    const b = makeMeta('orderB');
    // 让 a 的创建时间更早
    a.createdAt = new Date(Date.now() - 10000).toISOString();
    b.createdAt = new Date().toISOString();
    await db.putPet(a);
    await db.putPet(b);
    const list = await db.listPets();
    const idxA = list.findIndex((m) => m.id === a.id);
    const idxB = list.findIndex((m) => m.id === b.id);
    expect(idxA).toBeLessThan(idxB);
  });

  it('deletePet 后 getPet 返回 undefined', async () => {
    const meta = makeMeta('待删除');
    await db.putPet(meta);
    await db.deletePet(meta.id);
    expect(await db.getPet(meta.id)).toBeUndefined();
  });
});

describe('帧存储', () => {
  it('saveFrames / getFrames 往返一致（帧数 / 尺寸保留）', async () => {
    const meta = makeMeta('帧宠物');
    await db.putPet(meta);
    const f = frames(6);
    await db.saveFrames(meta.id, 'idle', f);
    const got = await db.getFrames(meta.id, 'idle');
    expect(got.length).toBe(6);
    // 注：fake-indexeddb + jsdom 的 structuredClone 无法保留 Blob 实例（真实浏览器可），
    // 此处验证帧的元数据（数量 / 尺寸）在写入读出后保持一致，blob 字段存在即可。
    expect(got[0].width).toBe(192);
    expect(got[0].height).toBe(208);
    expect(got[0].blob).toBeTruthy();
  });

  it('loadFrames 保证 9 态齐全（未配置为 []）', async () => {
    const meta = makeMeta('齐全宠物');
    await db.putPet(meta);
    await db.saveFrames(meta.id, 'waving', frames(4));
    const map = await db.loadFrames(meta.id);
    expect(map.size).toBe(9);
    for (const s of STATE_ORDER) expect(map.has(s)).toBe(true);
    expect(map.get('waving')!.length).toBe(4);
    expect(map.get('idle')!.length).toBe(0);
  });

  it('deletePet 级联删除其所有帧记录', async () => {
    const meta = makeMeta('级联宠物');
    await db.putPet(meta);
    await db.saveFrames(meta.id, 'idle', frames(3));
    await db.saveFrames(meta.id, 'jumping', frames(2));
    await db.deletePet(meta.id);
    const map = await db.loadFrames(meta.id);
    for (const s of STATE_ORDER) expect(map.get(s as PetState)!.length).toBe(0);
  });
});

describe('当前选中宠物（localStorage）', () => {
  it('setActivePet / getActivePet 往返', () => {
    const id = makePetId('active');
    db.setActivePet(id);
    expect(db.getActivePet()).toBe(id);
  });
});
