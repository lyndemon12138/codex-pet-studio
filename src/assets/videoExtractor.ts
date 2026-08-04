/**
 * videoExtractor —— 浏览器原生 <video> + Canvas 逐帧抽取（MP4/WebM）。
 *
 * 设计要点（增量 v1.1）：
 *  - computeFrameTimestamps：纯函数，计算每帧时间戳（无 DOM 依赖，可单测）。
 *  - extractVideoFrames：编排抽帧，返回「原尺寸」HTMLCanvasElement[]，
 *    交由 normalize.normalizeRawFrames → regionToFrame 做 cover 缩放 + 居中裁剪到 192×208。
 *  - VideoFrameProvider：视频交互抽象（真实 DomVideoProvider / 测试 MockVideoProvider）。
 *  - ExtractError：统一错误模型（code + 中文 userMessage 兜底）。
 * 零新增运行时依赖。
 */
import {
  COLS,
  DEFAULT_FPS,
  MP4_DEFAULT_FRAMES,
  MP4_DEFAULT_MODE,
  MP4_MAX_FRAMES,
} from '../constants/pet';
import type { Mp4ExtractMode } from '../constants/pet';

/** 数值区间裁剪。 */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** 抽帧错误：携带机器码 + 用户可读中文提示。 */
export class ExtractError extends Error {
  code:
    | 'INVALID_DURATION'
    | 'UNSUPPORTED_CODEC'
    | 'SEEK_FAILED'
    | 'BLANK_FRAME'
    | 'CANVAS_CTX';
  userMessage: string;

  constructor(code: ExtractError['code'], userMessage: string) {
    super(userMessage);
    this.name = 'ExtractError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

/** 纯函数参数：根据时长/帧数/方式计算各帧时间戳（秒）。 */
export interface TimestampParams {
  duration: number;
  mode: Mp4ExtractMode;
  /** uniform 模式：目标帧数（1..maxFrames） */
  frames?: number;
  /** 起始时间（秒），缺省 0 */
  start?: number;
  /** 结束时间（秒），缺省 duration */
  end?: number;
  /** fps 模式：原生帧率估算（缺省回退 DEFAULT_FPS） */
  videoFps?: number;
  /** 帧数硬上限，缺省 MP4_MAX_FRAMES(=COLS=8) */
  maxFrames?: number;
}

/**
 * 计算抽帧时间戳（秒）。无 DOM 依赖，可单测。
 * 两种模式最终都在 [start, end] 上均匀取 n 个时间戳：
 *  - uniform：n 由用户指定（截断到 maxFrames）
 *  - fps：n = round(span * videoFps)（截断到 maxFrames，缺省回退 DEFAULT_FPS）
 * 区间无效（duration<=0 / start>=end / 非有限）返回 []。
 */
export function computeFrameTimestamps(p: TimestampParams): number[] {
  const max = Math.max(1, p.maxFrames ?? MP4_MAX_FRAMES ?? COLS);
  const start = clamp(p.start ?? 0, 0, p.duration);
  const end = clamp(p.end ?? p.duration, start, p.duration);
  if (!isFinite(p.duration) || p.duration <= 0 || !(end > start)) return [];

  let n: number;
  if (p.mode === 'fps') {
    const fps = p.videoFps && p.videoFps > 0 ? p.videoFps : DEFAULT_FPS;
    n = clamp(Math.round((end - start) * fps), 1, max);
  } else {
    n = clamp(p.frames ?? MP4_DEFAULT_FRAMES, 1, max);
  }

  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    // 单帧时取区间中点，避免 0/(n-1) 除零
    const t = n === 1 ? (start + end) / 2 : start + (i * (end - start)) / (n - 1);
    out.push(clamp(t, 0, p.duration));
  }
  return out;
}

/** 视频帧提供者抽象（解耦真实 <video>，便于测试注入桩）。 */
export interface VideoFrameProvider {
  load(file: File): Promise<{ duration: number; width: number; height: number }>;
  seek(t: number): Promise<void>;
  snap(): HTMLCanvasElement;
  dispose(): void;
}

/** 空帧检测：四角 + 中心 5 点抽样，全透明或全同色视为空白帧。 */
function detectBlank(
  ctx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
): void {
  // 非浏览器环境（如缺少 getImageData 的 mock）跳过检测
  if (!ctx || typeof ctx.getImageData !== 'function') return;
  const xs = [0, w - 1, 0, w - 1, Math.floor(w / 2)];
  const ys = [0, 0, h - 1, h - 1, Math.floor(h / 2)];
  const samples: number[][] = [];
  for (let i = 0; i < xs.length; i++) {
    const d = ctx.getImageData(xs[i], ys[i], 1, 1).data;
    samples.push([d[0], d[1], d[2], d[3]]);
  }
  // 全部透明 → 空白
  if (samples.every((s) => s[3] === 0)) {
    throw new ExtractError('BLANK_FRAME', '抽出的帧为空（全透明），视频可能损坏或不兼容');
  }
  // 所有采样点颜色完全相同（纯色/全黑/全白）→ 空白
  const [r0, g0, b0, a0] = samples[0];
  if (samples.every((s) => s[0] === r0 && s[1] === g0 && s[2] === b0 && s[3] === a0)) {
    throw new ExtractError('BLANK_FRAME', '抽出的帧为空（全黑/纯色），视频可能损坏或不兼容');
  }
}

/** 真实 <video> 抽帧提供者（浏览器环境）。 */
export class DomVideoProvider implements VideoFrameProvider {
  private video: HTMLVideoElement | null = null;
  private url = '';

