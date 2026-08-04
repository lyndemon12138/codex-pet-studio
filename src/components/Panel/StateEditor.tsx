/**
 * StateEditor —— 中间 9 态固定编辑区。
 * 每态 Tab 不可增删；上传 PNG 序列 / 横条 / GIF / MP4；帧网格 + 预览；一键应用到桌宠。
 */
import { useEffect, useState, useCallback } from 'react';
import type { AssetInput, Frame, PetMeta, PetState } from '../../types';
import { STATE_LABELS, STATE_ORDER, MAX_FRAMES_PER_STATE } from '../../constants/pet';
import { assetPipeline } from '../../assets/AssetPipeline';
import { ExtractError } from '../../assets/videoExtractor';
import * as normalize from '../../assets/normalize';
import { UploadControls, type ImportKind, type Mp4ImportOptions } from './UploadControls';
import { FrameGrid } from './FrameGrid';
import { PreviewPanel } from './PreviewPanel';
import { db } from '../../storage/db';
import { invalidateState } from '../../utils/objectUrlCache';

interface StateEditorProps {
  petId: string;
  meta: PetMeta;
  fps: number;
  loadStateFrames: (petId: string, state: PetState) => Promise<Frame[]>;
  saveStateFrames: (petId: string, state: PetState, frames: Frame[]) => Promise<void>;
  onApplyToPet: () => void;
  /** 导入宠物包（zip）。 */
  onImportZip?: (file: File) => void;
}

