/**
 * 全局常量 —— 跨文件共享知识的唯一真相源。
 * 所有合成 / 裁剪 / 坐标计算都必须引用这里的常量，禁止在业务代码里硬编码数字。
 */

// pet.json schema 版本
export const SCHEMA_VERSION = '1.0';

// 单帧尺寸（像素）
export const FRAME_W = 192;
export const FRAME_H = 208;

// 精灵图网格列数（列宽唯一真相源，v1.2 不变）。
// 注意：列数恒为 8，单状态帧数上限的上调只影响「行数」，不影响列数。
export const COLS = 8;

// 精灵图「默认 / 基线」行数（v1.1 为固定 9 行）。
// v1.2 起总行数变为动态（各状态 ceil(帧数/8) 之和），此常量仅作占位 / 回归基线，
// 真实总行数由 sheetLayout.computeStateLayout 计算。
export const ROWS = 9;

// 精灵图总尺寸（宽恒定）。height 在 v1.2 变为动态（= 真实总行数 * FRAME_H），
// 此 SHEET_H 作为占位 / 默认基线高度（9 行 = 1872），仅用于回归与占位宠物。
export const SHEET_W = COLS * FRAME_W; // 1536
export const SHEET_H = ROWS * FRAME_H; // 1872

// v1.2 新增：单状态帧数硬上限（动态行跨度）。渲染 / 编辑 / 合成链路均以之为上限。
export const MAX_FRAMES_PER_STATE = 64;

// 横向动画条默认帧数
export const DEFAULT_STRIP_FRAMES = 8;

// 默认播放帧率
export const DEFAULT_FPS = 12;

// ---- MP4 抽帧相关常量（增量 v1.1）----
/** MP4 抽帧方式。 */
export type Mp4ExtractMode = 'uniform' | 'fps';

/** 文件选择器 accept：默认仅 mp4，P1 放宽 webm。 */
export const MP4_ACCEPT = 'video/mp4,video/webm';

/** 默认抽帧数，对齐 DEFAULT_STRIP_FRAMES=8（UI 默认值不变）。 */
export const MP4_DEFAULT_FRAMES = DEFAULT_STRIP_FRAMES; // 8

/** 抽帧数硬上限。v1.2 起复用 MAX_FRAMES_PER_STATE，使全局上限一致（64）。 */
export const MP4_MAX_FRAMES = MAX_FRAMES_PER_STATE; // 64

/** 默认抽帧方式。 */
export const MP4_DEFAULT_MODE: Mp4ExtractMode = 'uniform';

/** P1：视频时长超过该秒数则提示"可能较慢/建议裁剪"。 */
export const MP4_LARGE_VIDEO_SEC = 30;

/** P1：是否放开 webm（Chromium 支持好；Safari/Firefox 参差，失败走兜底）。 */
export const MP4_WEBM_ALLOWED = true;

/** 明确不支持的 MIME（命中给友好提示，不静默失败）。 */
export const MP4_UNSUPPORTED_TYPES: string[] = ['video/quicktime']; // .mov

/**
 * 固定 9 态顺序 = 精灵图行号(row)。
 * 这是状态集的唯一真相源，不可增删、不可改变顺序。
 */
export const STATE_ORDER = [
  'idle',
  'running-right',
  'running-left',
  'waving',
  'jumping',
  'failed',
  'waiting',
  'running',
  'review',
] as const;

export type PetState = (typeof STATE_ORDER)[number];

// 状态源类型常量
export const STATE_SOURCE_MANUAL = 'manual';
export const STATE_SOURCE_AUTODEMO = 'autodemo';

// 自动演示状态池
export const AUTODEMO_POOL: readonly PetState[] = ['idle', 'waving', 'jumping'];

// zip 内部路径前缀
export const ZIP_ROOT = 'pets';

/**
 * 生成 pet-id：slug + '-' + 时间戳(base36)，保证唯一。
 * @param name 宠物名称（用于生成 slug）
 */
export function makePetId(name: string): string {
  const slug =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'pet';
  return `${slug}-${Date.now().toString(36)}`;
}

/** 状态中文名映射（UI 展示用）。 */
export const STATE_LABELS: Record<PetState, string> = {
  idle: '待机',
  'running-right': '向右跑',
  'running-left': '向左跑',
  waving: '挥手',
  jumping: '跳跃',
  failed: '失败',
  waiting: '等待',
  running: '奔跑',
  review: '审阅',
};
