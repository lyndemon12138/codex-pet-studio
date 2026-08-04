# Codex Pet Studio v1.3 增量架构设计 —— 浮层位置记忆 + 导入提示 Toast

> 作者：Bob（Architect）｜基于 Alice(PM) 的 `PRD_incremental_v1.3_overlay_persist.md` 与现有代码事实
> 范围：仅做**增量**架构设计与任务分解，不含实现代码。技术栈沿用 React + TypeScript + Vite + Tailwind。
> 本期目标：在 v1.3「桌面多宠物同屏」（`overlays: OverlayInstance[]`）之上，新增 ① 浮层位置记忆（P0）、②-b 导入提示换应用内 Toast（P1）。**无新增第三方依赖**（延续 v1.3 零依赖原则）。
> 配套文档：`docs/system_design.md`（v1.3 基线架构）、`docs/sequence-diagram.mermaid`、`docs/class-diagram.mermaid`。

---

## Part A：系统设计

### 1. 实现方案 + 框架选型

**核心难点**

1. **位置记忆落盘点**：拖拽高频（`mousemove`），若每次都写持久层会抖。决策已定——**仅在 `mouseup`（拖拽结束）写一次**，无需 debounce；集合变更（append/remove/collapse）即时写。
2. **实例坐标的「真相源」**：`PetOverlay` 本地 `pos` 是拖拽时的唯一真相，但落盘需的是「当前实际坐标」，而 `OverlayInstance.initialPos` 仅是创建时一次性初值。需在三处把「实际 pos」回填到持久层：
   - 拖拽结束（mouseup → `onPersistPos(instanceId, pos)`）；
   - 集合变更（append 用传入 pos / remove 剔除 / collapse 置空）。
3. **启动恢复顺序**：App 启动须**同步**读取 localStorage（启动即恢复、不闪），逐条校验 `petId` 是否仍存于 IndexedDB（`getPet`），已删则跳过；非空则逐条 `appendOverlay(petId, rememberedPos)`，空则不渲染。
4. **Toast 层级与归属**：Toast 属于 App/面板层 UI，必须**不进入浮层 root**（`pet-overlay-root` 有点击穿透与置顶），层级高于面板、低于 `ImportPreviewModal`（其 `z-50`），以免干扰浮层拖拽/穿透。
5. **替换 3 处 alert**：经 PM 实测，真正的 `window.alert` 在 **`src/App.tsx`** 导入流程（`handleImportZip` catch ~L104、`confirmImport` 成功 ~L123、`confirmImport` catch ~L131），**不在 `src/assets/petImporter.ts`**（`petImporter.ts` 实际无 `window.alert`）。改造目标即 `App.tsx` 这三处。

**框架与库选型**

| 项 | 选型 | 理由 |
|---|---|---|
| UI 框架 | React 18 + TypeScript（沿用） | 现状即此，零迁移成本 |
| 构建 | Vite（沿用） | 现状即此 |
| 样式 | Tailwind + 内联 style（沿用 `ImportPreviewModal` 风格） | Toast 复用现有 `fixed inset-0 bg-black/60` 之外的右上角 fixed 卡片风格 |
| 持久化 | **localStorage**（原生，`Storage` API） | 数据极小（整桌几 KB）、需**同步**读以便首屏即恢复、与现有 `codex-pet-active` 存储同机制；无需 IndexedDB 异步负担 |
| ID / 工具 | 原生 `crypto.randomUUID()`（带回退，沿用 `genInstanceId`） | 无需新依赖 |
| Toast | **自研极简组件**（Context + Provider + `useToast()`） | 零依赖、契合「不引第三方封装」基调、成功/错误两态 + 3s 自动消失 + 手动关闭 |

**架构模式（增量叠加）**

