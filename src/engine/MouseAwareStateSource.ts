/**
 * MouseAwareStateSource —— 看鼠标的"大脑"（Codex 交互触发模型落地）。
 *
 * 交互模型落地版：look 全屏转头（16 向平滑滞回）+ 拖拽 / 点击跳跃 / 挥手 /
 * 待机 + failed（出错受惊）。
 *
 * failed 触发：
 *   - 双击本体（主进程 pet-dblclick）
 *   - 随机小抽风（极低概率定时器）
 *   - 红 × 退出时先播一次挣扎再销毁（PetOverlay 调用 triggerFailed）
 *
 * 裁决优先级：
 *   drag(用户主动拖拽) > [mouseEnabled=false 时直接 idle] >
 *   click(跳跃) > wave(招呼) > failed(出错) > running(打字陪伴, 受 runningEnabled 子开关门控)
 *     > review(三连点审阅) > waiting(审阅后粘性等待) > look(转头) > idle
 * （review/waiting 置于 look 之上：光标几乎总在宠物中心 24px 外，若 look 在上会立刻压制
 *   review/waiting 使其不可见；这样三连点后宠物稳定播审阅→等待，直到被主动互动打断。）
 * - mouseEnabled=false（全局「停止鼠标互动」）：除用户主动拖拽外，其余自动反应全停，回 idle。
 * - runningEnabled=false（打字陪伴子开关）：打字不再触发奔跑，但转头/点击/拖拽照常。
 * - 拖拽中：running-left / running-right（按拖动方向）
 * - 最近被点一下：jumping 积极反馈（短促）
 * - 刚出现：waving 打招呼（一次性）
 * - failed 活跃期：出错/受惊动画（由 triggerFailed 设定时长）
 * - 正在打字：running（主进程把窗口挪到前台窗口旁，途中播奔跑；到位后陪伴待机）
 * - 光标在屏幕内（距中心 > 死区）：look 16 向转头（朝光标，全屏覆盖）
 * - 其它：idle 呼吸待机
 *
 * 转头方向通过 getLookDirection() 暴露给引擎（引擎单独渲染 look 帧，
 * 不占用 9 态 STATE_ORDER），无 look 帧素材时优雅降级为 running-left/right。
 */
import type { PetState } from '../constants/pet';
import type { StateSource } from '../types';

/** 光标相对宠物中心的信息（由主进程算好后下发，屏幕坐标 y 向下为正）。 */
export interface CursorInfo {
  /** 光标相对宠物中心水平偏移（右为正）。 */
  dx: number;
  /** 光标相对宠物中心垂直偏移（下为正）。 */
  dy: number;
  /** 距宠物中心距离（像素）。 */
  dist: number;
  /** 光标本帧是否移动（用于判定 look 触发）。 */
  moving: boolean;
  /** 光标本 80ms 采样窗口内的移动速度（像素），保留字段（当前未用于自动触发）。 */
  speed: number;
}

// ---- 阈值（大白话：都是手感参数，随便调）----
/** 中心死区：光标离宠物正中心太近（<此值）方向无意义，不转头。仅防中心抖动。 */
const DEAD_ZONE = 24;
/** 转头平滑步进间隔（毫秒）：每档转 22.5° 耗时，越大转向越慢越顺。 */
const DIR_STEP_MS = 40;
/** 转头方向滞回角度（度）：光标需越过朝向边界至少此值才切换方向。
 *  作用：消除 16 向量化在边界处的抽搐，让每个朝向（含 8 个偏轴朝向）都能稳稳停住、边界清晰。 */
const HYST_DEG = 7;
/** 点一下后跳跃反馈持续时间（毫秒）。 */
const CLICK_MS = 650;
/** 首次出现招呼挥手持续时间（毫秒）。 */
const WAVE_MS = 2400;
/** failed（出错/受惊）动画持续时间（毫秒）。导出供 PetOverlay 红×退出时对齐。 */
export const FAILED_MS = 2000;
/** review（审阅）动画持续时间（毫秒）：三连点触发，播完自动进入 waiting。 */
const REVIEW_MS = 2500;

