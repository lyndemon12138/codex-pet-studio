/**
 * DesktopBridge —— 平台桥接层。
 *
 * 接口定义见 `src/types/index.ts`（DesktopBridge）。本文件提供：
 *  - WebBridge：v1 纯网页桩，用 CSS/DOM 模拟「置顶 / 点击穿透 / 拖拽 / 退出」
 *  - ElectronBridge：v2 实现，通过 preload 暴露的 window.electron 调用主进程，
 *    实现真实透明窗口行为（置顶 / 点击穿透 / 拖动整个窗口 / 隐藏）。
 *
 * PetOverlay / PetEngine 无需修改；运行时按环境自动选择实现。
 */
import type { DesktopBridge } from '../types';

/**
 * 纯网页桥接实现（v1）。
 * 所有「窗口级行为」收口于此：z-index 置顶 + 容器 pointer-events 穿透。
 */
export class WebBridge implements DesktopBridge {
  private container: HTMLElement | null = null;
  private top = false;
  private through = false;

  /** 绑定到浮层根 DOM（用于切换 pointer-events / z-index）。 */
  attach(el: HTMLElement): void {
    this.container = el;
    this.applyStyles();
  }

  private applyStyles(): void {
    if (!this.container) return;
    this.container.style.zIndex = this.top ? '999999' : '50';
    this.container.style.pointerEvents = this.through ? 'none' : 'auto';
  }

  setAlwaysOnTop(on: boolean): void {
    this.top = on;
    this.applyStyles();
  }

  setClickThrough(on: boolean): void {
    this.through = on;
    this.applyStyles();
  }

  beginDrag(_offset?: { x: number; y: number }): void {
    // Web 模式下拖拽由 PetOverlay 的 mouse 事件驱动 fixed 坐标，此处留空。
  }

  endDrag(): void {
    // Web 模式下无窗口拖动，留空。
  }

  quit(): void {
    if (this.container) this.container.style.display = 'none';
  }

  /** Web 模式下无需单独显示宠物窗。 */
  showPet(): void {
    // no-op
  }

  /** Web 模式下不跨进程，由调用方本地 appendOverlay，这里空实现。 */
  applyPetToDesktop(_petId: string): void {
    // no-op
  }

  syncOverlays(_layout: { instanceId: string; petId: string }[]): void {
    // no-op
  }

  closePetWindow(_instanceId: string): void {
    // no-op
  }

  onOverlayRemoved(_cb: (instanceId: string) => void): () => void {
    return () => {};
  }

  onOverlaysCleared(_cb: () => void): () => void {
    return () => {};
  }

  /** Web 模式下用浏览器新标签页打开外部链接。 */
  openExternal(url: string): void {
    if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
  }
}

/**
 * ElectronBridge —— v2 实现。
 * 通过 preload 暴露的 `window.electron` 调用主进程，实现真实透明窗口行为。
 * PetOverlay / PetEngine 零改动。
 */
export class ElectronBridge implements DesktopBridge {
  private electron: any =
    typeof window !== 'undefined' ? (window as any).electron : undefined;

  setAlwaysOnTop(on: boolean): void {
    this.electron?.setAlwaysOnTop(on);
  }

  setClickThrough(on: boolean): void {
    this.electron?.setClickThrough(on);
  }

  /** Electron 模式行为是窗口级的，不依赖 DOM 容器，故空实现。 */
  attach(_el?: HTMLElement): void {
    // no-op：Electron 下置顶/穿透由主进程 setIgnoreMouseEvents 实现，无需绑定 DOM
  }

  /** 拖动整个窗口：offset 为光标相对窗口左上角的偏移。 */
  beginDrag(offset?: { x: number; y: number }): void {
    this.electron?.startDrag(offset);
  }

  endDrag(): void {
    this.electron?.endDrag();
  }

  /** 隐藏宠物窗（托盘仍在）。 */
  quit(): void {
    this.electron?.quit();
  }

  /** 显示宠物窗并置顶（应用按钮触发时确保桌面可见）。 */
  showPet(): void {
    this.electron?.showPet();
  }

  /** 通过主进程把宠物转发到桌面宠物窗（可靠跨进程同步）。 */
  applyPetToDesktop(petId: string): void {
    this.electron?.applyPet(petId);
  }

  /** 面板 → 主进程同步桌宠浮层集合（每只宠物一个独立窗口）。 */
  syncOverlays(layout: { instanceId: string; petId: string }[]): void {
    this.electron?.syncOverlays(layout);
  }

  /** 关闭指定宠物窗口。 */
  closePetWindow(instanceId: string): void {
    this.electron?.closePetWindow(instanceId);
  }

  /** 监听主进程通知：某浮层被对应子窗关闭。 */
  onOverlayRemoved(cb: (instanceId: string) => void): () => void {
    return this.electron?.onOverlayRemoved(cb) ?? (() => {});
  }

  /** 监听主进程通知：浮层集合被清空。 */
  onOverlaysCleared(cb: () => void): () => void {
    return this.electron?.onOverlaysCleared(cb) ?? (() => {});
  }

  /** 在系统默认浏览器打开外部链接（宠物市场等）。 */
  openExternal(url: string): void {
    this.electron?.openExternal(url);
  }
}
