/**
 * PetDB —— 原生 IndexedDB 封装（不引第三方 ORM）。
 *
 * 存储结构：
 *  - `pets`   表：宠物元数据 PetMeta（keyPath: id）
 *  - `frames` 表：每态帧序列 FrameRecord（keyPath: [petId, state]）
 *  - 当前选中宠物：存于 localStorage（同步读写，仅为 UI 选择态）
 */
import type { Frame, PetMeta, PetState } from '../types';
import { STATE_ORDER } from '../constants/pet';

const DB_NAME = 'codex-pet-studio';
const DB_VERSION = 2;
const STORE_PETS = 'pets';
const STORE_FRAMES = 'frames';
const STORE_LOOKFRAMES = 'lookframes';
const ACTIVE_KEY = 'codex-pet-active';

/** look 转头帧记录（独立于 9 态帧存储，keyPath 为 petId）。 */
interface LookFrameRecord {
  petId: string;
  frames: Frame[];
}

/** 每态帧记录。 */
interface FrameRecord {
  petId: string;
  state: PetState;
  frames: Frame[];
}

class PetDB {
  private dbPromise: Promise<IDBDatabase> | null = null;

  /** 打开（并懒初始化）数据库。 */
  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_PETS)) {
          database.createObjectStore(STORE_PETS, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains(STORE_FRAMES)) {
          database.createObjectStore(STORE_FRAMES, {
            keyPath: ['petId', 'state'],
          });
        }
        if (!database.objectStoreNames.contains(STORE_LOOKFRAMES)) {
          database.createObjectStore(STORE_LOOKFRAMES, { keyPath: 'petId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }

  /** 在事务中执行一个请求并 Promise 化。 */
  private run<T>(
    store: string,
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    return this.open().then(
      (database) =>
        new Promise<T>((resolve, reject) => {
          const tx = database.transaction(store, mode);
          const req = fn(tx.objectStore(store));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        }),
    );
  }

  // ---- 宠物元数据 CRUD ----
  async putPet(meta: PetMeta): Promise<void> {
    await this.run(STORE_PETS, 'readwrite', (s) => s.put(meta));
  }

  async getPet(id: string): Promise<PetMeta | undefined> {
    return this.run<PetMeta | undefined>(STORE_PETS, 'readonly', (s) =>
      s.get(id),
    );
  }

  async listPets(): Promise<PetMeta[]> {
    const all = await this.run<PetMeta[]>(STORE_PETS, 'readonly', (s) =>
      s.getAll(),
    );
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async deletePet(id: string): Promise<void> {
    await this.run(STORE_PETS, 'readwrite', (s) => s.delete(id));
    // 删除该宠物所有帧记录（复合键 [petId, state] 范围删除）
    const range = IDBKeyRange.bound([id, ''], [id, '￿']);
    await this.run(STORE_FRAMES, 'readwrite', (s) => s.delete(range));
    // 删除该宠物的 look 转头帧记录
    await this.run(STORE_LOOKFRAMES, 'readwrite', (s) => s.delete(id));
  }

  // ---- 帧存储 ----
  async saveFrames(
    petId: string,
    state: PetState,
    frames: Frame[],
  ): Promise<void> {
    const rec: FrameRecord = { petId, state, frames };
    await this.run(STORE_FRAMES, 'readwrite', (s) => s.put(rec));
  }

  async getFrames(petId: string, state: PetState): Promise<Frame[]> {
    const rec = await this.run<FrameRecord | undefined>(
      STORE_FRAMES,
      'readonly',
      (s) => s.get([petId, state]),
    );
    return rec?.frames ?? [];
  }

  /** 加载某宠物全部 9 态帧，保证 STATE_ORDER 中每个键都存在（空态为 []）。 */
  async loadFrames(petId: string): Promise<Map<PetState, Frame[]>> {
    const all = await this.run<FrameRecord[]>(
      STORE_FRAMES,
      'readonly',
      (s) => s.getAll(IDBKeyRange.bound([petId, ''], [petId, '￿'])),
    );
    const map = new Map<PetState, Frame[]>();
    for (const r of all) map.set(r.state, r.frames);
    for (const state of STATE_ORDER) {
      if (!map.has(state)) map.set(state, []);
    }
    return map;
  }

  /** 保存某宠物的 16 向 look 转头帧（独立于 9 态帧，keyPath 为 petId）。 */
  async saveLookFrames(petId: string, frames: Frame[]): Promise<void> {
    const rec: LookFrameRecord = { petId, frames };
    await this.run(STORE_LOOKFRAMES, 'readwrite', (s) => s.put(rec));
  }

  /** 读取某宠物的 look 转头帧；无记录返回空数组。 */
  async getLookFrames(petId: string): Promise<Frame[]> {
    const rec = await this.run<LookFrameRecord | undefined>(
      STORE_LOOKFRAMES,
      'readonly',
      (s) => s.get(petId),
    );
    return rec?.frames ?? [];
  }

  // ---- 当前选中宠物（localStorage，同步）----
  setActivePet(id: string): void {
    localStorage.setItem(ACTIVE_KEY, id);
  }

  getActivePet(): string | null {
    return localStorage.getItem(ACTIVE_KEY);
  }
}

/** 全局单例。 */
export const db = new PetDB();
