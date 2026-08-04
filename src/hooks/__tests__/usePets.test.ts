/**
 * usePets 单测 —— 补 v1.4 验收期留下的低风险缺口：
 *  1) migrateIsPlaceholder：初始化时为存量「占位宠物」静默补标 isPlaceholder=true，且不误伤非占位宠物。
 *  2) deletePet → invalidatePet：删宠后回收该宠全部帧 object URL 缓存（按 petId 前缀失效）。
 *
 * 环境：jsdom + fake-indexeddb/auto（vitest.setup.ts 提供）。渲染 hook 用 react-dom/client + act，
 * 不依赖额外测试库。createObjectURL 由 setup mock，本文件在用例 2 用 spy 计数验证缓存回收。
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { usePets } from '../usePets';
import { db } from '../../storage/db';
import { getFrameUrl } from '../../utils/objectUrlCache';
import { STATE_ORDER, SCHEMA_VERSION, DEFAULT_FPS } from '../../constants/pet';
import type { PetMeta } from '../../types';

// 启用 act 测试环境，消除 "not configured to support act(...)" 告警。
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ANY_STATE = STATE_ORDER[0]; // 'idle'

function makePet(id: string, name: string): PetMeta {
  const ts = new Date().toISOString();
  return {
    id,
    name,
    schemaVersion: SCHEMA_VERSION,
    defaultFps: DEFAULT_FPS,
    createdAt: ts,
    updatedAt: ts,
  };
}

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(async () => {
  // 清库残留，避免跨用例串扰（frames 随 pet 删除一并清空）。
  const all = await db.listPets();
  for (const p of all) await db.deletePet(p.id);
  container = document.createElement('div');
  document.body.appendChild(container);
});

async function flushTick(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function mountUsePets(): Promise<{
  getApi: () => ReturnType<typeof usePets>;
  unmount: () => void;
}> {
  let api: ReturnType<typeof usePets> | null = null;
  const Comp = () => {
    api = usePets();
    return null;
  };
  await act(async () => {
    root = createRoot(container);
    root.render(React.createElement(Comp));
  });
  // 轮询等待初始化（async useEffect + fake-indexeddb）完成。
  for (let i = 0; i < 30; i++) {
    if (api?.ready) break;
    await flushTick();
  }
  return {
    getApi: () => api!,
    unmount: () => {
      act(() => {
        root?.unmount();
        root = null;
      });
    },
  };
}

describe('usePets 迁移与删宠回收（v1.4 缺口补测）', () => {
  it('migrateIsPlaceholder 为存量占位宠物补标 isPlaceholder=true，且不误伤非占位宠物', async () => {
    await db.putPet(makePet('ph1', '占位宠物')); // 缺 isPlaceholder
    await db.putPet(makePet('real1', '真宠物')); // 不应被补标

    const { getApi, unmount } = await mountUsePets();
    expect(getApi().ready).toBe(true);

    const ph1 = await db.getPet('ph1');
    expect(ph1?.isPlaceholder).toBe(true);

    const real1 = await db.getPet('real1');
    expect(real1?.isPlaceholder).toBeUndefined();

    unmount();
  });

  it('deletePet 删除宠物后通过 invalidatePet 回收整宠帧 object URL 缓存', async () => {
    let callCount = 0;
    const spy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => {
        callCount += 1;
        return `blob:${callCount}`;
      });

    const petId = 'pet-x';
    await db.putPet(makePet(petId, '测试宠物'));
    const { getApi, unmount } = await mountUsePets();
    expect(getApi().ready).toBe(true);

    // 注入该 pet 某态帧 URL 缓存（首次创建）。
    const blob = new Blob(['frame']);
    getFrameUrl(petId, ANY_STATE, 0, blob);
    expect(callCount).toBe(1);

    // 删除宠物：内部应调 invalidatePet 清整宠缓存。
    await act(async () => {
      await getApi().deletePet(petId);
    });

    // 再次取同键：缓存已被回收，应重新创建（callCount +1）。
    getFrameUrl(petId, ANY_STATE, 0, blob);
    expect(callCount).toBe(2);

    spy.mockRestore();
    unmount();
  });
});
