/**
 * UploadControls —— 素材上传：PNG 序列 / 横向动画条 / GIF / MP4 视频。
 * 横条支持手动指定帧数（默认 8）；MP4 提供「抽帧参数」小面板与进度提示。
 */
import { useRef, useState, type ChangeEvent } from 'react';
import {
  DEFAULT_FPS,
  DEFAULT_STRIP_FRAMES,
  MP4_ACCEPT,
  MP4_DEFAULT_FRAMES,
  MP4_DEFAULT_MODE,
  MP4_LARGE_VIDEO_SEC,
  MP4_MAX_FRAMES,
  MP4_UNSUPPORTED_TYPES,
} from '../../constants/pet';
import type { Mp4ExtractMode, PetState } from '../../constants/pet';

export type ImportKind = 'png-sequence' | 'strip' | 'gif' | 'mp4';

/** 抽帧参数（由面板收集后交给 StateEditor）。 */
export interface Mp4ImportOptions {
  frames: number;
  mode: Mp4ExtractMode;
  start: number;
  end: number;
  /** P1：播放帧率覆盖（写回宠物级 defaultFps）。 */
  fps: number;
}

interface UploadControlsProps {
  state: PetState;
  onImport: (kind: ImportKind, files: File[], stripFrames?: number) => void;
  /** 新增：MP4 导入接线。 */
  onImportMp4?: (file: File, opts: Mp4ImportOptions) => void;
  /** 新增：导入宠物包（zip）。 */
  onImportZip?: (file: File) => void;
  /** 新增：中文兜底错误展示（如 .mov 拒识）。 */
  onError?: (msg: string) => void;
  /** MP4 抽帧进度（由 StateEditor 经 importAsset 的 onProgress 回传）。 */
  progress?: { done: number; total: number } | null;
}

/** 整数区间裁剪（用于帧数输入）。 */
function clampInt(v: number, lo: number, hi: number): number {
  if (!isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, Math.floor(v)));
}

/** 轻量探测视频时长（仅取 metadata，不整段解码）。 */
function probeDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const url = URL.createObjectURL(file);
    const cleanup = () => URL.revokeObjectURL(url);
    v.addEventListener('loadedmetadata', () => {
      const d = v.duration;
      cleanup();
      if (isFinite(d) && d > 0) resolve(d);
      else reject(new Error('invalid duration'));
    });
    v.addEventListener('error', () => {
      cleanup();
      reject(new Error('cannot decode'));
    });
    v.src = url;
  });
}