  async load(
    file: File,
  ): Promise<{ duration: number; width: number; height: number }> {
    this.url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = this.url;
    this.video = video;

    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(
          new ExtractError(
            'UNSUPPORTED_CODEC',
            '当前浏览器无法解码该视频，请转码为 MP4/H.264 后重试',
          ),
        );
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onError);
      };
      video.addEventListener('loadedmetadata', onLoaded, { once: true });
      video.addEventListener('error', onError, { once: true });
    });

    if (!isFinite(video.duration) || video.duration <= 0) {
      throw new ExtractError(
        'INVALID_DURATION',
        '视频时长无法读取，请确认文件完整且为 MP4(H.264) 编码',
      );
    }
    return {
      duration: video.duration,
      width: video.videoWidth,
      height: video.videoHeight,
    };
  }

  async seek(t: number): Promise<void> {
    const video = this.video;
    if (!video) {
      throw new ExtractError('SEEK_FAILED', '视频未加载，无法定位抽帧时间点');
    }
    await new Promise<void>((resolve, reject) => {
      const onSeeked = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(
          new ExtractError('SEEK_FAILED', '抽帧定位失败，请尝试缩短视频或换用 Chrome/Edge'),
        );
      };
      const cleanup = () => {
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('error', onError);
      };
      video.addEventListener('seeked', onSeeked, { once: true });
      video.addEventListener('error', onError, { once: true });
      // 关键：目标时间与原 currentTime 极近时浏览器可能不触发 seeked，
      // 先偏离一个极小值再 seek，确保 seeked 必触发。
      if (Math.abs(video.currentTime - t) < 1e-3) {
        video.currentTime = Math.max(0, t - 1e-3);
      }
      video.currentTime = t;
    });
  }

  snap(): HTMLCanvasElement {
    const video = this.video;
    if (!video) {
      throw new ExtractError('CANVAS_CTX', '视频未加载，无法抽取当前帧');
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new ExtractError('CANVAS_CTX', '浏览器画布不可用，请升级浏览器');
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    detectBlank(ctx, canvas.width, canvas.height);
    return canvas;
  }

  dispose(): void {
    if (this.url) {
      URL.revokeObjectURL(this.url);
      this.url = '';
    }
    this.video = null;
  }
}

/** 测试用视频提供者：按预设 meta 返回合成 canvas，可注入各阶段错误。 */
export class MockVideoProvider implements VideoFrameProvider {
  /** 记录 seek 调用顺序（供测试断言）。 */
  public seeks: number[] = [];
  /** 记录 snap 调用次数。 */
  public snaps = 0;
  /** dispose 是否执行（finally 路径断言）。 */
  public disposed = false;

  private meta: { duration: number; width: number; height: number };
  private loadError?: ExtractError;
  private seekError?: ExtractError;
  private snapError?: ExtractError;

  constructor(opts: {
    meta: { duration: number; width: number; height: number };
    loadError?: ExtractError;
    seekError?: ExtractError;
    snapError?: ExtractError;
  }) {
    this.meta = opts.meta;
    this.loadError = opts.loadError;
    this.seekError = opts.seekError;
    this.snapError = opts.snapError;
  }

  async load(
    _file: File,
  ): Promise<{ duration: number; width: number; height: number }> {
    if (this.loadError) throw this.loadError;
    return {
      duration: this.meta.duration,
      width: this.meta.width,
      height: this.meta.height,
    };
  }

  async seek(t: number): Promise<void> {
    this.seeks.push(t);
    if (this.seekError) throw this.seekError;
  }

  snap(): HTMLCanvasElement {
    this.snaps += 1;
    if (this.snapError) throw this.snapError;
    const canvas = document.createElement('canvas');
    canvas.width = this.meta.width;
    canvas.height = this.meta.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, 1, 1);
    }
    return canvas;
  }

  dispose(): void {
    this.disposed = true;
  }
}

/**
 * 抽帧主入口：返回「原尺寸」HTMLCanvasElement[]（交由 normalizeRawFrames 缩放）。
 * @param file 视频文件
 * @param opts 抽帧参数（frames/mode/start/end/videoFps/maxFrames/provider）
 * @param onProgress 逐帧进度回调 (done, total)
 */
export async function extractVideoFrames(
  file: File,
  opts: {
    frames?: number;
    mode?: Mp4ExtractMode;
    start?: number;
    end?: number;
    videoFps?: number;
    maxFrames?: number;
    provider?: VideoFrameProvider;
  } = {},
  onProgress?: (done: number, total: number) => void,
): Promise<HTMLCanvasElement[]> {
  const provider = opts.provider ?? new DomVideoProvider();
  try {
    const meta = await provider.load(file);
    const ts = computeFrameTimestamps({
      duration: meta.duration,
      mode: opts.mode ?? MP4_DEFAULT_MODE,
      frames: opts.frames,
      start: opts.start,
      end: opts.end,
      videoFps: opts.videoFps,
      maxFrames: opts.maxFrames ?? MP4_MAX_FRAMES,
    });
    if (ts.length === 0) {
      throw new ExtractError(
        'INVALID_DURATION',
        '视频时长无效或抽帧区间为空，请检查起止时间',
      );
    }
    const canvases: HTMLCanvasElement[] = [];
    for (let i = 0; i < ts.length; i++) {
      await provider.seek(ts[i]);
      canvases.push(provider.snap());
      onProgress?.(i + 1, ts.length);
    }
    return canvases;
  } finally {
    provider.dispose();
  }
}