export function StateEditor({
  petId,
  meta,
  fps,
  loadStateFrames,
  saveStateFrames,
  onApplyToPet,
  onImportZip,
}: StateEditorProps) {
  const [current, setCurrent] = useState<PetState>('idle');
  const [frames, setFrames] = useState<Frame[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  /** 取真实 idle 帧（透传给 FrameGrid / PreviewPanel 作未配置态兜底）。 */
  const loadIdleFrames = useCallback(
    (id: string) => loadStateFrames(id, 'idle'),
    [loadStateFrames],
  );

  useEffect(() => {
    // 切换宠物 / 状态瞬间先清空旧帧，避免上一只宠物的画面残留。
    setFrames([]);
    let cancelled = false;
    loadStateFrames(petId, current).then((f) => {
      if (!cancelled) setFrames(f);
    });
    return () => {
      cancelled = true;
    };
  }, [petId, current, refreshKey, loadStateFrames]);

  const handleImport = async (
    kind: ImportKind,
    files: File[],
    stripFrames?: number,
  ) => {
    let input: AssetInput;
    if (kind === 'png-sequence') {
      input = { kind, files, state: current };
    } else if (kind === 'strip') {
      input = { kind, file: files[0], state: current, frames: stripFrames ?? 8 };
    } else {
      input = { kind, file: files[0], state: current };
    }
    await assetPipeline.importAsset(petId, input);
    invalidateState(petId, current);
    setRefreshKey((k) => k + 1);
  };

  const handleImportMp4 = async (file: File, opts: Mp4ImportOptions) => {
    setImportError(null);
    setProgress(null);
    const input: AssetInput = {
      kind: 'mp4',
      file,
      state: current,
      options: {
        frames: opts.frames,
        mode: opts.mode,
        start: opts.start,
        // end=0 视为"使用整段视频时长" → 传 undefined 交由 computeFrameTimestamps 兜底
        end: opts.end > 0 ? opts.end : undefined,
        fps: opts.fps,
      },
    };
    try {
      await assetPipeline.importAsset(petId, input, (done, total) =>
        setProgress({ done, total }),
      );
    } catch (e) {
      // 中文兜底：ExtractError.userMessage 或通用文案
      const msg =
        e instanceof ExtractError
          ? e.userMessage
          : 'MP4 抽帧失败，请重试或换用 MP4(H.264)';
      setImportError(msg);
      setProgress(null);
      return;
    }
    // P1：播放帧率覆盖写回宠物级 defaultFps（影响全部状态，已在该面板提示）
    if (opts.fps && opts.fps !== meta.defaultFps) {
      const fresh = await db.getPet(petId);
      if (fresh) {
        fresh.defaultFps = opts.fps;
        fresh.updatedAt = new Date().toISOString();
        await db.putPet(fresh);
      }
    }
    setProgress(null);
    invalidateState(petId, current);
    setRefreshKey((k) => k + 1);
  };

  const handleDelete = async (index: number) => {
    const next = frames.filter((_, i) => i !== index);
    await saveStateFrames(petId, current, next);
    invalidateState(petId, current);
    setFrames(next);
  };

  const handleReplace = async (index: number, file: File) => {
    const norm = await normalize.normalizePngSequence([file], current);
    if (!norm[0]) return;
    const next = frames.slice();
    next[index] = norm[0];
    await saveStateFrames(petId, current, next);
    invalidateState(petId, current);
    setFrames(next);
  };

  return (
    <main className="flex-1 flex flex-col p-4 overflow-y-auto min-w-0">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-semibold">
          状态编辑区 · <span className="text-accent">{meta.name}</span>
        </h2>
        <button
          className="px-3 py-1.5 bg-green-600 hover:bg-green-500 text-white rounded text-sm"
          onClick={onApplyToPet}
        >
          应用到桌宠 ▶
        </button>
      </div>

      {/* 9 态 Tab（不可增删） */}
      <div className="flex flex-wrap gap-1 mb-3">
        {STATE_ORDER.map((s) => (
          <button
            key={s}
            className={`px-2.5 py-1 rounded text-xs ${
              s === current
                ? 'bg-accent text-white'
                : 'bg-panelLight text-gray-300 hover:bg-gray-700'
            }`}
            onClick={() => setCurrent(s)}
          >
            {STATE_LABELS[s]}
          </button>
        ))}
      </div>

      <div className="bg-panelLight/40 rounded-lg p-3 border border-gray-700">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium">
            当前态：{STATE_LABELS[current]}{' '}
            <span className="text-gray-500 text-xs">({current})</span>
          </span>
          <span className="text-xs text-gray-400">
            帧数：{frames.length} / {MAX_FRAMES_PER_STATE}
          </span>
        </div>

        {importError && (
          <div className="mb-2 text-xs text-red-400 bg-red-900/30 border border-red-700 rounded px-2 py-1">
            {importError}
          </div>
        )}

        {frames.length > 8 && (
          <div className="mb-2 text-xs text-yellow-400 bg-yellow-900/20 border border-yellow-700 rounded px-2 py-1">
            当前态 {frames.length} 帧：渲染将完整顺滑播放。导出为 Codex 兼容格式时会降采样到 8 帧。
          </div>
        )}
        {frames.length > MAX_FRAMES_PER_STATE - 8 && (
          <div className="mb-2 text-xs text-orange-400 bg-orange-900/20 border border-orange-700 rounded px-2 py-1">
            已接近单态帧数上限（{MAX_FRAMES_PER_STATE}），继续增加可能显著增大精灵图。
          </div>
        )}

        <UploadControls
          state={current}
          onImport={handleImport}
          onImportMp4={handleImportMp4}
          onImportZip={onImportZip}
          onError={setImportError}
          progress={progress}
        />
        <FrameGrid
          frames={frames}
          onDelete={handleDelete}
          onReplace={handleReplace}
          petId={petId}
          state={current}
          isPlaceholder={meta.isPlaceholder ?? false}
          loadIdleFrames={loadIdleFrames}
        />
        <PreviewPanel
          frames={frames}
          fps={fps}
          petId={petId}
          state={current}
          isPlaceholder={meta.isPlaceholder ?? false}
          loadIdleFrames={loadIdleFrames}
        />
      </div>
    </main>
  );
}