/** 量化 16 向：0°=上，每档 22.5°，顺时针。返回 0..15。 */
function quantizeDir(dx: number, dy: number): number {
  // 屏幕坐标 y 向下；"上"对应 dy 为负。用 atan2(dx, -dy)：上=0，右=90，下=180，左=270。
  let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  const dir = Math.round(deg / 22.5) % 16;
  return dir;
}

export class MouseAwareStateSource implements StateSource {
  readonly type = 'mouse';
  private cbs: Array<(s: PetState) => void> = [];

  private cursor: CursorInfo | null = null;
  private lastClickAt = 0;
  private lastWaveAt = 0;
  private dragging = false;
  private dragDir: 'left' | 'right' = 'right';
  /** 当前渲染的转头方向（已平滑）；朝目标方向逐档步进，实现"转头"动画。 */
  private displayDir = 0;
  /** 当前"锁定"的转头方向（带角度滞回）；光标未明显越界前维持不变，避免边界抽搐。 */
  private committedDir = 0;
  /** 上次步进时间（控制转向速度）。 */
  private lastDirStep = 0;
  /** failed 动画结束时间戳（ms）；now < failedUntil 期间返回 'failed'。 */
  private failedUntil = 0;
  /** 随机小抽风定时器（仅 mouse 模式运行），null=未启动。 */
  private glitchTimer: ReturnType<typeof setInterval> | null = null;

  /** 当前裁决出的 16 向转头方向（null=不转头）；供引擎读取渲染 look 帧。 */
  private lookDir: number | null = null;
  /** 是否具备 look 素材（精灵图行数 >= 11 才有第 9/10 行的转头帧）。 */
  private lookAvailable = false;
  /** 是否正在打字（主进程键盘监听下发）。打字时宠物跑去看你正在用的窗口。 */
  private typing = false;
  /** 是否正在前往目标窗口途中（主进程移动动画下发）。移动中播 running 奔跑动画。 */
  private moving = false;
  /** review（审阅）结束时间戳（ms）；now < reviewUntil 期间返回 'review'。播完自动进入 waiting。 */
  private reviewUntil = 0;
  /** waiting（等待）粘性态：review 播完进入，直到被点击/挥手/拖拽/打字等主动触发打断。 */
  private waitingActive = false;
  /** 全局「鼠标互动」总开关（默认开）。false 时整体静默（仅保留用户主动拖拽），宠物回待机。 */
  private mouseEnabled = true;
  /** 打字陪伴子开关（默认开）。需 mouseEnabled=true 才生效；false 时打字不触发奔跑。 */
  private runningEnabled = true;

