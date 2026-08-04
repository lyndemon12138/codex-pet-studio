# 增量架构设计：Codex Pet Studio v1.4（首次引导 + 真实帧缩略图）

> 文档角色：架构师「高见远」｜语言：简体中文
> 关联文档：`docs/PRD_codex_pet_v14.md`（PM 许清楚）
> 基线：v1.3.1 物理快照 `codex_pet_studio_v1.3.1_snapshot`
> 范围：**仅增量**。所有未提及的 v1.3.1 能力（宠物 CRUD、9 态编辑、多格式上传、精灵图合成/导出、zip 导入、多宠物浮层、localStorage 位置记忆、自研 Toast）保持不变。

---

## Part A：系统设计

### 1. 实现方案 + 框架选型

**技术栈延续（零新增运行时依赖）**：Vite + React 18 + TypeScript + Tailwind CSS + IndexedDB，纯前端浏览器应用。本增量**不引入任何新依赖**（无 npm 新增包），不引入 Electron，不改动 9 态集合 / 单帧 `192×208` / 精灵图规范 / `pet.json` 结构 / `spriteComposer` 合成逻辑。

**两项增量的技术落点**：

#### A. 首次引导（Onboarding）
- **触发判定**：复用项目既有的 localStorage 同步读写模式（`src/storage/db.ts` 的 `setActivePet`/`getActivePet`）。新增独立 key `codex_pet_onboarded_v1`，不参与宠物数据；缺失即首启。
- **版本化**：key 带 `_v1` 后缀；v2 引导变更用 `codex_pet_onboarded_v2`，互不影响存量（OQ-7 已采纳 PRD 建议）。
- **浮层结构**：复用 `App.tsx` 中 `ImportPreviewModal` 的 `fixed inset-0 z-50` 遮罩 + 居中卡片结构，作为纯展示层，**不阻塞主面板生命周期**（不影响 `pets.ready` 后已渲染内容）。引导浮层为组件 `OnboardingModal`，由 `App` 以与 `ImportPreviewModal` 并列的条件渲染挂载。
- **触发时机**：`pets.ready` 之后、首屏渲染内判定；仅当 key 缺失时弹，看过/跳过后写 key，永不再自动弹（OQ-1/5 采纳建议：任一步「跳过」即写 key；无论有无宠物都触发）。
- **文案**：纯中文，术语对齐现有界面（`▶ 全局预览` / `＋ 再放一只` / `+ 新增宠物` / `上传 PNG序列/横条/GIF/MP4`）。

#### B. 真实帧缩略图（Real frame thumbnails）
- **未配置态 idle 兜底**（FR-TH-P0-01）：`FrameGrid` 中 `frames.length === 0` 的虚线占位框，改为渲染该宠物**真实 idle 帧**兜底缩略图网格 +「idle 兜底」角标。数据来源 `db.getFrames(petId,'idle')`（经 `loadStateFrames` prop 透传），语义与 `spriteComposer.ts` 空态回退 idle 一致。
- **占位/真实区分**（FR-TH-P1-01）：meta 级 `isPlaceholder` 旗标整体标记占位宠物（`PetMeta` 加字段，占位宠物播种时打 `true`；`usePets` 对存量占位宠物做一次迁移补标）。`FrameGrid` 每帧按旗标渲染角标/边框色区分。
- **性能基线**（FR-TH-P0-02 / P1-02）：缩略图一律取**已存 `Frame.blob`**，按需小尺寸（`h-20`），**不**重 `compose()` 整张精灵图、**不**主线程大量重解码。新增模块级 object URL 缓存 `objectUrlCache.ts`，按 `petId::state::index` 复用 URL，仅在帧变更（删/替换/导入）时按态失效、宠物删除时整宠失效、页面卸载时全清；**不在 9 态 Tab 切换时回收**（满足「仅 unmount 回收」）。
- **P2 全部 defer**：预生成小缩略图 blob、清晰度切换均不做（OQ-2 采纳建议：仅前端 object URL，零存储增量）。

