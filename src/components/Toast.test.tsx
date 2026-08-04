/**
 * Toast 自研组件测试（v1.3 增量：替换 3 处 window.alert）。
 *
 * 覆盖：
 *  - `success` → 绿底（bg-green-600）卡片 + 消息；
 *  - `error` → 红底（bg-red-600）卡片 + 消息；
 *  - 手动关闭按钮（aria-label="关闭"）移除 toast；
 *  - 3s（TOAST_DURATION_MS）后自动消失；
 *  - `useToast` 在 `ToastProvider` 外调用抛错。
 *
 * 零依赖、纯 React Context，jsdom 下直接渲染断言。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ToastProvider, useToast, TOAST_DURATION_MS, type ToastApi } from './Toast';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  // 防止个别用例的 fake timers 泄漏到其它用例的 waitFor（依赖真实 setTimeout）
  vi.useRealTimers();
});

/** 捕获 Toast API 的探针组件（与现有 Harness 同构：render 期写入 ref）。 */
function Capture({ onApi }: { onApi: (t: ToastApi) => void }) {
  const t = useToast();
  onApi(t);
  return null;
}

describe('Toast', () => {
  it('success → 右上角绿底卡片并显示消息', () => {
    const ref: { current: ToastApi | null } = { current: null };
    act(() =>
      root.render(
        <ToastProvider>
          <Capture onApi={(t) => (ref.current = t)} />
        </ToastProvider>,
      ),
    );

    act(() => ref.current!.success('保存成功'));

    const card = container.querySelector('[role="status"]') as HTMLElement | null;
    expect(card).not.toBeNull();
    expect(card!.className).toContain('bg-green-600');
    expect(card!.textContent).toContain('保存成功');
  });

  it('error → 红底卡片并显示消息', () => {
    const ref: { current: ToastApi | null } = { current: null };
    act(() =>
      root.render(
        <ToastProvider>
          <Capture onApi={(t) => (ref.current = t)} />
        </ToastProvider>,
      ),
    );

    act(() => ref.current!.error('导入失败'));

    const card = container.querySelector('[role="status"]') as HTMLElement | null;
    expect(card).not.toBeNull();
    expect(card!.className).toContain('bg-red-600');
    expect(card!.textContent).toContain('导入失败');
  });

  it('手动关闭按钮（aria-label="关闭"）移除 toast', () => {
    const ref: { current: ToastApi | null } = { current: null };
    act(() =>
      root.render(
        <ToastProvider>
          <Capture onApi={(t) => (ref.current = t)} />
        </ToastProvider>,
      ),
    );

    act(() => ref.current!.success('可关闭提示'));
    const closeBtn = container.querySelector(
      'button[aria-label="关闭"]',
    ) as HTMLButtonElement | null;
    expect(closeBtn).not.toBeNull();

    act(() => closeBtn!.click());
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('TOAST_DURATION_MS(3s) 后自动消失', () => {
    vi.useFakeTimers();
    const ref: { current: ToastApi | null } = { current: null };
    act(() =>
      root.render(
        <ToastProvider>
          <Capture onApi={(t) => (ref.current = t)} />
        </ToastProvider>,
      ),
    );

    act(() => ref.current!.success('自动消失'));
    expect(container.querySelector('[role="status"]')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS);
    });
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('多条 toast 可同时堆叠（各自独立关闭）', () => {
    const ref: { current: ToastApi | null } = { current: null };
    act(() =>
      root.render(
        <ToastProvider>
          <Capture onApi={(t) => (ref.current = t)} />
        </ToastProvider>,
      ),
    );

    act(() => {
      ref.current!.success('第一条');
      ref.current!.error('第二条');
    });
    const cards = container.querySelectorAll('[role="status"]');
    expect(cards.length).toBe(2);

    // 关闭第一条（绿）后，仍剩一条（红）
    const firstClose = cards[0].querySelector(
      'button[aria-label="关闭"]',
    ) as HTMLButtonElement;
    act(() => firstClose.click());
    expect(container.querySelectorAll('[role="status"]').length).toBe(1);
  });

  it('useToast 在 ToastProvider 外调用抛错', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      act(() => root.render(<Capture onApi={() => {}} />)),
    ).toThrow(/ToastProvider/);
    consoleSpy.mockRestore();
  });
});