export function UploadControls({
  state,
  onImport,
  onImportMp4,
  onImportZip,
  onError,
  progress,
}: UploadControlsProps) {
  const pngRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLInputElement>(null);
  const gifRef = useRef<HTMLInputElement>(null);
  const mp4Ref = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);

  const [stripFrames, setStripFrames] = useState<number>(DEFAULT_STRIP_FRAMES);
  // 抽帧参数面板状态
  const [mp4Frames, setMp4Frames] = useState<number>(MP4_DEFAULT_FRAMES);
  const [mp4Mode, setMp4Mode] = useState<Mp4ExtractMode>(MP4_DEFAULT_MODE);
  const [mp4Start, setMp4Start] = useState<number>(0);
  const [mp4End, setMp4End] = useState<number>(0);
  const [mp4Fps, setMp4Fps] = useState<number>(DEFAULT_FPS);
  const [largeVideo, setLargeVideo] = useState<boolean>(false);

  const handleMp4Change = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    // 拒识明确不支持的格式（如 .mov / video/quicktime）
    if (file.type && MP4_UNSUPPORTED_TYPES.includes(file.type)) {
      onError?.('暂不支持该视频格式（如 .mov），请转码为 MP4(H.264) 后重试');
      return;
    }
    // 轻量 metadata 探测：回填结束时间 + 大视频提示（不阻断抽帧流程）
    probeDuration(file)
      .then((dur) => {
        setMp4End(dur);
        setLargeVideo(dur > MP4_LARGE_VIDEO_SEC);
      })
      .catch(() => {
        // 探测失败不阻断，交由真实抽帧流程报错
      });
    onImportMp4?.(file, {
      frames: mp4Frames,
      mode: mp4Mode,
      start: mp4Start,
      end: mp4End,
      fps: mp4Fps,
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2 items-center">
        <button
          className="px-3 py-1.5 bg-accent text-white rounded text-sm hover:bg-accent/80"
          onClick={() => pngRef.current?.click()}
        >
          上传 PNG 序列
        </button>
        <button
          className="px-3 py-1.5 bg-accent text-white rounded text-sm hover:bg-accent/80"
          onClick={() => stripRef.current?.click()}
        >
          上传横条
        </button>
        <button
          className="px-3 py-1.5 bg-accent text-white rounded text-sm hover:bg-accent/80"
          onClick={() => gifRef.current?.click()}
        >
          上传 GIF
        </button>
        <button
          className="px-3 py-1.5 bg-accent text-white rounded text-sm hover:bg-accent/80"
          onClick={() => mp4Ref.current?.click()}
        >
          上传 MP4
        </button>
        <button
          className="px-3 py-1.5 bg-green-600 hover:bg-green-500 text-white rounded text-sm"
          onClick={() => zipRef.current?.click()}
          title="导入 App 原生宠物包或 petdex 宠物包（zip）"
        >
          导入宠物包
        </button>
        <label className="text-xs text-gray-300 flex items-center gap-1">
          横条帧数
          <input
            type="number"
            min={1}
            max={64}
            value={stripFrames}
            onChange={(e) =>
              setStripFrames(Number(e.target.value) || DEFAULT_STRIP_FRAMES)
            }
            className="w-16 bg-panelLight rounded px-1 py-0.5 text-white"
          />
        </label>
      </div>

      {/* 抽帧参数面板（仅 MP4 相关） */}
      <div className="bg-panelLight/30 rounded-lg p-2 border border-gray-700 flex flex-col gap-2">
        <div className="text-xs text-gray-300 font-medium">抽帧参数（MP4）</div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-300">
          <label className="flex items-center gap-1">
            方式
            <select
              value={mp4Mode}
              onChange={(e) => setMp4Mode(e.target.value as Mp4ExtractMode)}
              className="bg-panelLight rounded px-1 py-0.5 text-white"
            >
              <option value="uniform">均匀</option>
              <option value="fps">按原始 fps</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            帧数
            <input
              type="number"
              min={1}
              max={MP4_MAX_FRAMES}
              value={mp4Frames}
              onChange={(e) =>
                setMp4Frames(clampInt(Number(e.target.value), 1, MP4_MAX_FRAMES))
              }
              className="w-16 bg-panelLight rounded px-1 py-0.5 text-white"
            />
          </label>
          <label className="flex items-center gap-1">
            起 (秒)
            <input
              type="number"
              min={0}
              step={0.1}
              value={mp4Start}
              onChange={(e) => setMp4Start(Math.max(0, Number(e.target.value) || 0))}
              className="w-16 bg-panelLight rounded px-1 py-0.5 text-white"
            />
          </label>
          <label className="flex items-center gap-1">
            止 (秒)
            <input
              type="number"
              min={0}
              step={0.1}
              value={mp4End}
              onChange={(e) => setMp4End(Math.max(0, Number(e.target.value) || 0))}
              className="w-16 bg-panelLight rounded px-1 py-0.5 text-white"
            />
          </label>
          <label
            className="flex items-center gap-1"
            title="写回宠物级 defaultFps，影响全部状态"
          >
            播放fps
            <input
              type="number"
              min={1}
              max={60}
              value={mp4Fps}
              onChange={(e) => setMp4Fps(Math.max(1, Number(e.target.value) || DEFAULT_FPS))}
              className="w-16 bg-panelLight rounded px-1 py-0.5 text-white"
            />
          </label>
        </div>
        {largeVideo && (
          <p className="text-xs text-yellow-400">
            视频较长，抽帧可能较慢，建议裁剪片段。
          </p>
        )}
        {progress && (
          <p className="text-xs text-accent">
            正在抽取第 {progress.done} / {progress.total} 帧…
          </p>
        )}
      </div>

      <input
        ref={pngRef}
        type="file"
        accept="image/png"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) onImport('png-sequence', files);
          e.target.value = '';
        }}
      />
      <input
        ref={stripRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) onImport('strip', files, stripFrames);
          e.target.value = '';
        }}
      />
      <input
        ref={gifRef}
        type="file"
        accept="image/gif"
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) onImport('gif', files);
          e.target.value = '';
        }}
      />
      <input
        ref={mp4Ref}
        type="file"
        accept={MP4_ACCEPT}
        hidden
        onChange={handleMp4Change}
      />
      <input
        ref={zipRef}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportZip?.(file);
          e.target.value = '';
        }}
      />

      <p className="text-xs text-gray-400">
        当前状态：<code className="text-gray-300">{state}</code>。PNG 序列按文件名排序；
        横条按帧数等分裁切；GIF 解析为帧序列；MP4 按抽帧参数逐帧抽取。单帧非 192×208 将等比缩放并居中裁剪。
      </p>
    </div>
  );
}
