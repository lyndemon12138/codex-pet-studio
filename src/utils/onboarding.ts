/**
 * onboarding —— 首次引导 key 判定 / 写入工具。
 *
 * 独立 key `codex_pet_onboarded_v1`，不参与宠物数据；版本化可演进
 * （v2 引导变更使用 `codex_pet_onboarded_v2`，与 v1 互不影响）。
 * 所有读写包 try/catch：无 localStorage 环境（隐私模式）下视为「已引导」，不弹浮层。
 */
export const ONBOARD_KEY = 'codex_pet_onboarded_v1';

/**
 * 是否已引导过（key 存在即视为已引导）。
 * 无 localStorage 环境（隐私模式）下视为已引导，不弹浮层。
 * @returns 已引导返回 true，否则 false。
 */
export function hasOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARD_KEY) !== null;
  } catch {
    // 隐私模式等无 localStorage 环境：视为已引导，不弹
    return true;
  }
}

/**
 * 标记已引导（写入 key）。幂等：重复调用无害。
 * 无 localStorage 环境（隐私模式）下静默忽略。
 */
export function markOnboarded(): void {
  try {
    localStorage.setItem(ONBOARD_KEY, '1');
  } catch {
    // 隐私模式等无 localStorage 环境：静默忽略
  }
}