  /** 引擎每帧调用：返回当前主状态，并顺带更新 lookDir。 */
  getCurrentState(): PetState {
    const now = Date.now();

    // 1) 拖拽中：最高优先级，按方向播奔跑
    if (this.dragging) {
      this.lookDir = null;
      return this.dragDir === 'left' ? 'running-left' : 'running-right';
    }

    // 1.5) 全局「鼠标互动」总开关关闭：跳过所有自动反应，宠物回到待机。
    //      （drag 分支已在其上处理：用户主动拖拽移动宠物不受此影响。）
    if (!this.mouseEnabled) {
      this.lookDir = null;
      return 'idle';
    }

    // 2) 刚被点一下：跳跃积极反馈
    if (now - this.lastClickAt < CLICK_MS) {
      this.lookDir = null;
      return 'jumping';
    }

    // 3) 刚出现：挥手招呼
    if (now - this.lastWaveAt < WAVE_MS) {
      this.lookDir = null;
      return 'waving';
    }

    // 4) failed（出错/受惊）：优先级高于 look，低于跳跃/挥手/拖拽
    if (now < this.failedUntil) {
      this.lookDir = null;
      return 'failed';
    }

    // 4.5) running（打字陪伴）：高于 look，受 runningEnabled 子开关门控。移动途中播奔跑；
    //      到位后陪伴待机（面朝前方不转头）。由主进程键盘监听判定"正在打字"并负责把窗口
    //      挪到前台窗口旁，这里只选状态。
    if (this.typing && this.runningEnabled) {
      this.lookDir = null;
      if (this.moving) return 'running';
      return 'idle'; // 已到达：安静陪你打字
    }

    // 5.5) review（审阅）> waiting（等待）：高于 look，低于所有主动互动触发
    //      （drag/click/wave/failed/typing）。review 由三连点触发（triggerReview），
    //      持续 REVIEW_MS 后自动进入 waiting（链）；waiting 为"粘性"等待态，
    //      直到被点击/挥手/拖拽/打字等主动触发打断才回到 look/idle。
    //      （置于 look 之上：光标几乎总在宠物中心 24px 外，若 look 在上会立刻压制
    //       review/waiting 使其不可见。）
    if (this.reviewUntil > 0 && now >= this.reviewUntil) {
      // review 播完 → 自动进入 waiting（链）
      this.waitingActive = true;
      this.reviewUntil = 0;
    }
    if (this.reviewUntil > now) {
      this.lookDir = null;
      return 'review';
    }
    if (this.waitingActive) {
      this.lookDir = null;
      return 'waiting';
    }

    // 6) 全屏转头：光标在屏幕内（距中心 > 死区）即朝光标方向转头看（look）。
    //    移动或静止都转头；displayDir 平滑步进，转头呈"转动"动画而非瞬移。
    //    不受距离上限限制，覆盖整块屏幕（含副屏）。
    if (this.cursor && this.cursor.dist > DEAD_ZONE) {
      if (this.lookAvailable) {
        this.committedDir = this.resolveDir(this.cursor.dx, this.cursor.dy);
        this.advanceDir(this.committedDir);
        this.lookDir = this.displayDir;
        return 'idle'; // 引擎单独渲染 look 转头帧
      }
      // 无 look 帧素材：优雅降级为左右轻跑（朝光标水平方向）
      this.lookDir = null;
      return this.cursor.dx < 0 ? 'running-left' : 'running-right';
    }

    // 6) 其它：待机
    this.lookDir = null;
    return 'idle';
  }

  /** 平滑转向：displayDir 沿最短弧每 DIR_STEP_MS 步进一档朝 target，
   *  使转头呈"转动"动画而非瞬移；鼠标小幅抖动因步进缓慢被自然吸收。 */
  private advanceDir(target: number): void {
    const now = Date.now();
    if (now - this.lastDirStep < DIR_STEP_MS) return;
    this.lastDirStep = now;
    if (this.displayDir === target) return;
    // 最短弧：diff 落在 [-8,8)，正=顺时针步进，负=逆时针
    const diff = ((target - this.displayDir + 24) % 16) - 8;
    const step = diff > 0 ? 1 : -1;
    this.displayDir = (this.displayDir + step + 16) % 16;
  }

  /** 带角度滞回的朝向裁决：相对"当前锁定方向"的角度差若 <= HYST_DEG 则维持不变，
   *  只有光标明显越过边界（>HYST_DEG）才切换到 16 向量化结果。
   *  这样每个朝向（含 8 个偏轴朝向）都能稳稳停住，边界干脆不抽搐。 */
  private resolveDir(dx: number, dy: number): number {
    const rawDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    let deg = rawDeg;
    while (deg < 0) deg += 360;
    while (deg >= 360) deg -= 360;
    // 相对当前锁定方向的角度差（归一到 [-180,180]）
    let off = deg - this.committedDir * 22.5;
    while (off > 180) off -= 360;
    while (off < -180) off += 360;
    if (Math.abs(off) <= HYST_DEG) {
      return this.committedDir; // 仍在当前方向滞回带内，维持
    }
    // 越过滞回带，采用 16 向量化结果
    return quantizeDir(dx, dy);
  }

