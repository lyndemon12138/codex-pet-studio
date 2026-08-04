# Codex Pet Studio v1.3 ——「桌面多宠物同屏」系统架构设计 + 任务分解

> 作者：Bob（Architect）｜基于 Alice(PM) 的 PRD 与现有代码事实
> 范围：仅做架构设计与任务分解，不含实现代码；技术栈沿用 React + TypeScript + Vite + Tailwind。
> 本期目标：将「单例桌宠浮层」升级为「多浮层并发」，每只宠物独立渲染/拖拽/关闭/切态，并新增「再放一只」与「收起全部桌宠」入口。

---

## Part A：系统设计

### 1. 实现方案 + 框架选型

**核心难点**

1. **单例 → 集合**：`App.tsx` 当前用 `const [overlay, setOverlay] = useState<OverlayAsset | null>(null)` 只持有**一只**浮层，这是本期改造的唯一核心瓶颈。需改为集合，且保持每只浮层状态互不干扰。
2. **并发渲染**：每只浮层需独立 `<canvas>` + 独立 `PetEngine` 实例（rAF 循环相互独立）。现有 `usePetEngine` 每次挂载都会 `new PetEngine(canvas)`，**天然一浮层一引擎**，无需改动引擎，只需让 `PetOverlay` 可被多次渲染。
3. **拖拽性能**：多只同时拖拽时，若坐标提升到 `App` 会让每次 `mousemove` 触发全量重渲染。因此**坐标 `pos` 留在 `PetOverlay` 本地**，由 `App` 仅在创建实例时计算一次初始坐标（错开摆放）。
4. **已上屏去重**：宠物选择器需排除已在屏幕上的宠物，依赖 `App` 持有的集合推导 `excludePetIds`。

**框架与库选型**

| 项 | 选型 | 理由 |
|---|---|---|
| UI 框架 | React 18 + TypeScript（沿用） | 现状即此，零迁移成本 |
| 构建 | Vite（沿用） | 现状即此 |
| 样式 | Tailwind + 内联 style（沿用 `ImportPreviewModal`/`×` 按钮风格） | 新增「再放一只」「收起全部」按钮沿用现有模式，不引入新 CSS 方案 |
| 动画引擎 | 现 `PetEngine` + `usePetEngine`（**不改动内部分辨率**） | 192×208 固定分辨率，浮动层改造只在外层状态管理 |
| ID / 工具 | 原生 `crypto.randomUUID()`（带回退） | 无需新依赖 |

**架构模式**：状态提升的「集合 + 受控浮层」模式。

- `App` 负责**集合生命周期**（增删/清空/已上屏推导/初始坐标），不参与每帧坐标。
- `PetOverlay` 是**自包含受控组件**：接收 `instanceId / meta / frames / initialPos / onClose(id)`，内部自治 `pos / mode / current` 与拖拽、关闭、右键菜单。
- `PetPicker` 是**受控轻量弹层**：由 `App` 统一渲染与管控，保证「排除已上屏」逻辑单一来源。

**状态提升 vs 下放策略（关键决策）**

| 状态 | 归属 | 原因 |
|---|---|---|
| `overlays: OverlayInstance[]` | App | 集合是所有功能（渲染/收起全部/选择器排除）的单一真相源 |
| `pickerOpen` | App | 选择器是否打开由统一入口控制 |
| `pos` | PetOverlay（本地） | 拖拽高频更新，下放避免 App 级重渲染 |
| `mode`（manual/autodemo）、`current`（当前态）、`menu` | PetOverlay（本地） | 每只是独立个体，互不影响 |
| `initialPos` | 由 App 计算后通过 prop 传入 PetOverlay | 「错开摆放」在创建实例时一次性决定 |

---

### 2. 文件列表（相对路径）

**新增**

- `src/types/index.ts`（**修改**）：新增 `OverlayInstance` 接口；移除/废弃旧 `OverlayAsset` 单例类型。
- `src/utils/overlay.ts`（**新增**）：`genInstanceId()`、`computeInitialPos(index)`。
- `src/constants/overlay.ts`（**新增**）：`OVERLAY_STAGGER`、`ANCHOR` 等错开摆放常量。
- `src/hooks/useOverlays.ts`（**新增**）：浮层集合管理 Hook（append/remove/collapse、excludePetIds 推导、调用工具函数）。
- `src/components/PetOverlay/PetPicker.tsx`（**新增**）：轻量宠物选择器。
- 测试：`src/utils/overlay.test.ts`、`src/components/PetOverlay/PetPicker.test.tsx`、`src/components/PetOverlay/PetOverlay.test.tsx`、`src/App.test.tsx`（**修改/新增**）。

**修改**