- 延续 v1.3「集合 + 受控浮层」模式；本期在 `useOverlays` 上叠加**持久化（persist）/ 恢复（restore）**职责。
- 新增纯函数模块 `src/utils/overlayLayout.ts` 封装 localStorage 读写（schema 版本字段 `v:1`），与 `overlay.ts` 解耦便于单测。
- 新增 `ToastProvider`（包裹 App 子树）+ `useToast()` hook，由 `App` 调用替换 3 处 alert。

**关键决策（已与主理人拍板，不再反问）**

| # | 决策 |
|---|---|
| 1 | 存储用 **localStorage**，key=`codex_pet_overlay_layout_v1`，数据极小、同步读、启动不闪。 |
| 2 | 本期**只记位置**（P0），**不记在播状态**（P2 暂不做）。 |
| 3 | 防抖 = **`mouseup` 落盘**，每次拖拽只写一次，不引 debounce。 |
| 4 | 同 pet 多实例以 `instanceId` 为 key，天然支持。 |
| 5 | Toast **自研极简组件、零依赖**，非阻断、3s 自动消失、可手动关闭。 |
| 6 | Toast 位置：**右上角**。 |
| 7 | **静默恢复**：启动读 localStorage，非空逐条恢复（带记忆 pos），空则不渲染；「收起全部」清空持久布局。 |

---

### 2. 文件列表（相对路径）

> 相对路径以 `codex_pet_studio/` 为基准（与 `docs/system_design.md` 一致）。

**新增**

- `src/utils/overlayLayout.ts`：localStorage 布局读写封装 —— `loadLayout() / saveLayout(items) / clearLayout()`，schema `{ v:1, items: OverlayLayoutItem[] }`，key 常量 `OVERLAY_LAYOUT_KEY = 'codex_pet_overlay_layout_v1'`，含 JSON 解析容错（损坏/缺字段回退空布局）。
- `src/components/Toast.tsx`：自研极简 Toast —— `ToastProvider` / `useToast()` / `ToastViewport`；右上角 fixed；成功(`success`)/错误(`error`)两态；3s 自动消失 + 手动关闭；纯样式（无需 portal，直接挂在 App 返回树顶层，不进入 `pet-overlay-root`）。
- 测试：`src/utils/overlayLayout.test.ts`、`src/components/Toast.test.tsx`、`src/hooks/useOverlays.persist.test.ts`、`src/App.incremental.test.tsx`（视测试分层可拆分；至少 3 个文件）。

**修改**

- `src/types/index.ts`：新增 `OverlayLayoutItem = { v:1; instanceId: string; petId: string; pos: Pos }` 与 `OverlayLayout = { v:1; items: OverlayLayoutItem[] }`；`OverlayInstance` **保持原样**（本期不向实例塞 `persistedPos`，落盘仅由 `useOverlays` 从 PetOverlay 回调收集）。
- `src/hooks/useOverlays.ts`：
  - 新增 `restoreLayout()`（读 localStorage → 过滤已删 petId → 逐条 `appendOverlay(petId, rememberedPos)`；空布局直接 no-op）；
  - 在 `appendOverlay(petId, pos?)` / `removeOverlay(instanceId)` / `collapseAll()` 后即时 `saveLayout(由当前 overlays 推导的 layout items)`；
  - 新增 `persistPos(instanceId, pos)`：更新内存集合该实例的「实际 pos」（仅用于落盘，不影响 `initialPos`）+ `saveLayout`；
  - 导出签名补充 `restoreLayout`、`persistPos`。
- `src/components/PetOverlay/PetOverlay.tsx`：
  - 新增 prop `onPersistPos?: (instanceId: string, pos: Pos) => void`；
  - 在 `onUp`（mouseup handler）内若 `dragging` 为真（刚结束一次拖拽）则调用 `onPersistPos(instanceId, pos)` —— 注意需读取「拖拽结束时的 pos」，避免闭包拿到旧值（用 ref 持有最新 pos，或在 `onUp` 中基于 `pos` state 的 trick：`onMove` 已 `setPos`，`onUp` 内再读一次 `pos` 用 `useEffect` 同步到 ref 取最新值）；
  - `×`/`onQuit` 关闭路径不变，由 `onClose(instanceId)` 透传到 `removeOverlay`（已即时落盘）。
