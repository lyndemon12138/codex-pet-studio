/**
 * PreviewPanel —— 在线预览当前态动画（按 fps 循环帧）。
 *
 * v1.4 增量：
 *  - props 增 `petId` / `state` / `loadIdleFrames` / `isPlaceholder`；
 *  - 缩略图 URL 统一经 `getFrameUrl` 复用（移除自身 useMemo + revoke，生命周期交缓存）；
 *  - 未配置态（frames.length === 0）回退播放真实 idle 帧动画预览；
 *  - 占位宠物时边框色提示。
 */
import { useEffect, useState } from 'react';
import type { Frame, PetState } from '../../types';
import { getFrameUrl } from '../../utils/objectUrlCache';

interface PreviewPanelProps {
  /** 当前态帧。 */
  frames: Frame[];
  /** 播放帧率。 */
  fps: number;
  /** 所属宠物 id（URL 缓存键；缺省以空串兜底）。 */
  petId?: string;
  /** 当前状态（URL 缓存键）。 */
  state?: PetState;
  /** 取真实 idle 帧（未配置态兜底动画用）。 */
  loadIdleFrames?: (petId: string) => Promise<Frame[]>;
  /** 是否为占位宠物（边框提示）。 */
  isPlaceholder?: boolean;
}

export function PreviewPanel({
  frames,
  fps,
  petId,
  state = 'idle',
  loadIdleFrames,
  isPlaceholder = false,
}: PreviewPanelProps) {
  const [idx, setIdx] = useState<number>(0);
  const [idleFrames, setIdleFrames] = useState<Frame[]>([]);
  const [idleLoaded, setIdleLoaded] = useState<boolean>(false);

  // 未配置态：尝试取真实 idle 帧兜底动画。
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

  useEffect(() => {
    setIdx(0);
  }, [frames]);

  // 决定实际预览的帧序列：当前态优先，未配置则 idle 兜底。
  const displayFrames = frames.length > 0 ? frames : idleFrames;
  const isIdleFallback = frames.length === 0 && idleFrames.length > 0;

  useEffect(() => {
    if (displayFrames.length <= 1) return;
    const id = setInterval(
      () => setIdx((p) => (p + 1) % displayFrames.length),
      Math.max(1, Math.round(1000 / Math.max(1, fps))),
    );
    return () => clearInterval(id);
  }, [displayFrames.length, fps]);

  if (displayFrames.length === 0) {
    return (
      <div className="mt-3 h-40 flex items-center justify-center text-gray-400 text-sm border border-dashed border-gray-600 rounded">
        无帧可预览（未配置）
      </div>
    );
  }

  // 防越界：态切换瞬间 idx 可能大于新帧序列长度。
  const safeIdx = Math.min(idx, displayFrames.length - 1);
  const displayState: PetState = isIdleFallback ? 'idle' : state;

  return (
    <div className="mt-3 flex flex-col items-center">
      <img
        src={getFrameUrl(petId ?? '', displayState, safeIdx, displayFrames[safeIdx].blob)}
        alt="preview"
        className={`bg-panelLight rounded ${isPlaceholder ? 'ring-2 ring-amber-500' : ''}`}
        style={{ width: 128, height: 139, imageRendering: 'auto' }}
      />
      <span className="text-xs text-gray-400 mt-1">
        {isIdleFallback ? 'idle 兜底 · ' : ''}
        帧 {safeIdx + 1}/{displayFrames.length} · {fps} fps
      </span>
    </div>
  );
}
