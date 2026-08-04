/**
 * 内置手动状态源：用户/右键菜单即时切换状态。
 * 实现 StateSource 接口，通过 registerStateSource('manual', ...) 注入引擎。
 */
import type { PetState } from '../constants/pet';
import { STATE_SOURCE_MANUAL } from '../constants/pet';
import type { StateSource } from '../types';

export class ManualStateSource implements StateSource {
  readonly type = STATE_SOURCE_MANUAL;
  private state: PetState = 'idle';
  private cbs: Array<(s: PetState) => void> = [];

  start(): void {
    // 手动源无需定时任务
  }

  stop(): void {
    // 无操作
  }

  getCurrentState(): PetState {
    return this.state;
  }

  /** 即时切换状态（手动源专有方法）。 */
  set(state: PetState): void {
    if (state === this.state) return;
    this.state = state;
    this.cbs.forEach((cb) => cb(state));
  }

  onChange(cb: (s: PetState) => void): void {
    this.cbs.push(cb);
  }
}