- `src/App.tsx`：`overlay → overlays`；`openOverlay → appendOverlay(petId, pos?)`；新增 `removeOverlay / collapseAll / openPicker / closePicker`；`overlays.map(...)` 渲染多个 `PetOverlay`；顶部动作栏新增「收起全部桌宠」；「全局预览」改为追加；集成 `PetPicker` 弹层；`StateEditor` 的 `onApplyToPet` 同步改 `appendOverlay`。
- `src/components/PetOverlay/PetOverlay.tsx`：props 契约改为 `instanceId / initialPos / onClose(id)`；`pos` 本地由 `initialPos` 初始化；`×` 与右键 `onQuit` 调用 `onClose(instanceId)`。（「再放一只」入口已上移至 App 顶部动作栏）
- `src/components/PetOverlay/ContextMenu.tsx`（声明复用，契约不变）：`onQuit` 仍接收 `() => void`，由 `PetOverlay` 适配为 `() => onClose(instanceId)`。

**不改动**：`src/engine/PetEngine.ts`、`src/hooks/usePetEngine.ts`、`src/assets/spriteComposer.ts`、`src/platform/bridge.ts`、`src/storage/db.ts`（仅被调用）。

---

### 3. 数据结构与接口（类图）

> 完整 Mermaid 另存于 `docs/class-diagram.mermaid`，此处内联以便单文档阅读。

```mermaid
classDiagram
    class App {
        -overlays: OverlayInstance[]
        -pickerOpen: boolean
        +appendOverlay(petId: string, pos?: Pos): Promise~void~
        +removeOverlay(instanceId: string): void
        +collapseAll(): void
        +openPicker(): void
        +closePicker(): void
    }
    class OverlayInstance {
        +instanceId: string
        +petId: string
        +meta: PetMeta
        +frames: Map~PetState, Frame[]~
        +initialPos: Pos
    }
    class PetOverlay {
        +instanceId: string
        +meta: PetMeta
        +frames: Map~PetState, Frame[]~
        +initialPos: Pos
        +onClose: (instanceId: string) => void
        -pos: Pos
        -mode: 'manual' \\| 'autodemo'
        -current: PetState
        +selectState(s: PetState): void
        +toggleAutodemo(): void
    }
    class PetPicker {
        +pets: PetMeta[]
        +excludePetIds: string[]
        +onPick: (petId: string) => void
        +onClose: () => void
    }
    class ContextMenu {
        +x: number
        +y: number
        +current: PetState
        +autodemo: boolean
        +onSelect: (s: PetState) => void
        +onToggleAutodemo: () => void
        +onQuit: () => void
    }
    class PetMeta {
        +id: string
        +name: string
        +defaultFps: number
    }
    class Frame {
        +width: number
        +height: number
        +blob: Blob
    }
    class usePetEngine {
        +start(canvas, config, sheetBlob, source): Promise~void~
        +stop(): void
    }
    class PetEngine {
        +load(config, sheetImage): void
        +setStateSource(src): void
        +start(): void
        +stop(): void
    }
    App "1" *-- "0..*" OverlayInstance : holds
    App ..> PetOverlay : renders(map)
    App ..> PetPicker : renders when pickerOpen
    PetOverlay ..> ContextMenu : contains
    PetOverlay ..> usePetEngine : uses
    usePetEngine ..> PetEngine : creates
    OverlayInstance --> PetMeta : references
    OverlayInstance --> Frame : via frames
    PetPicker ..> PetMeta : lists
    App ..> PetPicker : 顶部「＋ 再放一只」opens
```

**关键契约说明**

- `OverlayInstance`（替代 `OverlayAsset`）：`OverlayAsset` 仅有 `meta + frames`；`OverlayInstance` 是其**超集**，增加 `instanceId / petId / initialPos`，使每个浮层可被唯一定位、独立移除、错开摆放。
- `PetOverlay` 新 props：`instanceId`（来自 App）、`initialPos`（来自 App，一次性）、`onClose(instanceId)`（移除**该**浮层）。内部仍自管 `pos / mode / current`。「再放一只」入口已上移至 App 顶部动作栏按钮，由 `openPicker()` 打开 `PetPicker`。
- `PetPicker` 契约：`pets`（全部）、`excludePetIds`（已上屏，由 App 推导）、`onPick(petId)`、`onClose()`。

---

### 4. 程序调用流程（时序图）

