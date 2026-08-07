/**
 * AssetPipeline —— 编排素材导入与 pet.json 生成。
 *
 *  - importAsset：按输入类型路由到 normalize / gifDecoder / videoExtractor，归一化后写入 PetDB
 *  - buildPetConfig：由宠物元数据 + 每态帧生成 pet.json 结构（PetConfig）
 *
 * 共享知识：状态集不可增删；frameCount 限制不超过 MAX_FRAMES_PER_STATE(64)（COLS 仅固定列宽 8）。
 */
import {
  COLS,
  FRAME_H,
  FRAME_W,
  SCHEMA_VERSION,
  SHEET_W,
  STATE_ORDER,
} from '../constants/pet';
import type { PetState } from '../constants/pet';
import type { AssetInput, Frame, PetConfig, PetMeta, StateMapping } from '../types';
import { db } from '../storage/db';
import * as normalize from './normalize';
import { decodeGif } from './gifDecoder';
import { extractVideoFrames } from './videoExtractor';
import { computeStateLayout } from './sheetLayout';

/**
 * 由宠物元数据 + 每态帧生成 PetConfig。
 * @param lookFrames 可选，16 向 look 转头帧。提供且长度 >= 16 时，总行数 +2（rows/height 同步）。
 */
export function buildPetConfig(
  meta: PetMeta,
  perStateFrames: Map<PetState, Frame[]>,
  lookFrames?: Frame[],
): PetConfig {
  const { layout, totalRows } = computeStateLayout(perStateFrames);
  const hasLook = !!lookFrames && lookFrames.length >= 16;
  const finalRows = totalRows + (hasLook ? 2 : 0);
  const states = {} as Record<PetState, StateMapping>;
  for (const state of STATE_ORDER) {
    const entry = layout[state];
    states[state] = {
      startRow: entry.startRow,
      frameCount: entry.frameCount,
      fps: meta.defaultFps,
    };
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    id: meta.id,
    name: meta.name,
    description: meta.description,
    spriteSheet: {
      file: 'spritesheet.webp',
      width: SHEET_W,
      height: finalRows * FRAME_H,
      frameWidth: FRAME_W,
      frameHeight: FRAME_H,
      columns: COLS,
      rows: finalRows,
    },
    states,
    defaultFps: meta.defaultFps,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
  };
}

/** 素材管线编排器。 */
export class AssetPipeline {
  /**
   * 导入素材并归一化、写入存储。
   * @param petId 目标宠物 id
   * @param input 素材输入（联合类型）
   * @param onProgress 逐帧进度回调（mp4 抽帧使用，其余输入无需）
   * @returns 归一化后的帧（已写入存储）
   */
  async importAsset(
    petId: string,
    input: AssetInput,
    onProgress?: (done: number, total: number) => void,
  ): Promise<Frame[]> {
    let frames: Frame[];
    switch (input.kind) {
      case 'png-sequence':
        frames = await normalize.normalizePngSequence(input.files, input.state);
        break;
      case 'strip':
        frames = await normalize.normalizeStrip(input.file, input.frames, input.state);
        break;
      case 'gif': {
        const raw = await decodeGif(input.file);
        frames = await normalize.normalizeRawFrames(raw, input.state);
        break;
      }
      // ↓↓↓ 增量 v1.1：MP4 视频抽帧（唯一新增分支）↓↓↓
      case 'mp4': {
        const canvases = await extractVideoFrames(
          input.file,
          {
            frames: input.options?.frames,
            mode: input.options?.mode,
            start: input.options?.start,
            end: input.options?.end,
            // P2：透传注入的 VideoFrameProvider（缺省 undefined → 走默认 DomVideoProvider）
            provider: input.options?.provider,
          },
          onProgress,
        );
        // 复用 v1 既有归一化：原尺寸 canvas → cover 缩放 + 居中裁剪到 192×208
        frames = await normalize.normalizeRawFrames(canvases, input.state);
        break;
      }
      // ↑↑↑ 增量 v1.1：MP4 视频抽帧（唯一新增分支）↑↑↑
      default:
        frames = [];
        break;
    }
    if (frames.length > 0) {
      await db.saveFrames(petId, input.state, frames);
    }
    return frames;
  }
}

/** 全局单例。 */
export const assetPipeline = new AssetPipeline();