- `src/App.tsx`：
  - 顶层用 `<ToastProvider>` 包裹（或维持 `ErrorBoundary > App`，在 `App` 内部返回树顶层放 `<ToastProvider>`；推荐 `WrappedApp` 改为 `ErrorBoundary > ToastProvider > App`）；
  - 用 `useToast()` 取 `toast`，替换 3 处 `window.alert` 为 `toast.success(...)` / `toast.error(...)`；
  - 启动调用 `restoreLayout()`（在 `pets.ready` 后、`return` 之前或之后均可，建议 `pets.ready` 后 `void restoreLayout()`，因需 `db.getPet` 校验）；
  - 渲染 `overlays.map(o => <PetOverlay ... onPersistPos={persistPos} />)` 透传 `persistPos`；
  - 顶部「⏬ 收起全部桌宠」已走 `collapseAll()` → 自动落盘空集合，无需额外改。
- `src/App.tsx`（内联 `ImportPreviewModal`）：其 `z-50` 保持不变；Toast 层级 (`z-[60]` 或 `z-[40]` 低于 50) 由 `Toast.tsx` 自定，确保「高于面板、低于 ImportPreviewModal」。

**不改动**：`src/engine/PetEngine.ts`、`src/hooks/usePetEngine.ts`、`src/assets/spriteComposer.ts`、`src/platform/bridge.ts`、`src/storage/db.ts`（仅被调用，新增 `getPet` 校验已存在）、`src/assets/petImporter.ts`（无 alert，不改）。

---

### 3. 数据结构与接口（类图 / Mermaid）

> 完整 Mermaid 另存于 `docs/class-diagram-incremental-persist.mermaid`，此处内联以便单文档阅读。

```mermaid
classDiagram
    class OverlayLayoutItem {
        +v: 1
        +instanceId: string
        +petId: string
        +pos: Pos
    }
    class OverlayLayout {
        +v: 1
        +items: OverlayLayoutItem[]
    }
    class Pos {
        +x: number
        +y: number
    }
    class OverlayInstance {
        +instanceId: string
        +petId: string
        +meta: PetMeta
        +frames: Map~PetState, Frame[]~
        +initialPos: Pos
    }
    class useOverlays {
        +overlays: OverlayInstance[]
        +excludePetIds: string[]
        +appendOverlay(petId: string, pos?: Pos): Promise~void~
        +removeOverlay(instanceId: string): void
        +collapseAll(): void
        +restoreLayout(pets: UsePetsResult): Promise~void~
        +persistPos(instanceId: string, pos: Pos): void
        -saveLayoutNow(): void
    }
    class overlayLayout {
        <<utils module>>
        +OVERLAY_LAYOUT_KEY: string
        +loadLayout(): OverlayLayout
        +saveLayout(items: OverlayLayoutItem[]): void
        +clearLayout(): void
    }
    class PetOverlay {
        +instance: OverlayInstance
        +onClose: (instanceId: string) => void
        +onPersistPos: (instanceId: string, pos: Pos) => void
        -pos: Pos
        +onMouseUp(): void
    }
    class ToastProvider {
        +children: ReactNode
        +toast: ToastApi
    }
    class ToastApi {
        +success(msg: string): void
        +error(msg: string): void
    }
    class App {
        +restoreLayout(): void
        +handleImportZip(): void
        +confirmImport(): void
        +renderToasts(): void
    }
    class DB {
        +getPet(id): Promise~PetMeta | undefined~
        +loadAllFrames(petId): Promise~Map~
    }

    OverlayLayout "1" *-- "0..*" OverlayLayoutItem : items
    OverlayLayoutItem --> Pos : pos
    overlayLayout ..> OverlayLayout : read/write(localStorage)
    useOverlays ..> overlayLayout : saveLayoutNow/loadLayout
    useOverlays ..> DB : getPet(校验 petId)
    useOverlays ..> OverlayInstance : holds
    App ..> useOverlays : restoreLayout/persistPos/append/remove/collapse
    App ..> PetOverlay : render(onPersistPos)
    App ..> ToastProvider : wraps + useToast
    PetOverlay ..> App : onPersistPos(instanceId, pos)
    ToastProvider ..> ToastApi : exposes useToast
    App ..> ToastApi : success/error(replace alert)
```

