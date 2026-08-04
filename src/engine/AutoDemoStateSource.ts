/**
 * 内置自动演示状态源：在 idle / waving / jumping 之间随机切换并平滑循环。
 * 实现 StateSource 接口，通过 registerStateSource('autodemo', ...) 注入引擎。
 */
import type { PetState } from '../constants/pet';
import { AUTODEMO_POOL, STATE_SOURCE_AUTODEMO } from '../constants/pet';
import type { StateSource } from '../types';

export class AutoDemoStateSource implements StateSource {
  readonly type = STATE_SOURCE_AUTODEMO;
  private state: PetState = 'idle';
  private timer: number | null = null;
  private cbs: Array<(s: PetState) => void> = [];
  /** 每次切换间隔（毫秒）。 */
  private intervalMs = 1600;

  start(): void {
    if (this.timer !== null) return;
    this.tick();
  }

  stop(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  getCurrentState(): PetState {
    return this.state;
  }

  /** 随机挑选下一个状态（尽量与当前不同），模拟 idle↔waving↔jumping 循环。 */
  private tick(): void {
    const candidates = AUTODEMO_POOL.filter((s) => s !== this.state);
    const next =
      candidates[Math.floor(Math.random() * candidates.length)] ?? this.state;
    if (next !== this.state) {
      this.state = next;
      this.cbs.forEach((cb) => cb(next));
    }
    this.timer = window.setTimeout(() => this.tick(), this.intervalMs);
  }

  onChange(cb: (s: PetState) => void): void {
    this.cbs.push(cb);
  }
}
