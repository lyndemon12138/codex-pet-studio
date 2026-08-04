/**
 * vitest 全局 setup —— 为 DOM/Canvas/IndexedDB 依赖提供轻量 mock。
 *
 * 设计目标（与任务一致：优先纯逻辑/不变量，避免过度依赖真实 canvas/DOM）：
 *  - 不引入原生 `canvas` 包，纯 JS mock 即可在 jsdom 下跑通被测模块。
 *  - 记录所有 `ctx.drawImage` 调用（含 9 参/5 参两种签名），供测试断言坐标与不变量。
 *  - 记录所有创建的 `<canvas>` 元素，供测试断言精灵图尺寸。
 *  - 用 fake-indexeddb 提供全局 indexedDB（供 db 测试）。
 *
 * 这些 mock 只验证"逻辑不变量"（坐标、顺序、结构、兜底），不验证像素内容。
 */
import 'fake-indexeddb/auto';
import { beforeEach } from 'vitest';

// 全局清理 localStorage，避免用例间持久化数据串扰（增量「浮层位置记忆」在 mount 时恢复，
// 若不清空，前一次用例写入的布局会污染后续用例的启动恢复结果）。
beforeEach(() => {
  try {
    localStorage.clear();
  } catch {
    // 极少数环境无 localStorage，忽略
  }
});

// ---- 全局测试登记簿（测试文件通过 globalThis 访问并清理）----
const drawLog: any[] = [];
const canvases: any[] = [];
(globalThis as any).__drawLog = drawLog;
(globalThis as any).__canvases = canvases;
(globalThis as any).__blobCounter = 0;

/** 将一次 drawImage 调用统一记录为结构化对象（兼容 9 参 / 5 参 / 3 参签名）。 */
function recordDraw(args: any[]): void {
  if (args.length >= 9) {
    drawLog.push({
      kind: '9',
      source: args[0],
      sx: args[1],
      sy: args[2],
      sw: args[3],
      sh: args[4],
      dx: args[5],
      dy: args[6],
      dw: args[7],
      dh: args[8],
    });
  } else if (args.length === 5) {
    drawLog.push({ kind: '5', source: args[0], dx: args[1], dy: args[2], dw: args[3], dh: args[4] });
  } else {
    drawLog.push({ kind: '3', source: args[0], dx: args[1], dy: args[2] });
  }
}

/** 创建一个 2D 上下文 mock（所有绘制方法为 no-op，仅 drawImage 被记录）。 */
function createMockContext(canvas: any): any {
  return {
    canvas,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    arc() {},
    closePath() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    fillRect() {},
    drawImage(...a: any[]) {
      recordDraw(a);
    },
  };
}

// ---- 覆盖 HTMLCanvasElement 的 getContext / toBlob ----
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = function (this: any) {
    return createMockContext(this);
  } as any;
  HTMLCanvasElement.prototype.toBlob = function (cb: any, type?: string) {
    const b = new Blob(['mock-canvas'], { type: type || 'image/webp' });
    (globalThis as any).__blobCounter = ((globalThis as any).__blobCounter || 0) + 1;
    (b as any).__id = (globalThis as any).__blobCounter;
    cb(b);
  } as any;
}

// ---- 覆盖 document.createElement 以登记 canvas 元素 ----
if (typeof document !== 'undefined') {
  const orig = document.createElement.bind(document);
  document.createElement = ((tag: string) => {
    const el = orig(tag);
    if (tag === 'canvas') canvases.push(el);
    return el;
  }) as any;
}

// ---- MockImage：设置 src 后在 microtask 触发 onload；可被 sourceSize 识别 ----
if (typeof Image !== 'undefined') {
  class MockImage {
    onload: (() => void) | null = null;
    onerror: ((e: any) => void) | null = null;
    naturalWidth = 1;
    naturalHeight = 1;
    __id: any = undefined;
    private _src = '';
    set src(v: string) {
      this._src = v;
      queueMicrotask(() => this.onload && this.onload());
    }
    get src() {
      return this._src;
    }
  }
  Object.setPrototypeOf(MockImage.prototype, HTMLImageElement.prototype);
  (globalThis as any).Image = MockImage;
}

// ---- URL.createObjectURL / revokeObjectURL（jsdom 默认未实现）----
if (typeof URL !== 'undefined' && !(URL as any).createObjectURL) {
  (URL as any).createObjectURL = (() => 'blob:mock') as any;
  (URL as any).revokeObjectURL = (() => {}) as any;
}