**最小变更 / 可回退**：全部为「新增文件 + 局部修改既有文件」，无重构；若需回退，删除新增文件、撤销对 `App.tsx`/`FrameGrid.tsx`/`StateEditor.tsx`/`PreviewPanel.tsx`/`types/index.ts`/`placeholder.ts`/`usePets.ts` 的改动即可，IndexedDB 中多出的 `isPlaceholder` 字段为可选字段，旧代码读取时忽略即可（向后兼容）。

---

### 2. 文件列表（相对路径 + 职责）

#### 新增文件
| 文件 | 职责 |
| --- | --- |
| `src/components/Onboarding/OnboardingModal.tsx` | 引导浮层组件：4 步卡片轮播（导入 / 放桌宠 / 编辑状态 / 导出），进度点 + 上一步/下一步/开始使用 + 全程「跳过」；纯展示层，复用 `z-50` 遮罩；通过 `onClose` 回调通知 `App` 写 key 并关闭。 |
| `src/utils/onboarding.ts` | 引导 key 判定/写入工具：`ONBOARD_KEY='codex_pet_onboarded_v1'`、`hasOnboarded()`、`markOnboarded()`，含无 localStorage 容错（隐私模式视为已引导、不弹）。 |
| `src/utils/objectUrlCache.ts` | object URL 模块级缓存：`getFrameUrl(petId,state,index,blob)`、`invalidateState(petId,state)`、`invalidatePet(petId)`、`revokeAll()`。供 `FrameGrid`/`PreviewPanel` 复用 URL，避免 Tab 切换重复解码。 |
| `src/utils/__tests__/onboarding.test.ts` | 引导 key 判定/写入单测（含无 localStorage 容错）。 |
| `src/utils/__tests__/objectUrlCache.test.ts` | object URL 缓存复用/失效单测（用 spy 替身 `URL.createObjectURL`/`revokeObjectURL`）。 |
| `src/components/Panel/__tests__/FrameGrid.test.tsx` | `FrameGrid` 单测：未配置态 idle 兜底渲染 +「idle 兜底」角标；占位/真实角标与边框色。 |

#### 修改文件
| 文件 | 改动点 |
| --- | --- |
| `src/App.tsx` | ① 引入 `OnboardingModal` + `onboarding` 工具；② 新增 `showOnboarding` 状态，`pets.ready` 后一次性判定 `hasOnboarded()` 决定是否弹；③ 顶部动作栏新增「？帮助/引导」入口（重看，不影响 key 判定）；④ 与 `ImportPreviewModal` 并列条件渲染 `OnboardingModal`，`onClose` 内 `markOnboarded()`。 |
| `src/components/Panel/FrameGrid.tsx` | ① props 增 `petId`/`state`/`isPlaceholder`/`loadIdleFrames`；② `frames.length===0` 分支改渲染 idle 兜底缩略图网格 +「idle 兜底」角标（经 `loadIdleFrames` 取 idle 帧）；③ 已配置态每帧按 `isPlaceholder` 渲染角标（占位「示意」）/边框色；④ 缩略图 URL 走 `getFrameUrl` 复用缓存。 |
| `src/components/Panel/StateEditor.tsx` | ① 向 `FrameGrid` 透传 `petId`/`state={current}`/`isPlaceholder={meta.isPlaceholder ?? false}`/`loadIdleFrames={loadStateFrames}`；② 向 `PreviewPanel` 透传 `petId`/`state={current}`；③ 在 `handleDelete`/`handleReplace`/`handleImport`/`handleImportMp4` 保存后调用 `invalidateState(petId, current)` 使该态 URL 失效；④ `PreviewPanel` 未配置态同样回退 idle 动画预览。 |
| `src/components/Panel/PreviewPanel.tsx` | ① props 增 `petId`/`state`；② URL 改用 `getFrameUrl`（移除自身 `useMemo`+`revoke` 逻辑，生命周期交给缓存）；③ 未配置态（`frames.length===0`）回退播放 idle 帧动画预览（经 `loadIdleFrames` 透传不便，改为由 `StateEditor` 传 `idleFrames` 或复用 `loadStateFrames`）；④ 占位宠物时边框色提示。 |
| `src/types/index.ts` | `PetMeta` 接口增可选字段 `isPlaceholder?: boolean`（meta 级旗标，不参与导出必需字段）。 |
| `src/assets/placeholder.ts` | `generatePlaceholderPet()` 构造 `meta` 时加 `isPlaceholder: true` 并 `db.putPet(meta)`（IndexedDB 写入点）。 |
| `src/hooks/usePets.ts` | 首次运行初始化时，对**存量**「占位宠物」（按 `name==='占位宠物'` 且缺 `isPlaceholder`）做一次补标迁移（`putPet` 写 `isPlaceholder:true`），保证旧快照升级后角标也能显示。 |