> 完整 Mermaid 另存于 `docs/sequence-diagram.mermaid`，此处内联。

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant App
    participant Picker as PetPicker
    participant Overlay as PetOverlay(inst)
    participant Engine as PetEngine(inst)
    participant DB as storage/db

    Note over App: 初始无浮层 (overlays=[])
    User->>App: 点击「▶ 全局预览」
    App->>App: appendOverlay(activePetId)
    App->>DB: loadAllFrames(activePetId)
    DB-->>App: Map~PetState, Frame[]~
    App->>App: genInstanceId() + computeInitialPos(0)
    App->>App: setOverlays([inst0])
    App->>Overlay: render(inst0: meta,frames,initialPos,onClose)
    Overlay->>Overlay: init pos = initialPos
    Overlay->>Engine: usePetEngine.start(canvas, config, sheetBlob, source)
    Engine-->>Overlay: 逐帧渲染动画(192×208)

    Note over User,Overlay: 用户拖拽 inst0（仅本地 pos，不触发 App 重渲染）
    User->>Overlay: mousedown + mousemove
    Overlay->>Overlay: setPos(local)

    Note over User,App: 追加第二只
    User->>App: 点击顶部「＋ 再放一只」
    App->>App: openPicker() → pickerOpen=true
    App->>Picker: render(exclude=[inst0.petId])
    User->>Picker: 选择宠物 petB
    Picker->>App: onPick(petB)
    App->>DB: loadAllFrames(petB)
    DB-->>App: frames
    App->>App: genInstanceId() + computeInitialPos(1) [错开偏移]
    App->>App: setOverlays([inst0, inst1])
    App->>Picker: closePicker()
    App->>Overlay: render(inst1)
    Overlay->>Engine: start(...) [独立引擎实例]

    Note over User,Overlay: 关闭 inst0（仅移除该浮层）
    User->>Overlay(inst0): 点击 ×
    Overlay->>App: onClose(inst0.instanceId)
    App->>App: removeOverlay(id) → setOverlays([inst1])

    Note over User,App: 收起全部
    User->>App: 点击「收起全部桌宠」
    App->>App: collapseAll() → setOverlays([])
    App->>Overlay(inst1): unmount → stop() 释放引擎