**关键契约说明**

- `OverlayLayoutItem`：`{ v:1, instanceId, petId, pos }`，**仅存轻量元数据，不存帧 blob**（帧恢复时按 `petId` 从 IndexedDB 重载）。`v:1` 为 schema 版本，便于 P2 演进时识别。
- `useOverlays` 新增两方法：
  - `restoreLayout(pets: UsePetsResult): Promise<void>` —— 启动期调用；读 `loadLayout()`，对每条 `item` 用 `pets.pets`（或 `db.getPet`）校验 `petId` 仍存在，存在则 `await appendOverlay(item.petId, item.pos)`，已删则跳过；空布局直接 no-op。
  - `persistPos(instanceId, pos): void` —— 拖拽落盘入口；更新内存集合该实例的「实际 pos」（仅作落盘快照，不回写 `initialPos`），随即 `saveLayoutNow()`。
- `PetOverlay` 新增 prop `onPersistPos?: (instanceId, pos) => void`；在 `onUp`（mouseup）且本次确有拖拽（`dragging.current` 为真）时调用，携带**最新 pos**。
- `ToastProvider` 暴露 `useToast()` 返回 `ToastApi = { success(msg), error(msg) }`；`App` 用其替换 3 处 `window.alert`。
- **落盘数据从 `overlays` 推导**：`saveLayoutNow()` 遍历 `overlays`，对每条取 `(instanceId, petId, pos | initialPos)` —— 其中 `pos` 是「已落盘的最新实际坐标」，故 `useOverlays` 内部需持有一个 `Map<instanceId, Pos>` 或扩展 `OverlayInstance` 临时字段存放「当前实际坐标」。为避免污染 `OverlayInstance` 契约，建议 `useOverlays` 内部用 `useRef<Map<string, Pos>>` 维护「instanceId → 实际 pos」，初始以 `initialPos` 填充，拖拽时由 `persistPos` 更新。

---

### 4. 程序调用流程（时序图 / Mermaid）