> 注：`src/storage/db.ts` 无需改动——`putPet` 透存任意 `PetMeta` 对象，新增可选字段自动持久化；读取原样返回。

---

### 3. 数据结构与接口（classDiagram）

```mermaid
classDiagram
    %% ===== 数据模型 =====
    class PetMeta {
        +string id
        +string name
        +string|undefined description
        +string schemaVersion
        +number defaultFps
        +string createdAt
        +string updatedAt
        +boolean|undefined isPlaceholder
    }
    class Frame {
        +number width
        +number height
        +Blob blob
    }
    class PetDB {
        +putPet(meta) void
        +getPet(id) PetMeta|undefined
        +listPets() PetMeta[]
        +getFrames(petId, state) Frame[]
        +saveFrames(petId, state, frames) void
        +loadFrames(petId) Map~PetState,Frame[]~
    }

    %% ===== 引导（A 增量）=====
    class onboarding {
        <<utility>>
        +ONBOARD_KEY: string
        +hasOnboarded() boolean
        +markOnboarded() void
    }
    class OnboardingModal {
        +onClose: () => void
        -step: number
        +render() JSX
    }
    class App {
        -showOnboarding: boolean
        +render() JSX
    }

    %% ===== 缩略图（B 增量）=====
    class objectUrlCache {
        <<utility>>
        +getFrameUrl(petId, state, index, blob) string
        +invalidateState(petId, state) void
        +invalidatePet(petId) void
        +revokeAll() void
    }
    class StateEditor {
        +petId: string
        +meta: PetMeta
        +current: PetState
        +frames: Frame[]
        +loadStateFrames(petId, state) Promise~Frame[]~
        +handleDelete(i) void
        +handleReplace(i, file) void
    }
    class FrameGrid {
        +petId: string
        +state: PetState
        +frames: Frame[]
        +isPlaceholder: boolean
        +loadIdleFrames(petId) Promise~Frame[]~
        +onDelete(index) void
        +onReplace(index, file) void
    }
    class PreviewPanel {
        +petId: string
        +state: PetState
        +frames: Frame[]
        +fps: number
    }
    class placeholder {
        +generatePlaceholderPet() Promise~PetMeta~
    }
    class usePets {
        +ready: boolean
        +pets: PetMeta[]
        +seedPlaceholderIfEmpty() void
        +migrateIsPlaceholder() void
    }

    %% ===== 关系 =====
    PetMeta "1" *-- "0..*" Frame : 经 PetDB.frames 以 [petId,state] 存
    placeholder ..> PetMeta : 构造时设 isPlaceholder=true 并 putPet
    usePets ..> placeholder : 首次运行播种
    usePets ..> PetMeta : 迁移补标 isPlaceholder
    App ..> OnboardingModal : 条件渲染(z-50)
    App ..> onboarding : hasOnboarded / markOnboarded
    OnboardingModal ..> onboarding : 关闭时写 key
    StateEditor ..> FrameGrid : 渲染并透传 petId/state/isPlaceholder/loadIdleFrames
    StateEditor ..> PreviewPanel : 渲染并透传 petId/state
    FrameGrid ..> objectUrlCache : getFrameUrl 复用 URL
    FrameGrid ..> PetDB : loadIdleFrames→getFrames(petId,'idle')
    PreviewPanel ..> objectUrlCache : getFrameUrl 复用 URL
```

