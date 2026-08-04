/**
 * OnboardingModal 单测：4 步轮播 + 关闭即标记已引导（markOnboarded 后 onClose）。
 *
 * 覆盖 v1.4「首次引导」最关键的不变量：关闭（跳过 / 开始使用）必须写入引导 key，
 * 否则 App 每次启动都会重新弹浮层（即「只弹一次」的核心机制）。
 * 零新增依赖：react-dom/client + act 渲染，globals 提供 describe/it/expect/vi。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { OnboardingModal } from '../OnboardingModal';
import * as onboarding from '../../../utils/onboarding';

// 告知 React 进入 act 测试环境，避免告警。
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

interface Mounted {
  container: HTMLDivElement;
  root: Root;
}

let current: Mounted | null = null;

function mount(el: ReactElement): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(el);
  });
  current = { container, root };
  return current;
}

function clickByText(container: HTMLDivElement, text: string): void {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').includes(text),
  );
  if (!btn) throw new Error(`未找到含「${text}」的按钮`);
  act(() => {
    btn.click();
  });
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  if (current) {
    act(() => current!.root.unmount());
    if (current.container.parentNode) {
      current.container.parentNode.removeChild(current.container);
    }
    current = null;
  }
  vi.restoreAllMocks();
});

describe('OnboardingModal', () => {
  it('渲染第 1 / 共 4 步，首步标题为「导入宠物」', () => {
    const { container } = mount(
      <OnboardingModal onClose={() => {}} />,
    );
    expect(container.textContent).toContain('第 1 步 / 共 4 步');
    expect(container.textContent).toContain('导入宠物');
    // 进度点应为 4 个
    expect(container.querySelectorAll('.rounded-full').length).toBe(4);
  });

  it('「下一步 ▶」推进到第 2 步；首步「上一步」禁用', () => {
    const { container } = mount(<OnboardingModal onClose={() => {}} />);
    const prev = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('上一步'),
    ) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    clickByText(container, '下一步');
    expect(container.textContent).toContain('第 2 步 / 共 4 步');
    expect(container.textContent).toContain('放桌宠');
  });

  it('末步显示「开始使用」而非「下一步 ▶」', () => {
    const { container } = mount(<OnboardingModal onClose={() => {}} />);
    clickByText(container, '下一步');
    clickByText(container, '下一步');
    clickByText(container, '下一步');
    expect(container.textContent).toContain('第 4 步 / 共 4 步');
    expect(container.textContent).toContain('开始使用');
    expect(container.textContent).not.toContain('下一步 ▶');
  });

  it('「跳过」→ 标记已引导(markOnboarded) 且回调 onClose（只弹一次的核心）', () => {
    const markSpy = vi.spyOn(onboarding, 'markOnboarded');
    const onClose = vi.fn();
    const { container } = mount(<OnboardingModal onClose={onClose} />);
    clickByText(container, '跳过');
    expect(markSpy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('「开始使用」(末步) → 标记已引导 且回调 onClose', () => {
    const markSpy = vi.spyOn(onboarding, 'markOnboarded');
    const onClose = vi.fn();
    const { container } = mount(<OnboardingModal onClose={onClose} />);
    clickByText(container, '下一步');
    clickByText(container, '下一步');
    clickByText(container, '下一步');
    clickByText(container, '开始使用');
    expect(markSpy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('真实集成：关闭后 hasOnboarded() 返回 true，重看入口不重复写 key 之外能防止再次自动弹', () => {
    // 关闭前未引导
    expect(onboarding.hasOnboarded()).toBe(false);
    const onClose = vi.fn();
    const { container } = mount(<OnboardingModal onClose={onClose} />);
    clickByText(container, '跳过');
    // 关闭后已写入引导 key（App 据此不再自动弹浮层）
    expect(onboarding.hasOnboarded()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
