/**
 * FrameGrid —— 当前态帧缩略图网格（替换 / 删除单帧）。
 *
 * v1.4 增量：
 *  - props 增 `petId` / `state` / `isPlaceholder` / `loadIdleFrames`；
 *  - 未配置态（frames.length === 0）改渲染真实 idle 兜底缩略图 +「idle 兜底」角标；
 *  - 已配置态按 `isPlaceholder` 渲染「示意」角标 + 琥珀边框（真实宠物不显示，降噪）；
 *  - 缩略图 URL 统一经 `getFrameUrl` 缓存复用（Tab 切换不回收）。
 */
import { useEffect, useState } from 'react';
import type { Frame, PetState } from '../../types';
import { getFrameUrl } from '../../utils/objectUrlCache';

interface FrameGridProps {
  /** 当前态帧。 */
  frames: Frame[];
  /** 删除某帧（作用于当前态）。 */
  onDelete: (index: number) => void;
  /** 替换某帧。 */
  onReplace: (index: number, file: File) => void;
  /** 所属宠物 id（用于 idle 兜底取帧与 URL 缓存键）。 */
  petId?: string;
  /** 当前状态（用于 URL 缓存键与 idle 兜底角标语义）。 */
  state?: PetState;
  /** 是否为占位宠物（整体打标）。 */
  isPlaceholder?: boolean;
  /** 取真实 idle 帧（未配置态兜底用）。 */
  loadIdleFrames?: (petId: string) => Promise<Frame[]>;
}

export function FrameGrid({
  frames,
  onDelete,
  onReplace,
  petId,
  state,
  isPlaceholder = false,
  loadIdleFrames,
}: FrameGridProps) {
  const [idleFrames, setIdleFrames] = useState<Frame[]>([]);
  const [idleLoaded, setIdleLoaded] = useState<boolean>(false);

  // 未配置态：经 loadIdleFrames 取真实 idle 帧兜底；已配置态不取。
  useEffect(() => {
    let cancelled = false;
    if (frames.length === 0 && petId && loadIdleFrames) {
      loadIdleFrames(petId)
        .then((f) => {
          if (!cancelled) {
            setIdleFrames(f);
            setIdleLoaded(true);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setIdleFrames([]);
            setIdleLoaded(true);
          }
        });
    } else {
      setIdleFrames([]);
      setIdleLoaded(false);
    }
    return () => {
      cancelled = true;
    };
  }, [frames.length, petId, state, loadIdleFrames]);

  // ---- 未配置态：idle 兜底（真实 idle 帧缩略图网格）----
  if (frames.length === 0) {
    if (idleLoaded && idleFrames.length > 0) {
      return (
        <div className="mt-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-xs text-gray-400">
              该状态尚未配置帧（导出 / 预览以真实 idle 兜底）
            </span>
            <span className="text-[10px] bg-blue-500/80 text-white px-1 rounded">
              idle 兜底
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {idleFrames.map((f, i) => (
              <div key={i} className="relative">
                <img
                  src={getFrameUrl(petId ?? '', 'idle', i, f.blob)}
                  alt={`idle frame ${i}`}
                  className="w-full h-20 object-contain bg-panelLight rounded opacity-90"
                />
              </div>
            ))}
          </div>
        </div>
      );
    }
    return (
      <p className="text-sm text-gray-400 py-6 text-center border border-dashed border-gray-600 rounded mt-3">
        该状态尚未配置帧（导出时将以 idle 兜底）
      </p>
    );
  }

  // ---- 已配置态：真实帧缩略图 ----
  return (
    <div className="grid grid-cols-4 gap-2 mt-3">
      {frames.map((f, i) => (
        <div
          key={i}
          className={`relative group ${isPlaceholder ? 'ring-2 ring-amber-500 rounded' : ''}`}
        >
          <img
            src={getFrameUrl(petId ?? '', state ?? 'idle', i, f.blob)}
            alt={`frame ${i}`}
            className="w-full h-20 object-contain bg-panelLight rounded"
          />
          <span className="absolute top-0 left-0 text-[10px] bg-black/60 px-1 rounded">
            {i}
          </span>
          {isPlaceholder && (
            <span className="absolute bottom-0 left-0 text-[10px] bg-amber-500 text-black px-1 rounded">
              示意
            </span>
          )}
          <button
            className="absolute top-0 right-0 bg-red-500 text-white text-xs w-5 h-5 rounded leading-none"
            title="删除"
            onClick={() => onDelete(i)}
          >
            ×
          </button>
          <label className="absolute bottom-0 right-0 bg-accent text-white text-[10px] px-1 rounded cursor-pointer">
            替换
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onReplace(i, file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      ))}
    </div>
  );
}