**关键接口/数据流说明**

- **`isPlaceholder` 落点（OQ-4 采纳方案②）**：meta 级旗标，加在 `PetMeta`（即 IndexedDB `pets` 记录）。写入点两处：① 新增占位宠物 `placeholder.ts:generatePlaceholderPet()` 构造 `meta` 时设 `isPlaceholder:true` 并经 `db.putPet` 落库；② 存量迁移 `usePets` 初始化时，对旧「占位宠物」补标后 `putPet`。读取点：`StateEditor` 经 `meta.isPlaceholder` → 透传 `FrameGrid`/`PreviewPanel`。该字段可选、不参与 `pet.json` 必需结构（导出时可剥离，见 §5 待明确）。
- **idle 兜底取帧数据流**：`FrameGrid` 在 `frames.length===0` 时，通过 prop `loadIdleFrames(petId)`（=`StateEditor` 的 `pets.loadStateFrames`）→ `db.getFrames(petId,'idle')` 取真实 idle 帧 → 经 `getFrameUrl(petId,'idle',i,blob)` 渲染，角标「idle 兜底」。若 idle 也为空，回退原虚线提示「该状态尚未配置帧」。
- **URL 缓存契约**：`getFrameUrl(petId,state,index,blob)` 以 `${petId}::${state}::${index}` 为键复用已有 URL（内容假定对该键稳定）；仅在 `invalidateState(petId,state)`（删/替换/导入某态后）或 `invalidatePet(petId)`（删宠）或 `revokeAll()`（卸载）时回收。Tab 切换（无编辑）不回收 → 满足「复用、仅 unmount 回收」。

---

### 4. 程序调用流程（sequenceDiagram）

#### ① 首启检测 → 弹引导 → 写 key
```mermaid
sequenceDiagram
    participant U as 用户
    participant App as App
    participant UP as usePets
    participant OB as onboarding
    participant OM as OnboardingModal

    App->>UP: 挂载(useEffect)
    UP->>UP: listPets → 若空则 generatePlaceholderPet 播种
    UP-->>App: pets.ready=true
    App->>App: 一次性 effect：hasOnboarded()?
    App->>OB: hasOnboarded()
    alt key 缺失(首次)
        OB-->>App: false
        App->>App: setShowOnboarding(true)
        App->>OM: 渲染( onClose )
        U->>OM: 看完全部 / 点「跳过」
        OM->>OB: markOnboarded()
        OB-->>App: onClose()
        App->>App: setShowOnboarding(false)
    else key 存在(存量)
        OB-->>App: true
        App->>App: 不弹（正常进入管理面板）
    end
```

#### ② 编辑区未配置态 → 取 idle 帧 → 渲染兜底缩略图
```mermaid
sequenceDiagram
    participant SE as StateEditor
    participant FG as FrameGrid
    participant DB as PetDB
    participant C as objectUrlCache

    SE->>SE: 切 Tab → current 变化
    SE->>DB: loadStateFrames(petId, current)
    DB-->>SE: frames=[] (该态未配置)
    SE->>FG: 传 frames=[] / petId / state
    FG->>FG: useEffect[frames.length===0]
    FG->>DB: loadIdleFrames(petId) → getFrames(petId,'idle')
    DB-->>FG: idleFrames (真实 blob)
    FG->>C: getFrameUrl(petId,'idle',i,blob) 逐帧
    C-->>FG: 复用/新建 object URL
    FG->>FG: 渲染 idle 兜底缩略图网格 +「idle 兜底」角标
```