> 完整 Mermaid 另存于 `docs/sequence-diagram-incremental-persist.mermaid`，此处内联。

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant App
    participant Hook as useOverlays
    participant Layout as overlayLayout(util)
    participant LS as localStorage
    participant DB as storage/db
    participant Overlay as PetOverlay(inst)
    participant Toast as Toast/useToast

    Note over App: 启动 / 首屏（pets.ready 后）
    App->>Hook: restoreLayout(pets)
    Hook->>Layout: loadLayout()
    Layout->>LS: getItem(OVERLAY_LAYOUT_KEY)
    LS-->>Layout: JSON 或 null
    Layout-->>Hook: OverlayLayout(items) 或 {v:1,items:[]}
    alt 空布局
        Hook-->>App: no-op（桌面为空，同 v1.3）
    else 非空
        loop 每条 item
            Hook->>DB: getPet(item.petId) 校验
            DB-->>Hook: PetMeta | undefined
            alt petId 仍存在
                Hook->>Hook: appendOverlay(item.petId, item.pos)
                Hook->>DB: loadAllFrames(petId)
                DB-->>Hook: frames
                Hook->>App: setOverlays(...) 逐条重建
                Hook->>Layout: saveLayoutNow()  （append 后即时落盘，保持幂等）
            else petId 已删
                Hook-->>Hook: 跳过该条，不报错
            end
        end
    end

    Note over User,Overlay: 拖拽浮层（仅本地 pos，直到 mouseup 才落盘）
    User->>Overlay: mousedown + mousemove
    Overlay->>Overlay: setPos(local)  ← 不写库
    User->>Overlay: mouseup
    Overlay->>App: onPersistPos(instanceId, latestPos)
    App->>Hook: persistPos(instanceId, latestPos)
    Hook->>Hook: 更新 instanceId→pos 快照
    Hook->>Layout: saveLayoutNow()
    Layout->>LS: setItem(OVERLAY_LAYOUT_KEY, JSON)
    Note over LS: 本次拖拽仅写一次

    Note over User,App: 集合变更（收起全部）
    User->>App: 点击「⏬ 收起全部桌宠」
    App->>Hook: collapseAll()
    Hook->>App: setOverlays([])
    Hook->>Layout: saveLayoutNow()  → items=[]
    Layout->>LS: setItem(..., {v:1, items:[]})
    Note over LS: 持久布局置空，重开为空

    Note over User,Toast: 导入流程（替换 window.alert）
    User->>App: handleImportZip(file) 解析失败
    App->>Toast: toast.error('宠物包导入失败...')
    Toast-->>User: 右上角红 toast，3s 自动消失
    User->>App: confirmImport() 成功
    App->>Toast: toast.success('已成功导入宠物「X」...')
    Toast-->>User: 右上角绿 toast
    App->>App: confirmImport() 写入失败
    App->>Toast: toast.error('写入数据库失败，请重试')
    Toast-->>User: 右上角红 toast
