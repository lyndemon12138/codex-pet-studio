/**
 * usePets —— 宠物存储读写的 React Hook。
 * 封装宠物列表 / 增删改 / 选当前 / 帧读写，并在首次运行时播种内置预设宠物（preset-pet.zip）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { Frame, PetMeta, PetState } from '../types';
import { DEFAULT_FPS, makePetId, SCHEMA_VERSION } from '../constants/pet';
import { db } from '../storage/db';
import { invalidatePet } from '../utils/objectUrlCache';
import { importPetZipDetailed, saveImportedPet } from '../assets/petImporter';
import presetPetZipUrl from '../assets/preset-pet.zip?url';

export interface UsePetsResult {
  /** 是否已初始化完毕 */
  ready: boolean;
  /** 宠物列表 */
  pets: PetMeta[];
  /** 当前选中宠物 id */
  activePetId: string | null;
  /** 当前选中宠物元数据（可能为 null） */
  activePet: PetMeta | null;
  /** 新增宠物（返回新宠物 id） */
  addPet: (name: string, description?: string) => Promise<string>;
  /** 删除宠物 */
  deletePet: (id: string) => Promise<void>;
  /** 更新宠物元数据（名称 / 描述 / 帧率） */
  updatePet: (
    id: string,
    patch: Partial<Pick<PetMeta, 'name' | 'description' | 'defaultFps'>>,
  ) => Promise<void>;
  /** 设置当前选中宠物 */
  setActive: (id: string) => void;
  /** 保存某态帧（覆盖） */
  saveStateFrames: (petId: string, state: PetState, frames: Frame[]) => Promise<void>;
  /** 读取某态帧 */
  loadStateFrames: (petId: string, state: PetState) => Promise<Frame[]>;
  /** 读取全部 9 态帧 */
  loadAllFrames: (petId: string) => Promise<Map<PetState, Frame[]>>;
  /** 刷新列表与当前选中 */
  refresh: () => Promise<void>;
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * 预设宠物播种守护：确保 import 只执行一次（避免 StrictMode 双调用导致重复写入）。
 */
let seedPresetPromise: Promise<unknown> | null = null;

/**
 * 导入内置预设宠物包（preset-pet.zip）并写入 IndexedDB。
 * 复用与「导入宠物包」完全相同的解析链路（importPetZipDetailed + saveImportedPet），
 * 因此预设宠物与用户手动上传的宠物包行为完全一致。
 */
async function seedPresetPet(): Promise<void> {
  if (seedPresetPromise) {
    await seedPresetPromise;
    return;
  }
  seedPresetPromise = (async () => {
    const resp = await fetch(presetPetZipUrl);
    if (!resp.ok) throw new Error(`预设宠物包加载失败 (HTTP ${resp.status})`);
    const blob = await resp.blob();
    const file = new File([blob], 'preset-pet.zip', { type: 'application/zip' });
    const imported = await importPetZipDetailed(file);
    await saveImportedPet(imported.config, imported.frames, imported.lookFrames);
  })().catch((e) => console.error('[usePets] 预设宠物播种失败', e));
  await seedPresetPromise;
}

export function usePets(): UsePetsResult {
  const [pets, setPets] = useState<PetMeta[]>([]);
  const [activePetId, setActivePetId] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean>(false);

  const refresh = useCallback(async () => {
    const list = await db.listPets();
    setPets(list);
    let active = db.getActivePet();
    if (active && !list.some((p) => p.id === active)) active = null;
    if (!active && list.length > 0) active = list[0].id;
    if (active) db.setActivePet(active);
    setActivePetId(active);
  }, []);

  // 初始化：清掉历史占位宠物 → 若空则播种内置预设宠物
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // 1) 删除历史遗留的占位宠物（标记 isPlaceholder 或名为「占位宠物」）
      const list = await db.listPets();
      for (const p of list) {
        if (p.isPlaceholder || p.name === '占位宠物') {
          invalidatePet(p.id);
          await db.deletePet(p.id);
        }
      }
      // 2) 若已无任何宠物，则导入内置预设宠物包作为默认宠物
      const remaining = await db.listPets();
      if (remaining.length === 0) {
        await seedPresetPet();
      }
      if (!cancelled) {
        await refresh();
        setReady(true);
      }
    })().catch((err) => {
      console.error('[usePets] 初始化失败', err);
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const addPet = useCallback(
    async (name: string, description?: string): Promise<string> => {
      const id = makePetId(name);
      const ts = nowIso();
      const meta: PetMeta = {
        id,
        name: name.trim() || '未命名宠物',
        description,
        schemaVersion: SCHEMA_VERSION,
        defaultFps: DEFAULT_FPS,
        createdAt: ts,
        updatedAt: ts,
      };
      await db.putPet(meta);
      await refresh();
      return id;
    },
    [refresh],
  );

  const deletePet = useCallback(
    async (id: string): Promise<void> => {
      await db.deletePet(id);
      // v1.4：整宠删除时回收其全部帧 object URL（缓存生命周期收口）。
      invalidatePet(id);
      // 若删除的是当前选中，重新选一个
      const list = await db.listPets();
      const current = db.getActivePet();
      if (current === id) {
        const next = list.length > 0 ? list[0].id : null;
        if (next) db.setActivePet(next);
        else localStorage.removeItem('codex-pet-active');
        setActivePetId(next);
      }
      await refresh();
    },
    [refresh],
  );

  const updatePet = useCallback(
    async (
      id: string,
      patch: Partial<Pick<PetMeta, 'name' | 'description' | 'defaultFps'>>,
    ): Promise<void> => {
      const meta = await db.getPet(id);
      if (!meta) return;
      const updated: PetMeta = {
        ...meta,
        ...patch,
        id: meta.id,
        updatedAt: nowIso(),
      };
      await db.putPet(updated);
      await refresh();
    },
    [refresh],
  );

  const setActive = useCallback((id: string) => {
    db.setActivePet(id);
    setActivePetId(id);
  }, []);

  const saveStateFrames = useCallback(
    (petId: string, state: PetState, frames: Frame[]): Promise<void> =>
      db.saveFrames(petId, state, frames),
    [],
  );

  const loadStateFrames = useCallback(
    (petId: string, state: PetState): Promise<Frame[]> =>
      db.getFrames(petId, state),
    [],
  );

  const loadAllFrames = useCallback(
    (petId: string): Promise<Map<PetState, Frame[]>> => db.loadFrames(petId),
    [],
  );

  const activePet = pets.find((p) => p.id === activePetId) ?? null;

  return {
    ready,
    pets,
    activePetId,
    activePet,
    addPet,
    deletePet,
    updatePet,
    setActive,
    saveStateFrames,
    loadStateFrames,
    loadAllFrames,
    refresh,
  };
}