```

---

### 5. 待明确事项（UNCLEAR）

1. **「全局预览」在 active 已上屏时的行为**：建议「若 active 已上屏则改为打开选择器」，避免意外重复；需产品确认。
2. **选择器弹层定位**：采用与 `ImportPreviewModal` 同款的居中轻量弹层（非锚定按钮），已确认可实现。
3. **P2 扩展点预留**：`OverlayInstance` 当前不含 `persisted / z / opacity` 字段；若后续做位置持久化/置顶/透明度，仅需扩展该接口，浮层与引擎零改动。
4. **测试环境**：jsdom 下 `canvas`/`requestAnimationFrame` 的 mock 需复用现有 153 用例既定策略，新增多浮层单测不得破坏回归。

---

## Part B：任务分解

### 6. 依赖包列表

**本期无新增第三方依赖。**

- 沿用运行时：`react@^18.2.0`、`react-dom@^18.2.0`、`jszip`、`gifuct-js`（既有，浮层改造不涉及）。
- 沿用开发/构建：`vite`、`@vitejs/plugin-react`、`typescript`、`tailwindcss`、`vitest`、`jsdom`、`fake-indexeddb`（既有）。
- `genInstanceId` 使用原生 `crypto.randomUUID()`（现代浏览器 + Node18+ 均支持），无需 polyfill。

```
# 本期不需要安装任何新包
```

---

### 7. 任务列表（有序、含依赖、按实现顺序）

> 规则：≤5 个任务、每任务 ≥3 个相关文件、按功能模块分组；第一个任务为类型/工具基础。优先级 P0=必须、P1=应该。

#### T01 —— 多浮层类型与工具基础（P0，无依赖）

- **目标**：定义 `OverlayInstance` 契约，提供实例 ID 与错开摆放工具。
- **源文件**：
  - `src/types/index.ts`（新增 `OverlayInstance` 接口；移除 `OverlayAsset` 单例类型）
  - `src/utils/overlay.ts`（新增 `genInstanceId()`、`computeInitialPos(index)`）
  - `src/constants/overlay.ts`（新增 `OVERLAY_STAGGER`、`ANCHOR` 常量）
- **依赖**：无
- **优先级**：P0

#### T02 —— App 多浮层状态编排（P0，依赖 T01）

- **目标**：将单例 `overlay` 改为集合 `overlays`，实现追加/移除/清空、已上屏推导、渲染多个 `PetOverlay`、顶部「收起全部桌宠」、全局预览改追加、集成 `PetPicker`。
- **源文件**：
  - `src/App.tsx`（`overlay→overlays`；`appendOverlay/removeOverlay/collapseAll/openPicker/closePicker`；`overlays.map` 渲染；新增「收起全部桌宠」；「全局预览」→`appendOverlay`；集成 `PetPicker`；`StateEditor.onApplyToPet` 同步）
  - `src/hooks/useOverlays.ts`（新增：集合管理 Hook，封装 `append/remove/collapse`、`excludePetIds` 推导、调用工具函数）
  - `src/App.test.tsx`（扩展：多浮层渲染/收起全部/全局预览追加 集成测试）
- **依赖**：T01
- **优先级**：P0

#### T03 —— PetOverlay 多实例改造（P0，依赖 T01）

- **目标**：`PetOverlay` 支持被多次渲染且各自独立；新增「再放一只」按钮；`×` 与右键退出仅移除该浮层；`pos` 本地由 `initialPos` 初始化。
- **源文件**：
  - `src/components/PetOverlay/PetOverlay.tsx`（props 改 `instanceId/initialPos/onClose(id)`；`pos` 本地初始化自 `initialPos`；`×`/`onQuit`→`onClose(instanceId)`；「再放一只」入口已上移至 App 顶部动作栏）
  - `src/components/PetOverlay/ContextMenu.tsx`（复用，`onQuit` 契约不变，由 `PetOverlay` 适配）
  - `src/components/PetOverlay/PetOverlay.overlaySize.test.ts`（随 props 变更调整，保持 153 用例通过）
- **依赖**：T01
- **优先级**：P0

#### T04 —— 宠物选择器 PetPicker（P1，依赖 T01）

- **目标**：轻量弹层列出全部宠物，排除已上屏，点选即追加。
- **源文件**：
  - `src/components/PetOverlay/PetPicker.tsx`（新增：列表全部 `pets`、排除 `excludePetIds`、点选 `onPick(petId)`、关闭 `onClose()`）
  - `src/constants/pet.ts`（复用 `STATE_LABELS`/`STATE_ORDER`；如需缩略图辅助在此取）
  - `src/components/PetOverlay/PetPicker.test.tsx`（新增：排除逻辑单测）
- **依赖**：T01
- **优先级**：P1

#### T05 —— 联调与回归测试（P0，依赖 T02+T03+T04）

- **目标**：保证 153 既有用例通过，并新增多浮层关键路径单测。
- **源文件**：
  - `src/App.test.tsx`（多浮层渲染/收起全部/全局预览追加 集成测试）
  - `src/utils/overlay.test.ts`（新增：`genInstanceId` 唯一性、`computeInitialPos` 错开与 clamp）
  - `src/components/PetOverlay/PetOverlay.test.tsx`（新增：独立拖拽/独立关闭/mode 切换）
- **依赖**：T02, T03, T04
- **优先级**：P0（回归必须；同时覆盖 P1 选择器）

---

### 8. 共享知识（跨文件约定）

- **instanceId 生成规则**：`genInstanceId()` 优先 `crypto.randomUUID()`，回退 `ov-${Date.now()}-${Math.random().toString(36).slice(2)}`，保证多实例唯一、可做 React `key`。
- **pos 错开偏移常量**：`OVERLAY_STAGGER = { dx: 28, dy: 28 }`；锚点 `ANCHOR = { x: window.innerWidth - 260, y: window.innerHeight - 300 }`（沿用现有初始位置）。新实例初始坐标 `computeInitialPos(index) = clamp(ANCHOR + index * STAGGER, 视口内)`，避免完全重叠。
- **OverlayInstance 与 OverlayAsset 关系**：`OverlayInstance` 是 `OverlayAsset(meta+frames)` 的**超集**，新增 `instanceId / petId / initialPos`；旧 `OverlayAsset` 单例类型建议移除，统一为 `OverlayInstance[]`。
- **PetEngine 复用约束**：每个 `PetOverlay` 经各自 `usePetEngine` 创建**独立** `PetEngine` 实例；**禁止跨浮层共享同一引擎**；引擎内部分辨率固定 192×208，**不可改动**。
- **已上屏宠物集合**：`excludePetIds = overlays.map(o => o.petId)`，由 `App`/`useOverlays` 推导，供 `PetPicker` 排除。
- **「全局预览」语义**：追加 active pet（建议：active 已上屏则改开选择器，待产品确认）。
- **「收起全部桌宠」**：`collapseAll()` → `setOverlays([])`，卸载所有浮层并 `stop()` 释放引擎。
- **「再放一只」入口**：位于 App 顶部动作栏（按钮 `＋ 再放一只`）→ `openPicker()` → App 打开 `PetPicker`；`disabled` 条件为「无宠物」或「所有宠物均已上屏」（即 `pets.pets.length === 0 || pets.pets.length === excludePetIds.length`）。

---

### 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T01["T01 类型与工具基础 (P0)"]
    T02["T02 App 多浮层编排 (P0)"]
    T03["T03 PetOverlay 多实例改造 (P0)"]
    T04["T04 PetPicker 选择器 (P1)"]
    T05["T05 联调与回归 (P0)"]

    T01 --> T02
    T01 --> T03
    T01 --> T04
    T02 --> T05
    T03 --> T05
    T04 --> T05
```

> T02 / T03 / T04 可并行推进（均仅依赖 T01），T05 收口。
