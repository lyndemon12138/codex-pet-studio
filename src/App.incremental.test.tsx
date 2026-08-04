/**
 * App 启动恢复 + Toast 替换 alert 集成测试（v1.3 增量）。
 *
 * 覆盖：
 *  - 预设 localStorage 布局 → 启动静默恢复渲染对应数量浮层（restoreLayout 端到端）；
 *  - 空布局 → 启动无浮层（restoreLayout no-op）；
 *  - 导入失败 → 走应用内 Toast（而非 window.alert），证明 3 处 alert 已被替换。
 *
 * 通过 mock 重引擎 / 桥接 / 精灵图合成避免真实 canvas / rAF；
 * 使用真实 usePets + 真实 IndexedDB（fake-indexeddb）驱动启动恢复。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import App from './App';
import { db } from './storage/db';
import { LAYOUT_KEY } from './utils/overlayLayout';
import type { PetMeta } from './types';

// ---- mock 重引擎 / 桥接 / 精灵图合成（与 PetOverlay 实际 import 解析为同一模块）----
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

/** 等待条件成立（轮询 DOM，兼容异步状态更新）。 */
async function waitFor(fn: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (fn()) return;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('waitFor 超时：' + fn.toString());
}

function overlayCount(): number {
  return container.querySelectorAll('.pet-overlay-root').length;
}

const SEED_ID = 'restore-pet';
const SEED_META: PetMeta = {
  id: SEED_ID,
  name: 'Restore',
  schemaVersion: '1.0',
  defaultFps: 12,
  createdAt: '2026-07-16T00:00:00Z',
  updatedAt: '2026-07-16T00:00:00Z',
};

describe('App 启动恢复 + Toast 替换 alert', () => {
  it('预设布局 → 启动恢复渲染对应数量浮层；导入失败走 Toast 而非 alert', async () => {
    // 1) 预置一只真实宠物（fake-indexeddb），使 App 启动即有 active 宠物
    await db.putPet(SEED_META);
    // 2) 预设 localStorage 布局（1 条，指向该宠物，带记忆坐标）
    localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({
        v: 1,
        items: [{ v: 1, instanceId: 'inst-restore', petId: SEED_ID, pos: { x: 123, y: 456 } }],
      }),
    );

    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

    act(() => root.render(<App />));

    // 启动静默恢复：渲染出 1 个浮层
    await waitFor(() => overlayCount() === 1);
    expect(overlayCount()).toBe(1);
    // 恢复阶段不应弹出任何 alert（已改为 Toast / 静默）
    expect(alertSpy).not.toHaveBeenCalled();

    // 3) 触发导入失败路径（非法 zip）→ 应出现 Toast，而非 alert
    const zipInput = container.querySelector(
      'input[accept=".zip,application/zip"]',
    ) as HTMLInputElement | null;
    expect(zipInput).not.toBeNull();

    const badFile = new File(['not a zip'], 'bad.zip', { type: 'application/zip' });
    Object.defineProperty(zipInput!, 'files', {
      value: [badFile],
      configurable: true,
    });

    await act(async () => {
      zipInput!.dispatchEvent(new Event('change', { bubbles: true }));
      // 等待 importPetZipDetailed 异步 reject → toast.error
      await new Promise((r) => setTimeout(r, 80));
    });

    const toast = container.querySelector('[role="status"]');
    expect(toast).not.toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();

    alertSpy.mockRestore();
  });

  it('空布局 → 启动无浮层（restoreLayout no-op）', async () => {
    await db.putPet(SEED_META);
    localStorage.clear(); // 无布局
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

    act(() => root.render(<App />));
    // 等待 active 宠物就绪（按钮出现）
    await waitFor(() =>
      Array.from(container.querySelectorAll('button')).some((b) =>
        (b.textContent ?? '').includes('▶ 全局预览'),
      ),
    );
    expect(overlayCount()).toBe(0);
    expect(alertSpy).not.toHaveBeenCalled();

    alertSpy.mockRestore();
  });
});
