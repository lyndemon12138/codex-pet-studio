/**
 * placeholder —— 程序化生成极简占位宠物（9 态 × 8 帧，开箱即跑）。
 *
 * 用原生 Canvas 2D 绘制一只简单生物，按状态参数化动画（位移 / 形变 / 装饰），
 * 首次运行时写入 IndexedDB，保证面板与浮层无需上传即可预览。
 * 用户后续可上传素材逐态替换。
 */
import {
  DEFAULT_FPS,
  FRAME_H,
  FRAME_W,
  makePetId,
  SCHEMA_VERSION,
  STATE_ORDER,
} from '../constants/pet';
import type { PetState } from '../constants/pet';
import type { Frame, PetMeta } from '../types';
import { db } from '../storage/db';
import { canvasToBlob } from '../utils/canvas';

/** 每态帧数。 */
const PLACEHOLDER_FRAMES = 8;

/** 每态主题色。 */
const STATE_COLORS: Record<PetState, string> = {
  idle: '#7c6cff',
  'running-right': '#4cc9f0',
  'running-left': '#4895ef',
  waving: '#ffd166',
  jumping: '#06d6a0',
  failed: '#ef476f',
  waiting: '#118ab2',
  running: '#f77f00',
  review: '#8338ec',
};

/** 圆角矩形路径。 */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 绘制状态专属装饰。 */
function drawAccent(
  ctx: CanvasRenderingContext2D,
  state: PetState,
  t: number,
): void {
  ctx.lineWidth = 4;
  switch (state) {
    case 'waving': {
      ctx.strokeStyle = '#ffd166';
      const swing = Math.sin(t * Math.PI * 2) * 0.6 - 0.3;
      ctx.beginPath();
      ctx.moveTo(30, -70);
      ctx.lineTo(48, -70 + Math.sin(swing) * 20);
      ctx.stroke();
      break;
    }
    case 'failed': {
      ctx.strokeStyle = '#ef476f';
      ctx.beginPath();
      ctx.moveTo(-16, -100);
      ctx.lineTo(16, -68);
      ctx.moveTo(16, -100);
      ctx.lineTo(-16, -68);
      ctx.stroke();
      break;
    }
    case 'waiting': {
      ctx.strokeStyle = '#caf0f8';
      ctx.beginPath();
      ctx.arc(0, -98, 12, 0, Math.PI * 2);
      ctx.stroke();
      const ha = t * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, -98);
      ctx.lineTo(0, -90);
      ctx.moveTo(0, -98);
      ctx.lineTo(Math.sin(ha) * 8, -98);
      ctx.stroke();
      break;
    }
    case 'review': {
      ctx.strokeStyle = '#c77dff';
      ctx.beginPath();
      ctx.arc(22, -82, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(30, -74);
      ctx.lineTo(42, -62);
      ctx.stroke();
      break;
    }
    case 'jumping': {
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-30 + i * 12, 12);
        ctx.lineTo(-26 + i * 12, -6);
        ctx.stroke();
      }
      break;
    }
    case 'running':
    case 'running-right':
    case 'running-left': {
      ctx.strokeStyle = '#073b4c';
      const leg = Math.sin(t * Math.PI * 8) * 10;
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.lineTo(-10 + leg, 22);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(10, 4);
      ctx.lineTo(10 - leg, 22);
      ctx.stroke();
      break;
    }
    default:
      break;
  }
}

/** 绘制一只简单生物到 ctx（画布 192×208）。 */
function drawCreature(
  ctx: CanvasRenderingContext2D,
  state: PetState,
  t: number,
): void {
  ctx.clearRect(0, 0, FRAME_W, FRAME_H);
  const cx = FRAME_W / 2;
  const groundY = FRAME_H - 24;
  const color = STATE_COLORS[state];

  let xOff = 0;
  let yOff = 0;
  let rot = 0;
  let squash = 1;

  switch (state) {
    case 'idle':
      yOff = Math.sin(t * Math.PI * 2) * 5;
      break;
    case 'running-right':
      xOff = Math.sin(t * Math.PI * 4) * 8;
      squash = 1 + Math.sin(t * Math.PI * 8) * 0.06;
      break;
    case 'running-left':
      xOff = -Math.sin(t * Math.PI * 4) * 8;
      squash = 1 + Math.sin(t * Math.PI * 8) * 0.06;
      break;
    case 'waving':
      yOff = Math.sin(t * Math.PI * 2) * 3;
      rot = Math.sin(t * Math.PI * 2) * 0.15;
      break;
    case 'jumping':
      yOff = -Math.abs(Math.sin(t * Math.PI * 2)) * 32;
      break;
    case 'failed':
      xOff = Math.sin(t * Math.PI * 8) * 4;
      rot = Math.sin(t * Math.PI * 4) * 0.1;
      break;
    case 'waiting':
      rot = Math.sin(t * Math.PI) * 0.05;
      break;
    case 'running':
      xOff = Math.sin(t * Math.PI * 6) * 6;
      break;
    case 'review':
      yOff = Math.sin(t * Math.PI * 2) * 2;
      break;
    default:
      break;
  }

  ctx.save();
  ctx.translate(cx + xOff, groundY + yOff);
  ctx.rotate(rot);
  ctx.scale(1, squash);

  // 身体
  const bw = 70;
  const bh = 84;
  ctx.fillStyle = color;
  roundRect(ctx, -bw / 2, -bh, bw, bh, 22);
  ctx.fill();

  // 脸
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  roundRect(ctx, -bw / 2 + 12, -bh + 18, bw - 24, 34, 12);
  ctx.fill();

  // 眼睛
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(-14, -bh + 34, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(14, -bh + 34, 5, 0, Math.PI * 2);
  ctx.fill();

  // 状态专属装饰
  drawAccent(ctx, state, t);
  ctx.restore();
}

/**
 * 生成并持久化占位宠物。返回已写入存储的 PetMeta。
 * 首次运行（无宠物时）由 usePets 调用。
 */
export async function generatePlaceholderPet(): Promise<PetMeta> {
  const frames = new Map<PetState, Frame[]>();
  for (const state of STATE_ORDER) {
    const arr: Frame[] = [];
    for (let f = 0; f < PLACEHOLDER_FRAMES; f++) {
      const t = f / PLACEHOLDER_FRAMES;
      const canvas = document.createElement('canvas');
      canvas.width = FRAME_W;
      canvas.height = FRAME_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建占位帧画布');
      drawCreature(ctx, state, t);
      let blob = await canvasToBlob(canvas, 'image/webp');
      if (!blob) blob = await canvasToBlob(canvas, 'image/png');
      if (!blob) throw new Error('占位帧生成失败');
      arr.push({ width: FRAME_W, height: FRAME_H, blob });
    }
    frames.set(state, arr);
  }

  const id = makePetId('占位宠物');
  const ts = new Date().toISOString();
  const meta: PetMeta = {
    id,
    name: '占位宠物',
    description: '内置程序化生成的占位宠物（开箱即跑，可逐态替换）',
    schemaVersion: SCHEMA_VERSION,
    defaultFps: DEFAULT_FPS,
    createdAt: ts,
    updatedAt: ts,
    /** 占位宠物整体打标，供编辑区角标 / 边框区分。 */
    isPlaceholder: true,
  };
  await db.putPet(meta);
  for (const state of STATE_ORDER) {
    await db.saveFrames(id, state, frames.get(state) ?? []);
  }
  return meta;
}
