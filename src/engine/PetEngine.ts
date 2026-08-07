/**
 * PetEngine —— Canvas 动画引擎核心。
 *
 * 职责：加载 PetConfig + 精灵图，绑定可插拔状态源，按 requestAnimationFrame
 * 循环从状态源读取当前态、推进帧序号、调用 FrameRenderer 绘制。
 *
 * 约定：
 *  - 画布内部分辨率固定为 FRAME_W × FRAME_H（像素风，CSS 负责放大）
 *  - 空态（frameCount=0）自动回退到 idle 行，不报错
 *  - 状态切换时帧序号归零
 */
import { COLS, FRAME_H, FRAME_W, MAX_FRAMES_PER_STATE, STATE_ORDER } from '../constants/pet';
import type { PetState } from '../constants/pet';
import type { PetConfig, StateSource } from '../types';
import { drawFrame } from './renderer';
import { startRowOf } from '../assets/sheetLayout';

const FALLBACK_STATE: PetState = 'idle';

export class PetEngine {
  private ctx: CanvasRenderingContext2D | null;
  private config: PetConfig | null = null;
  private sheet: CanvasImageSource | null = null;
  private source: StateSource | null = null;
  private running = false;
  private rafId = 0;
  private currentState: PetState = FALLBACK_STATE;
  private frameIndex = 0;
  private lastTs = 0;
  private acc = 0;
  /** look 转头帧起始行（精灵图最后两行）；无 look 素材时为 -1。 */
  private lookBaseRow = -1;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法获取 2D 绘图上下文');
    this.ctx = ctx;
  }

  /** 加载配置与精灵图。 */
  load(config: PetConfig, sheetImage: CanvasImageSource): void {
    this.config = config;
    this.sheet = sheetImage;
    this.frameIndex = 0;
    this.lastTs = 0;
    this.acc = 0;
    this.currentState = FALLBACK_STATE;
    // look 转头帧位于精灵图最后两行（Hatch Pet v2 = 11 行时的 9/10 行）
    const rows = config?.spriteSheet?.rows ?? 0;
    this.lookBaseRow = rows >= 11 ? rows - 2 : -1;
  }

  /** 绑定状态源（可随时切换：手动 ↔ 自动演示）。 */
  setStateSource(src: StateSource): void {
    this.source = src;
  }

  /** 开始渲染循环。 */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTs = 0;
    this.rafId = requestAnimationFrame(this.loop);
  }

  /** 停止渲染循环。 */
  stop(): void {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  private loop = (ts: number): void => {
    if (!this.running) return;
    if (this.ctx && this.config && this.sheet) {
      const state = this.source ? this.source.getCurrentState() : FALLBACK_STATE;
      this.renderState(state, ts);
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  /** 某态实际可播放帧数（空态回退 idle，并限制不超过 MAX_FRAMES_PER_STATE）。 */
  private frameCountFor(state: PetState): number {
    if (!this.config) return 0;
    let count = this.config.states[state]?.frameCount ?? 0;
    if (count <= 0) {
      count = this.config.states[FALLBACK_STATE]?.frameCount ?? 0;
    }
    return Math.min(count, MAX_FRAMES_PER_STATE);
  }

  /** 某态帧率（回退到 defaultFps）。 */
  private fpsFor(state: PetState): number {
    if (!this.config) return 12;
    const fps =
      this.config.states[state]?.fps ?? this.config.defaultFps ?? 12;
    return Math.max(1, fps);
  }

  private renderState(state: PetState, ts: number): void {
    const ctx = this.ctx!;
    // 优先渲染 look 转头帧（覆盖在 idle 等基础态之上）
    const lookDir = this.source?.getLookDirection?.() ?? null;
    if (lookDir !== null && this.lookBaseRow >= 0) {
      this.drawLook(lookDir);
      return;
    }
    const fallback = this.frameCountFor(state) > 0 ? state : FALLBACK_STATE;
    if (fallback !== this.currentState) {
      this.currentState = fallback;
      this.frameIndex = 0;
      this.acc = 0;
      this.lastTs = 0;
    }
    const fps = this.fpsFor(fallback);
    const frameDur = 1000 / fps;
    if (this.lastTs === 0) {
      this.lastTs = ts;
    } else {
      const dt = ts - this.lastTs;
      this.lastTs = ts;
      this.acc += dt;
      const count = this.frameCountFor(fallback);
      if (count > 0) {
        while (this.acc >= frameDur) {
          this.acc -= frameDur;
          this.frameIndex = (this.frameIndex + 1) % count;
        }
      }
    }
    drawFrame(
      ctx,
      this.sheet!,
      fallback,
      this.frameIndex,
      startRowOf(this.config!.states[fallback], STATE_ORDER.indexOf(fallback)),
    );
  }

  /** 绘制 16 向转头帧：look 两行各 8 向（row0=0..7，row1=8..15），每向单帧。 */
  private drawLook(dir: number): void {
    const ctx = this.ctx!;
    const sheet = this.sheet;
    if (!sheet) return;
    const row = this.lookBaseRow + (dir < 8 ? 0 : 1);
    const col = ((dir % 8) + 8) % 8;
    const sx = col * FRAME_W;
    const sy = row * FRAME_H;
    ctx.clearRect(0, 0, FRAME_W, FRAME_H);
    ctx.drawImage(sheet, sx, sy, FRAME_W, FRAME_H, 0, 0, FRAME_W, FRAME_H);
  }
}
