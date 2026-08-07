/**
 * 全栈共享 TS 类型定义。
 * 引擎层、资产层、存储层、表现层均依赖本文件中的接口。
 */
import type { PetState, Mp4ExtractMode } from '../constants/pet';
import type { VideoFrameProvider } from '../assets/videoExtractor';

/** 重新导出 PetState，方便各模块从 types 统一引用。 */
export type { PetState };

/** 二维坐标（浮层定位用，单位：视口像素）。 */
export interface Pos {
  /** 水平坐标（相对视口左缘）。 */
  x: number;
  /** 垂直坐标（相对视口上缘）。 */
  y: number;
}

/**
 * 浮层实例（v1.3「桌面多宠物同屏」核心契约）。
 *
 * 是旧 `OverlayAsset(meta + frames)` 的**超集**：
 *  - `instanceId`：运行时唯一标识，用作 React `key` 与独立移除依据；
 *  - `petId`：宠物 id，供「已上屏去重」与选择器排除推导；
 *  - `initialPos`：创建实例时一次性计算的错开摆放坐标（后续拖拽仅存于本地）。
 *
 * 旧单例 `OverlayAsset` 已被本接口取代（见 `src/App.tsx` 移除旧类型）。
 */
export interface OverlayInstance {
  /** 浮层实例唯一 ID（由 `genInstanceId()` 生成）。 */
  instanceId: string;
  /** 所属宠物 id（用于去重与选择器排除）。 */
  petId: string;
  /** 宠物元数据（名称 / 帧率等）。 */
  meta: PetMeta;
  /** 该宠物全部 9 态帧（`PetState -> Frame[]`）。 */
  frames: Map<PetState, Frame[]>;
  /** 创建时一次性计算的首屏坐标。 */
  initialPos: Pos;
}

/**
 * 浮层布局持久化条目（v1.3 增量：仅存轻量位置元数据，不存帧 blob）。
 * 恢复时按 `petId` 从 IndexedDB 重载 meta / frames。
 */
export interface OverlayLayoutItem {
  /** schema 版本号（当前 = 1）。 */
  v: number;
  /** 浮层实例 ID（同 pet 多实例因 instanceId 不同而各自记忆）。 */
  instanceId: string;
  /** 所属宠物 id（恢复时用于校验是否仍存在）。 */
  petId: string;
  /** 记忆的实际坐标（拖拽结束后的落盘坐标）。 */
  pos: Pos;
}

/**
 * 浮层布局（localStorage 持久化结构，顶层带 schema 版本字段）。
 * `items` 为空表示桌面为空（等同首次升级）。
 */
export interface OverlayLayout {
  /** schema 版本号（当前 = 1）。 */
  v: number;
  /** 全部浮层的位置记忆条目。 */
  items: OverlayLayoutItem[];
}

/** 精灵图元信息（对应 pet.json 的 spriteSheet 字段）。 */
export interface SpriteSheetMeta {
  /** 文件名，固定为 'spritesheet.webp' */
  file: string;
  /** 宽度，1536（恒定 = COLS*FRAME_W） */
  width: number;
  /** 高度（v1.2 动态 = 真实总行数 * FRAME_H；v1.1 固定 1872） */
  height: number;
  /** 单帧宽，192 */
  frameWidth: number;
  /** 单帧高，208 */
  frameHeight: number;
  /** 列数，8（恒定 = COLS） */
  columns: number;
  /** 行数（v1.2 动态 = 真实总行数，各状态 ceil(帧数/8) 之和；v1.1 固定 9） */
  rows: number;
}

/**
 * 每态布局（spriteComposer 与 renderer 共用的单一真相源子集）。
 * key 为状态；value 为「起始行 + 实际帧数」。
 */
export type StateLayout = Record<PetState, { startRow: number; frameCount: number }>;

/** 单个状态的映射：起始行、帧数、帧率。 */
export interface StateMapping {
  /**
   * @deprecated v1.1 旧字段（= 状态在 STATE_ORDER 中的下标）。
   * v1.2 起渲染与合成优先读 startRow；该字段仅用于 v1.1 数据回填（startRow ?? row）。
   */
  row?: number;
  /** v1.2 新增：该态在精灵图的起始行号（动态行跨度首行）。缺失时按 row/index 回填。 */
  startRow?: number;
  /** 该态实际帧数（1..64，0 表示未配置，导出/播放回退 idle） */
  frameCount: number;
  /** 播放帧率 */
  fps: number;
}

/** 宠物元数据（存储于 IndexedDB `pets` 表，也是 pet.json 的骨架）。 */
export interface PetMeta {
  /** pet-id */
  id: string;
  name: string;
  description?: string;
  /** schema 版本 */
  schemaVersion: string;
  /** 默认帧率（所有状态共用，v1 不区分每态帧率） */
  defaultFps: number;
  /** ISO 8601 UTC 创建时间 */
  createdAt: string;
  /** ISO 8601 UTC 更新时间 */
  updatedAt: string;
  /**
   * 是否为占位宠物（程序化生成的示意宠物）。meta 级只读旗标，
   * 仅用于编辑区角标 / 边框区分，不参与导出必需字段，缺省视为真实宠物。
   */
  isPlaceholder?: boolean;
}

