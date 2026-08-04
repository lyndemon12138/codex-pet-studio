/**
 * PetPicker 测试（v1.3 宠物选择器）。
 * 纯展示组件，验证「排除已上屏」「点选追加」「取消/遮罩关闭」契约。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { PetPicker } from './PetPicker';
import type { PetMeta } from '../../types';

function makePet(id: string, name: string): PetMeta {
  return {
    id,
    name,
    schemaVersion: '1.0',
    defaultFps: 12,
    createdAt: '2026-07-16T00:00:00Z',
    updatedAt: '2026-07-16T00:00:00Z',
  };
}

const pets: PetMeta[] = [makePet('a', 'AAA'), makePet('b', 'BBB'), makePet('c', 'CCC')];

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
  vi.clearAllMocks();
});

function render(props: {
  pets?: PetMeta[];
  excludePetIds?: string[];
  onPick?: (id: string) => void;
  onClose?: () => void;
}) {
  const onPick = props.onPick ?? vi.fn();
  const onClose = props.onClose ?? vi.fn();
  act(() =>
    root.render(
      <PetPicker
        pets={props.pets ?? pets}
        excludePetIds={props.excludePetIds ?? []}
        onPick={onPick}
        onClose={onClose}
      />,
    ),
  );
  return { onPick, onClose };
}

describe('PetPicker', () => {
  it('列出全部宠物（无排除时）', () => {
    render({});
    const text = container.textContent ?? '';
    expect(text).toContain('AAA');
    expect(text).toContain('BBB');
    expect(text).toContain('CCC');
  });

  it('排除 excludePetIds 中的已上屏宠物', () => {
    render({ excludePetIds: ['a'] });
    const text = container.textContent ?? '';
    expect(text).not.toContain('AAA');
    expect(text).toContain('BBB');
    expect(text).toContain('CCC');
  });

  it('点选宠物回调 onPick(petId)', () => {
    const { onPick } = render({});
    const first = container.querySelector('button');
    act(() => first!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(onPick).toHaveBeenCalledWith('a');
  });

  it('取消按钮回调 onClose（且不触发 onPick）', () => {
    const { onPick, onClose } = render({});
    const buttons = Array.from(container.querySelectorAll('button'));
    const cancel = buttons[buttons.length - 1];
    act(() => cancel.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('点击遮罩层回调 onClose', () => {
    const { onClose } = render({});
    const overlay = container.querySelector('.fixed.inset-0') as HTMLElement;
    act(() => overlay.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('全部已上屏时显示空态提示', () => {
    render({ excludePetIds: ['a', 'b', 'c'] });
    const text = container.textContent ?? '';
    expect(text).toContain('没有可添加的宠物');
  });
});