#### ③ 占位宠物角标渲染（已配置态）
```mermaid
sequenceDiagram
    participant SE as StateEditor
    participant FG as FrameGrid
    participant C as objectUrlCache

    SE->>FG: 传 frames(>0) / isPlaceholder=true / petId / state
    FG->>C: getFrameUrl(petId, state, i, blob) 逐帧
    C-->>FG: object URL
    FG->>FG: 每帧渲染 + 角落标「示意」+ 琥珀色边框
    Note over FG: isPlaceholder=false 的宠物不显示角标/边框（默认真实帧）
```

---

### 5. 待明确事项（Unclear）

1. **「真实」角标是否也显示（双向区分）**：本设计对占位宠物显示「示意」角标 + 琥珀边框，对真实导入宠物**不显示**角标（默认即真实，降低噪声）。若团队要求双向显式区分，可在 `FrameGrid` 加 `isPlaceholder ? '示意' : '真实'` 双向角标——属一行改动，待确认。
2. **`isPlaceholder` 是否进 `pet.json`**：`exporter` 由 `PetMeta` 派生 `PetConfig`。本设计为 UI 专用旗标，建议导出时**剥离**该字段（避免泄漏/污染）。当前实现若未剥离会原样写入——需工程师在 `exporter` 构造 `PetConfig` 时忽略 `isPlaceholder`（T02/T03 备注，非阻塞）。
3. **OQ-3（关键）已按主理人决策落地**：当前 `FrameGrid`/`PreviewPanel` 已用 `f.blob` 渲染真实解码帧；「占位帧」即占位宠物（`placeholder.ts`）程序化生成的**真实 blob 帧**，非示意图路径。B 增量落点 = (a) 未配置态虚线框→idle 兜底真实缩略图；(b) 占位宠物整体打 `isPlaceholder` 旗标做角标区分。方向已确认，无歧义。
4. **引导与导入预览同屏 z-index**：二者均为 `z-50` 遮罩。首启引导与用户主动导入通常不同时发生；若极端同屏，后渲染者置顶，可接受（已在共享知识标注）。

---

## Part B：任务分解

### 6. 依赖包列表

**零新增运行时依赖，零新增构建依赖（dev）。**

| 包 | 版本 | 用途 | 状态 |
| --- | --- | --- | --- |
| （无） | — | — | 复用现有 React/Vite/Tailwind/IndexedDB/vitest，不新增 |

> 现有测试框架（vitest，由 `src/App.test.tsx` 存在可证）直接复用，新测试按既有约定落 `src/**/__tests__/`。

### 7. 任务列表（有序 + 依赖 + 优先级）

| 任务 ID | 任务名 | 源文件 | 依赖 | 优先级 |
| --- | --- | --- | --- | --- |
| **T01** | 引导浮层组件 + key 判定/写入 + 重看入口 | 新增 `src/components/Onboarding/OnboardingModal.tsx`；新增 `src/utils/onboarding.ts`；改 `src/App.tsx` | 无 | P0 |
| **T02** | `isPlaceholder` 旗标落库 + 占位宠物打标/迁移 | 改 `src/types/index.ts`（加字段）；改 `src/assets/placeholder.ts`（播种打标）；改 `src/hooks/usePets.ts`（存量迁移） | 无 | P1 |
| **T03** | FrameGrid 真实缩略图：未配置态 idle 兜底 + 占位角标 | 改 `src/components/Panel/FrameGrid.tsx`；改 `src/components/Panel/StateEditor.tsx`（透传 petId/state/isPlaceholder/loadIdleFrames）；改 `src/components/Panel/PreviewPanel.tsx`（idle 兜底动画预览 + 边框色） | T02 | P0/P1 |
| **T04** | object URL 缓存复用 | 新增 `src/utils/objectUrlCache.ts`；改 `src/components/Panel/FrameGrid.tsx`（用 `getFrameUrl`）；改 `src/components/Panel/PreviewPanel.tsx`（用 `getFrameUrl` + 移除自身 revoke）；改 `src/components/Panel/StateEditor.tsx`（变更后 `invalidateState`） | T03 | P1 |
| **T05** | 测试与验证 | 新增 `src/utils/__tests__/onboarding.test.ts`；新增 `src/utils/__tests__/objectUrlCache.test.ts`；新增 `src/components/Panel/__tests__/FrameGrid.test.tsx` | T01, T02, T03, T04 | P1 |