/** 导出文件（pet.json）即此结构。 */
export interface PetConfig {
  schemaVersion: string;
  id: string;
  name: string;
  description?: string;
  spriteSheet: SpriteSheetMeta;
  states: Record<PetState, StateMapping>;
  defaultFps: number;
  createdAt: string;
  updatedAt: string;
}

/** 归一化后的单帧（已缩放到 192×208）。 */
export interface Frame {
  width: number; // 192
  height: number; // 208
  blob: Blob; // PNG/WebP
}

// ---- 素材输入（联合类型）----
export type AssetInput = PngSequenceInput | StripInput | GifInput | Mp4Input;

export interface PngSequenceInput {
  kind: 'png-sequence';
  /** 多张 PNG，按文件名排序 */
  files: File[];
  state: PetState;
}

export interface StripInput {
  kind: 'strip';
  /** 单张横排长图 */
  file: File;
  state: PetState;
  /** 帧数，默认 8 */
  frames: number;
}

export interface GifInput {
  kind: 'gif';
  file: File;
  state: PetState;
}

/** MP4 抽帧参数（运行时携带；onProgress 不放此处，改为 importAsset 第三参数）。 */
export interface Mp4Options {
  /** 抽帧数（1..MP4_MAX_FRAMES），缺省 MP4_DEFAULT_FRAMES=8。 */
  frames?: number;
  /** 抽帧方式，缺省 'uniform'。 */
  mode?: Mp4ExtractMode;
  /** 起始时间（秒），缺省 0。 */
  start?: number;
  /** 结束时间（秒），缺省视频时长。 */
  end?: number;
  /** P1：播放帧率覆盖（写回宠物级 defaultFps），缺省不覆盖。 */
  fps?: number;
  /**
   * P2：可注入的视频帧提供者，覆盖默认 DomVideoProvider。
   * 透传给 extractVideoFrames —— 供测试（注入 MockVideoProvider）或特殊运行环境使用。
   * 缺省走默认 DomVideoProvider（浏览器 <video>）。纯增强、零行为变更。
   */
  provider?: VideoFrameProvider;
}

/** 第四种素材输入：MP4 视频上传。 */
export interface Mp4Input {
  kind: 'mp4';
  file: File;
  /** 对应状态（与三种输入一致，管线需知写入哪一态）。 */
  state: PetState;
  options?: Mp4Options;
}

// ---- 状态源接口 ----
export interface StateSource {
  readonly type: string;
  start(): void;
  stop(): void;
  getCurrentState(): PetState;
  /** 注册状态变化回调（手动切态 / 自动演示切换时触发）。 */
  onChange(cb: (s: PetState) => void): void;
  /**
   * 可选：返回当前 16 向转头方向（0..15，null=不转头）。
   * 引擎在绘制前优先读取，若非 null 且有 look 素材则渲染转头帧。
   */
  getLookDirection?(): number | null;
}

// ---- 平台桥接接口 ----
export interface DesktopBridge {
  /** 置顶 */
  setAlwaysOnTop(on: boolean): void;
  /** 点击穿透（透明区可点穿到桌面） */
  setClickThrough(on: boolean): void;
  /** 绑定到浮层根 DOM（Web 模式切换 pointer-events / z-index 用；Electron 模式为窗口级行为，无需 DOM 绑定，空实现） */
  attach(el: HTMLElement): void;
  /** 开始拖拽（Electron 下改为拖动整个窗口；offset 为光标相对窗口左上角偏移） */
  beginDrag(offset?: { x: number; y: number }): void;
  /** 结束拖拽（Electron 窗口拖动停止） */
  endDrag(): void;
  /** 退出（Electron 下隐藏宠物窗） */
  quit(): void;
  /** 显示宠物窗（Electron 下确保桌宠窗口可见；Web 下无操作） */
  showPet(): void;
  /**
   * 通知主进程把指定宠物放到桌面宠物窗（跨渲染进程可靠同步）。
   * Electron 下通过 IPC 转发给宠物窗；Web 模式空实现（由调用方本地 appendOverlay）。
   */
  applyPetToDesktop(petId: string): void;
  /** 面板 → 主进程同步桌宠浮层集合（每只宠物一个独立窗口，面板为唯一真相源）。 */
  syncOverlays(layout: { instanceId: string; petId: string }[]): void;
  /** 关闭指定宠物窗口（子窗 × 按钮调用）。 */
  closePetWindow(instanceId: string): void;
  /** 主进程通知面板移除某浮层（对应子窗关闭时）。 */
  onOverlayRemoved(cb: (instanceId: string) => void): () => void;
  /** 主进程通知面板清空浮层（收起全部时）。 */
  onOverlaysCleared(cb: () => void): () => void;
  /** 在系统默认浏览器打开外部链接（如宠物市场）。 */
  openExternal(url: string): void;
}
