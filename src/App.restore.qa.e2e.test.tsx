/**
 * QA 补充：启动恢复端到端（fresh-eyes 独立验证）。
 *
 * 复用 App.incremental 的 mock 模式（重引擎/桥接/精灵图合成），但追加两项现有测试
 * 未覆盖到「真实 App 集成层」的断言：
 *  - 预置布局含「已删 petId」条目 → 启动后仅渲染现存宠物浮层（已删被跳过、不报错）；
 *  - 记忆坐标真实落到渲染 DOM（.pet-overlay-root 的 left/top = 记忆值）；
 *  - 恢复后 localStorage 仅剩 1 条（已删未污染），证明 restoreLayout + saveLayout 闭环。
 *
 * 这是「钩子层 + 组件层」测试之外的最后一环：确认 App 真正把恢复结果渲染并落盘。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import App from './App';
import { db } from './storage/db';
import { loadLayout, LAYOUT_KEY } from './utils/overlayLayout';
import type { PetMeta } from './types';

vi.mock('./hooks/usePetEngine', () => ({
  usePetEngine: () => ({
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    engineRef: { current: null },
  }),
}));

vi.mock('./platform/bridge', () => ({
  WebBridge: class {
    attach() {}
    setAlwaysOnTop() {}
    setClickThrough() {}
    beginDrag() {}
    quit() {}
  },
}));

vi.mock('./assets/spriteComposer', () => ({
  compose: vi.fn(async () => new Blob(['x'], { type: 'image/webp' })),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function waitFor(fn: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (fn()) return;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('waitFor 超时：' + fn.toString());
}

const SEED_ID = 'qa-restore-pet';
const SEED_META: PetMeta = {
  id: SEED_ID,
  name: 'QA-Restore',
  schemaVersion: '1.0',
  defaultFps: 12,
  createdAt: '2026-07-16T00:00:00Z',
  updatedAt: '2026-07-16T00:00:00Z',
};

describe('QA 端到端：启动恢复（已删跳过 + 坐标落 DOM + 闭环落盘）', () => {
  it('预置含已删 pet 的布局 → 仅渲染现存浮层，记忆坐标落 DOM，localStorage 仅剩 1 条', async () => {
    await db.putPet(SEED_META);
    // 布局含 2 条：1 条指向现存宠物（带记忆坐标 123/456），1 条指向已删 petId
    localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({
        v: 1,
        items: [
          { v: 1, instanceId: 'keep-1', petId: SEED_ID, pos: { x: 123, y: 456 } },
          { v: 1, instanceId: 'gone-1', petId: 'deleted-pet', pos: { x: 9, y: 9 } },
        ],
      }),
    );

    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

    act(() => root.render(<App />));

    // 启动静默恢复：已删条目被跳过 → 仅 1 个浮层
    await waitFor(
      () => container.querySelectorAll('.pet-overlay-root').length === 1,
    );
    expect(container.querySelectorAll('.pet-overlay-root')).toHaveLength(1);

    // 记忆坐标真实渲染到 DOM（React 把数值 left/top 转成 px）
    const root1 = container.querySelector('.pet-overlay-root') as HTMLElement;
    expect(root1.style.left).toBe('123px');
    expect(root1.style.top).toBe('456px');

    // 恢复闭环：localStorage 仅剩 1 条（现存宠物），已删未污染
    const persisted = loadLayout().items;
    expect(persisted).toHaveLength(1);
    expect(persisted[0].petId).toBe(SEED_ID);
    expect(persisted[0].pos).toEqual({ x: 123, y: 456 });

    // 恢复阶段不应弹出任何 alert
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});