**依赖与实现顺序说明（对应主理人建议 T01–T06 的归并）**：
- 主理人建议的 T01（引导组件+key）与 T02（重看入口）合并为 **T01**（同触 `App.tsx` + `OnboardingModal` + `onboarding`，避免同一文件拆分两次）。
- 主理人建议的 T03（FrameGrid idle 兜底）与 T04（isPlaceholder 角标）合并为 **T03**（均改 `FrameGrid` 渲染分支，需先有 T02 的旗标）。
- 主理人建议的 T05（object URL 缓存）为 **T04**（在 T03 重构后的 `FrameGrid`/`PreviewPanel` 上接入缓存）。
- 主理人建议的 T06（测试）为 **T05**。
- 实现顺序：**T01 / T02 可并行起步 → T03（依赖 T02）→ T04（依赖 T03）→ T05（依赖全部）**。

### 8. 共享知识（跨文件约定）

- **引导 key 命名与版本化**：`localStorage` key 固定 `codex_pet_onboarded_v1`（`onboarding.ONBOARD_KEY`）。v2 引导用 `codex_pet_onboarded_v2`，与 v1 独立、不破坏存量。`markOnboarded()` 幂等（重复写无害）。
- **z-index 层级**：引导浮层与既有 `ImportPreviewModal` 同为 `fixed inset-0 z-50` + `bg-black/60` 遮罩 + 居中卡片。引导为纯展示层，**不阻塞**主面板生命周期（不卸载 `App` 主树）。
- **object URL 生命周期**：统一经 `objectUrlCache` 管理，键 `${petId}::${state}::${index}`；Tab 切换（无编辑）复用、不回收；删/替换/导入某态后 `invalidateState(petId,state)`；删宠 `invalidatePet(petId)`；页面卸载 `revokeAll()`。`PreviewPanel` 移除自身 `revoke`，交缓存托管。
- **性能不变量**：缩略图一律取已存 `Frame.blob`（单帧 `192×208` 原图，前端 `h-20` 缩放显示），**不**重 `compose()` 整张精灵图、**不**主线程大量重解码；不持久化任何额外小缩略图 blob（零存储增量）。
- **`isPlaceholder` 语义**：meta 级只读旗标，仅标记「占位宠物」整体；真实导入宠物不含该字段（或 `false`）。仅用于编辑区角标/边框区分，不影响合成/导出行为。
- **容错约定**：所有 localStorage 读写与 `onboarding`/`overlayLayout` 一致，包 try/catch；无 localStorage 环境（隐私模式）下引导视为「已引导」不弹、`isPlaceholder` 迁移静默跳过。

### 9. 任务依赖图

```mermaid
graph TD
    T01[T01 引导浮层+key+重看入口<br/>OnboardingModal / onboarding / App]
    T02[T02 isPlaceholder 旗标落库+迁移<br/>types / placeholder / usePets]
    T03[T03 FrameGrid idle兜底+占位角标<br/>FrameGrid / StateEditor / PreviewPanel]
    T04[T04 object URL 缓存复用<br/>objectUrlCache / FrameGrid / PreviewPanel / StateEditor]
    T05[T05 测试验证<br/>onboarding.test / objectUrlCache.test / FrameGrid.test]

    T02 --> T03
    T03 --> T04
    T01 --> T05
    T02 --> T05
    T03 --> T05
    T04 --> T05
```