```

---

### 5. 待明确事项（UNCLEAR）

1. **`pos` 快照存储位置**：`useOverlays` 内部用 `useRef<Map<instanceId, Pos>>` 维护「实际坐标」与 `overlays` 并行（推荐，零契约污染）；还是给 `OverlayInstance` 加可选 `persistedPos?` 字段。已倾向前者，待工程师实现时确认命名。
2. **`restoreLayout` 的 petId 校验入口**：用 `pets.pets`（usePets 内存列表，已 `refresh`）还是直接 `db.getPet(item.petId)`。因 `restoreLayout` 在 `pets.ready` 后调用，`pets.pets` 已加载，优先用 `pets.pets.find` 校验（同步、零异步），仅当列表不含该 id 再回退 `db.getPet`。最终以「内存列表为准 + 可选 db 兜底」实现。
3. **jsdom 下 localStorage mock**：vitest 默认 jsdom 已提供 `localStorage` 实现；但需确认 `vitest.setup.ts` 是否在每个用例前 `localStorage.clear()`，避免用例间串扰。若无，需在 `overlayLayout.test.ts` 内 `beforeEach` 清理。
4. **防抖是否需 debounce**：已拍板为「纯 `mouseup` 落盘、零 debounce」。实现时**不要**引入 `setTimeout`/lodash debounce，保持每次拖拽一次写。
5. **`onPersistPos` 闭包陷阱**：`onUp` 内读 `pos` 可能为旧值（React state 异步性）。实现须用 `posRef`（在 `useEffect` 或 `onMove` 中同步最新 `pos`）保证 `onPersistPos` 拿到拖拽结束坐标。此为已知实现坑，已在契约注明。
6. **Toast 自动消失时长**：主理人定 3s；`Toast.tsx` 内以常量 `TOAST_DURATION_MS = 3000` 暴露，便于后续配置。
7. **z-index 冲突**：`ImportPreviewModal` 用 `z-50`；Toast 用 `z-[60]`（高于面板、高于 50 以覆盖模态之上的角标？）——按 PRD「低于 ImportPreviewModal」应为 `z-[40]`。但最终以「Toast 不进入浮层 root、不干扰浮层」为准，`z` 值取 `z-40`（高于面板内容 `z-0`、低于模态 `z-50`）即可满足「层级高于面板、低于模态」。

---

## Part B：任务分解

### 6. 依赖包列表

**本期无新增第三方依赖。**

- 运行时沿用：`react@^18.2.0`、`react-dom@^18.2.0`、`jszip`、`gifuct-js`、`idb`（如有，沿用）。
- 开发/构建沿用：`vite`、`@vitejs/plugin-react`、`typescript`、`tailwindcss`、`vitest`、`jsdom`、`fake-indexeddb`（既有，恢复校验 `getPet` 测试用）。
- 持久化用原生 `localStorage`（Web Storage API）；ID 用原生 `crypto.randomUUID()`；Toast 自研零依赖。

```
# 本期不需要安装任何新包
```

---

### 7. 任务列表（有序、含依赖、按实现顺序）

> 规则：≤5 个任务、每任务 ≥3 个相关文件、按功能模块分组；第一个任务为基础设施/工具基础。优先级 P0=必须、P1=应该。

#### T1 —— 布局持久化工具 + 类型契约（P0，无依赖）

- **目标**：定义 `OverlayLayout` / `OverlayLayoutItem` 类型，提供 localStorage 布局读写封装（`loadLayout/saveLayout/clearLayout`），含 JSON 容错与 schema 版本 `v:1`；`useOverlays` 增加 `restoreLayout` / `persistPos` 与落盘调用点（含 `useRef` 维护实际 pos 快照）。
- **源文件**：
  - `src/utils/overlayLayout.ts`（**新增**：`OVERLAY_LAYOUT_KEY`、`loadLayout`、`saveLayout`、`clearLayout`）
  - `src/types/index.ts`（**修改**：新增 `OverlayLayoutItem` / `OverlayLayout`）
  - `src/hooks/useOverlays.ts`（**修改**：`restoreLayout` / `persistPos` / `saveLayoutNow`、append/remove/collapse 后落盘、内部 `posRef`）
- **依赖**：无
- **优先级**：P0

#### T2 —— App 启动恢复 + 导入 Toast 替换（P0+P1，依赖 T1）

- **目标**：`App` 顶层包裹 `ToastProvider` 并用 `useToast()` 替换 3 处 `window.alert`（解析失败/成功/写入失败）；`pets.ready` 后调用 `restoreLayout()`；`overlays.map` 透传 `onPersistPos={persistPos}`。
- **源文件**：
  - `src/App.tsx`（**修改**：`ToastProvider` 包裹、`useToast` 替换 3 处 alert、启动 `restoreLayout`、透传 `onPersistPos`；内联 `ImportPreviewModal` 不变）
  - `src/components/Toast.tsx`（**新增**：`ToastProvider` / `useToast` / `ToastViewport` / 两态 / 3s 自动消失 / 手动关闭 / 右上角 `z-40`）
  - `src/App.incremental.test.tsx`（**新增**：启动恢复断言 + 3 处 toast 替换断言）
- **依赖**：T1
- **优先级**：P0（恢复）+ P1（toast）

#### T3 —— PetOverlay 拖拽落盘（P0，依赖 T1）

- **目标**：`PetOverlay` 新增 `onPersistPos` prop；在 mouseup 且确有拖拽时调用，携带**最新 pos**（用 `posRef` 规避闭包旧值）；`×`/退出路径经 `onClose` 触发 `removeOverlay`（已即时落盘）。
- **源文件**：
  - `src/components/PetOverlay/PetOverlay.tsx`（**修改**：`onPersistPos` prop、`posRef`、`onUp` 内落盘调用）
  - `src/hooks/useOverlays.ts`（复用 T1 的 `persistPos`，接口已定义）
  - `src/components/PetOverlay/PetOverlay.persist.test.tsx`（**新增**：模拟 mousedown/move/mouseup，断言 `onPersistPos` 被调用且坐标为最新）
- **依赖**：T1
- **优先级**：P0

#### T4 —— 联调与回归测试（P0，依赖 T1+T2+T3）

- **目标**：保证现有 182 用例不回归，并新增增量关键路径单测（布局读写容错、恢复跳过已删 petId、收起全部清空、Toast 两态/自动消失、三处替换）。
- **源文件**：
  - `src/utils/overlayLayout.test.ts`（**新增**：`saveLayout`/`loadLayout` 往返、损坏 JSON 容错、`clearLayout`）
  - `src/hooks/useOverlays.persist.test.ts`（**新增**：append→save、remove→剔除、collapse→空、restore 跳过已删 petId）
  - `src/components/Toast.test.tsx`（**新增**：success/error 渲染、3s 消失、手动关闭）
- **依赖**：T1, T2, T3
- **优先级**：P0（回归必须）

> ⚠️ 任务数上限 5，本增量拆为 T1–T4 共 4 个任务（均 ≥3 文件、按模块分组、T1 为基础设施），符合要求。T2 可并行于 T3（均仅依赖 T1），T4 收口。

---

### 8. 共享知识（跨文件约定）

- **localStorage key**：`codex_pet_overlay_layout_v1`（常量 `OVERLAY_LAYOUT_KEY`，定义于 `src/utils/overlayLayout.ts`）。
- **schema 版本字段**：布局 JSON 顶层与每条 item 均带 `v: 1`；读取时校验 `v`，不符或解析失败一律回退 `{ v:1, items: [] }`（空布局 = 桌面为空，等同首次升级）。
- **落盘以 `instanceId` 为 key**：每条 `OverlayLayoutItem = { v:1, instanceId, petId, pos }`；同 pet 多实例因 `instanceId` 不同天然各自记忆。
- **不存帧 blob**：仅存 `instanceId/petId/pos`；恢复时按 `petId` 从 IndexedDB（`loadAllFrames`）重载帧，与 `v1.3` 创建路径一致。
- **落盘点**：① 拖拽结束 `mouseup`（每次拖拽仅一次，无 debounce）；② append/remove/collapse 即时。禁止在 `mousemove` 写库。
- **恢复语义**：启动静默恢复；非空逐条重建（带记忆 pos），已删 petId 跳过不报错；空则不渲染。「收起全部」=`collapseAll()` → 持久布局置空（`items:[]`），重开为空。
- **Toast 归属**：挂在 App 返回树顶层（`ToastProvider`），**不进入 `pet-overlay-root`**（该 root 有点击穿透/置顶），层级 `z-40`（高于面板、低于 `ImportPreviewModal` 的 `z-50`）；右上角 fixed；成功绿/错误红；3s 自动消失、可手动关闭。
- **替换范围**：仅 `src/App.tsx` 三处 `window.alert`（L104 / L123 / L131），`src/assets/petImporter.ts` 无 alert 不改。
- **`posRef` 约定**：`PetOverlay` 用 `posRef` 始终持有最新 `pos`，确保 `onPersistPos` 在 mouseup 拿到拖拽结束坐标，规避 React state 闭包旧值。
- **升级兼容**：首次升级读到无布局（`getItem` 返回 null）→ 空布局 → 桌面为空（同 v1.3），无需迁移代码。

---

### 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T1["T1 布局工具 + 类型 + useOverlays 持久化 (P0)"]
    T2["T2 App 恢复 + Toast 替换 (P0/P1)"]
    T3["T3 PetOverlay 拖拽落盘 (P0)"]
    T4["T4 联调与回归测试 (P0)"]

    T1 --> T2
    T1 --> T3
    T2 --> T4
    T3 --> T4
```

> T2 / T3 可并行（均仅依赖 T1），T4 收口。T1 为基础设施（工具 + 类型 + 集合Hook 落盘）。