  /** 引擎读取转头方向（可选方法，引擎用 ?. 调用）。 */
  getLookDirection(): number | null {
    return this.lookDir;
  }

  // ---- 外部输入 ----

  /** 主进程下发的光标相对信息。 */
  setCursor(info: CursorInfo): void {
    this.cursor = info;
  }

  /** 触发一次"被点击"反馈（跳跃）。 */
  triggerClick(): void {
    this.lastClickAt = Date.now();
    this.waitingActive = false;
    this.reviewUntil = 0;
  }

  /** 触发一次"出错/受惊"反馈（failed），持续 FAILED_MS。双击本体/红×退出/随机抽风均调用。 */
  triggerFailed(): void {
    this.failedUntil = Date.now() + FAILED_MS;
    this.waitingActive = false;
  }

  /** 触发一次"首次出现"招呼（挥手）。 */
  triggerWave(): void {
    this.lastWaveAt = Date.now();
    this.waitingActive = false;
  }

  /** 触发一次"审阅"反馈（review），持续 REVIEW_MS 后自动进入 waiting。三连点（主进程 pet-review）调用。 */
  triggerReview(): void {
    this.reviewUntil = Date.now() + REVIEW_MS;
    this.waitingActive = false; // 重新进入审阅，清掉旧 waiting
  }

  /** 设置是否正在拖拽及拖动方向。 */
  setDragging(on: boolean, dir: 'left' | 'right' = 'right'): void {
    this.dragging = on;
    if (dir) this.dragDir = dir;
    if (on) {
      this.waitingActive = false;
      this.reviewUntil = 0;
    }
  }

  /** 告知精灵图行数，用于判定是否有 look 转头帧。 */
  setSheetRows(rows: number): void {
    this.lookAvailable = rows >= 11;
  }

  /** 设置是否正在打字（主进程键盘监听下发）：触发 running 态让宠物跑去看你正在用的窗口。 */
  setTyping(on: boolean): void {
    this.typing = on;
    if (on) this.waitingActive = false;
  }

  /** 设置是否正在移动途中（主进程移动动画下发）：移动中播 running 奔跑动画。 */
  setMoving(on: boolean): void {
    this.moving = on;
  }

  /** 设置全局「鼠标互动」总开关。关闭时清掉所有进行中的自动反应态（保留用户主动拖拽能力）。 */
  setMouseEnabled(on: boolean): void {
    this.mouseEnabled = on;
    if (!on) {
      this.typing = false;
      this.moving = false;
      this.waitingActive = false;
      this.reviewUntil = 0;
      this.lastClickAt = 0;
      this.lastWaveAt = 0;
      this.failedUntil = 0;
    }
  }

  /** 设置打字陪伴子开关（需 mouseEnabled=true 才生效）。关闭时清掉打字态。 */
  setRunningEnabled(on: boolean): void {
    this.runningEnabled = on;
    if (!on) {
      this.typing = false;
      this.moving = false;
    }
  }

  start(): void {
    // 进入鼠标互动模式即播一次招呼
    this.triggerWave();
    // 启动随机小抽风：每秒约 0.5% 概率触发 failed，增加生动感（约几分钟一次）
    if (this.glitchTimer === null) {
      this.glitchTimer = setInterval(() => {
        if (Math.random() < 0.005) this.triggerFailed();
      }, 1000);
    }
  }

  stop(): void {
    this.cursor = null;
    this.dragging = false;
    this.lookDir = null;
    this.displayDir = 0;
    this.committedDir = 0;
    this.lastDirStep = 0;
    this.failedUntil = 0;
    this.typing = false;
    this.moving = false;
    this.reviewUntil = 0;
    this.waitingActive = false;
    this.mouseEnabled = true;
    this.runningEnabled = true;
    if (this.glitchTimer !== null) {
      clearInterval(this.glitchTimer);
      this.glitchTimer = null;
    }
  }

  onChange(cb: (s: PetState) => void): void {
    this.cbs.push(cb);
  }
}
