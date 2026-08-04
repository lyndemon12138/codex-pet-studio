# 增量架构设计 + 任务分解：Codex Pet Studio v1.2（单状态帧数 8→64 · 动态行跨度）

> 文档角色：架构师「高见远」｜语言：简体中文｜关联 PRD：`PRD_codex_pet_frames_v12.md`（许清楚）
> 范围：**仅增量**。基于 v1.1 物理快照 `codex_pet_studio_v1.1_snapshot` 做最小改动，保证 100% 可回退。

---

## 1. 实现方案 + 框架选型

### 1.1 技术栈

**完全沿用 v1.1，无新增运行时依赖。** 渲染仍是 Canvas 2D（`drawImage` 按坐标裁剪），资产合成仍是 `OffscreenCanvas`/`<canvas>` + `canvasToBlob`，测试仍是 Vitest + jsdom + fake-indexeddb。本次变更全部落在"坐标计算与布局元数据"，不引入新库、不改构建链。

依赖确认（见 `package.json`）：`gifuct-js`、`jszip`、`react`、`react-dom` + dev（`vitest`、`jsdom`、`fake-indexeddb`、`tailwindcss`、`vite`、`typescript`）。**无新增**。

### 1.2 为什么「动态行跨度」是最优最小改动

| 候选方案 | 改动面 | 结论 |
| --- | --- | --- |
| A. 改精灵图列数（COLS 8→更多） | 破坏 Codex 8 列规范、所有 v1.1 宠物与导出文件全部不兼容 | ❌ 否决（违反 SC2/SC3） |
| B. 每状态拆成多张精灵图 | 存储/导出/z-index/加载全链路重构 | ❌ 过度设计 |
| C. **动态行跨度（本方案）** | 仅新增 `startRow` 字段 + 一处累计行偏移 + 渲染坐标公式 | ✅ 最小、零迁移 |

**核心洞察**：v1.1 中"一态一行"，因此 `row = STATE_ORDER.indexOf(state)` 恰好等于 `startRow`。把"行号"升级为"起始行 `startRow`"，并按 `ceil(帧数/8)` 累计偏移，则：

- 8 帧态：`startRow = 状态序号`、`ceil(8/8)=1` 行 → 与 v1.1 **逐像素一致** → **零迁移**（SC2）。
- 64 帧态：`ceil(64/8)=8` 行，`startRow` 为前置各态行数之和 → 完整顺滑播放（SC1）。
- `COLS` 永远是列宽唯一真相源（SC3），`FRAME_W/H` 不变，仅"总行数"由固定 9 行变为各态 `ceil(帧数/8)` 之和（动态）。
- 所有布局数学收敛到一个纯函数 `computeStateLayout`，`spriteComposer`（写）与 `renderer`/`buildPetConfig`（读）共用同一结果 → **不可能出现拼合与渲染坐标错位**。

### 1.3 关键设计决策（已采纳 PRD 建议默认）

1. 新增常量 `MAX_FRAMES_PER_STATE = 64`，`COLS=8` 不变，`MP4_MAX_FRAMES` 复用该常量（同步放开 MP4 抽帧上限到 64，UI 默认值仍 8）。
2. `StateMapping` 新增可选 `startRow`；旧字段 `row` 保留为 `@deprecated` 别名，供 v1.1 数据回填。
3. `SCHEMA_VERSION` 保持 `'1.0'`（仅新增可选字段，向后兼容，零迁移）。
4. 布局单一真相源 = 新增纯模块 `src/assets/sheetLayout.ts`（`computeStateLayout` / `spanRows` / `startRowOf` / `normalizePetConfig`）。
5. 向后兼容回填规则：`startRowOf(mapping, index) = mapping.startRow ?? mapping.row ?? index`。

---

## 2. 文件列表（标注【新增/修改】）

### 2.1 源码（核心变更）

| 路径 | 状态 | 变更要点 |
| --- | --- | --- |
| `src/constants/pet.ts` | 【修改】 | 新增 `MAX_FRAMES_PER_STATE = 64`；`MP4_MAX_FRAMES` 改为 `= MAX_FRAMES_PER_STATE`；保留 `COLS/ROWS/SHEET_W`；`SHEET_H` 语义调整为"占位/默认基线高度（1872）"，真实高度动态 |
| `src/types/index.ts` | 【修改】 | `StateMapping`：`row` 标 `@deprecated`、新增 `startRow?: number`；`SpriteSheetMeta.rows` 注释为动态；新增 `StateLayout` 类型；`PetConfig` 结构不变 |
| `src/assets/sheetLayout.ts` | 【新增】 | 布局单一真相源：`computeStateLayout` / `spanRows` / `startRowOf` / `normalizePetConfig` |
| `src/assets/spriteComposer.ts` | 【修改】 | `compose` 内部 `computeStateLayout`；`canvas.height = totalRows * FRAME_H`；按 `startRow` 累计偏移绘制；空态兜底按新坐标 |
| `src/assets/AssetPipeline.ts` | 【修改】 | `buildPetConfig`：`frameCount = min(len, MAX_FRAMES_PER_STATE)`；写每态 `startRow`（累计）；`spriteSheet.rows/height` 动态 |
| `src/engine/renderer.ts` | 【修改】 | `drawFrame`：`row = startRowOf(mapping, idx) + floor(frameIndex/8)`，`col = frameIndex % 8` |
| `src/engine/PetEngine.ts` | 【修改】 | `frameCountFor`：`Math.min(count, MAX_FRAMES_PER_STATE)` 代替 `COLS` |
| `src/hooks/usePetEngine.ts` | 【修改】 | `start` 调 `normalizePetConfig(config)` 做防御性回填（P0-03 落点） |
| `src/export/exporter.ts` | 【修改】 | 动态 `rows` 随 `buildPetConfig` 自动生效；新增 Codex 兼容降采样分支（P1-01） |
| `src/components/Panel/UploadControls.tsx` | 【修改】 | MP4 帧数输入 `max` 随 `MP4_MAX_FRAMES=64` 生效；strip 已 `max=64`（无需改） |
| `src/components/Panel/StateEditor.tsx` | 【修改】 | 去除帧数 8 硬编码（若有）；超 64 友好提示（P2 可选，非阻塞） |

### 2.2 源码（预期无需改动，回归验证）

| 路径 | 说明 |
| --- | --- |
| `src/components/PetOverlay/PetOverlay.tsx` | 仍调 `compose(frames)` + `buildPetConfig(meta, frames)`；二者均走 `computeStateLayout` → 坐标天然一致，**无需改** |
| `src/assets/placeholder.ts` | 占位宠物每态 8 帧 → 9 行 → 高度 1872 不变；回归确认 |
| `src/storage/db.ts` | 按状态存帧，结构不变；不影响 |
| `src/App.tsx` / `ExportPanel.tsx` | 导出入口不变；`ExportPanel` 可选加"已降采样"提示（P1） |

### 2.3 测试（需同步预期）

| 路径 | 状态 | 同步内容 |
| --- | --- | --- |
| `src/constants/pet.test.ts` | 【修改】 | 新增 `MAX_FRAMES_PER_STATE=64`、`MP4_MAX_FRAMES=64` 断言；`ROWS/SHEET_H` 语义说明 |
| `src/assets/assetPipeline.test.ts` | 【修改】 | `row`→`startRow`；`frameCount` 用 `MAX_FRAMES_PER_STATE`；`spriteSheet.rows/height` 改动态 `totalRows`（jump 10 帧 → frameCount=10、总 11 行） |
| `src/assets/spriteComposer.test.ts` | 【修改】 | 画布高度动态；>8 帧跨多行坐标；新增"10 帧占 2 行"用例 |
| `src/export/exporter.test.ts` | 【修改】 | 现有 8 帧全态用例仍成立（9 行）；新增动态行 + Codex 降采样用例 |
| `src/engine/renderer.test.ts` | 【新增】 | 锁定新坐标公式 + `startRow` 回填（目前无 renderer 单测，强烈建议补） |
| `src/assets/assetPipeline.mp4.test.ts` | 【修改】 | 默认抽帧 8→64 相关断言调整（移除 `toHaveLength(COLS)`，改 `MAX_FRAMES_PER_STATE`） |
| `src/assets/assetPipeline.mp4.provider.test.ts` | 【检查】 | 同上加帧数上限变化检查 |
| `src/assets/videoExtractor.test.ts` / `src/assets/computeFrameTimestamps.independent.test.ts` | 【检查】 | 若依赖 `MP4_MAX_FRAMES` 默认值需同步（低概率，已显式传 `frames` 的用例不受影响） |

---

## 3. 数据结构与接口（TypeScript 接口示意）

### 3.1 字段语义变更总览

| 字段 | v1.1 | v1.2 | 说明 |
| --- | --- | --- | --- |
| `StateMapping.row` | 必填，=状态序号 | `@deprecated` 别名 | 兼容 v1.1；新代码读 `startRow` |
| `StateMapping.startRow` | 不存在 | **新增可选**，=该态精灵图起始行 | 回填规则 `startRow ?? row ?? index` |
| `StateMapping.frameCount` | `min(len,8)` | `min(len,64)` | 单态实际帧数（≤64） |
| `SpriteSheetMeta.rows` | 固定 `9` | **动态** = `totalRows`（各态 `spanRows` 之和） | 最高 72 |
| `SpriteSheetMeta.height` | 固定 `1872` | **动态** = `totalRows * FRAME_H` | 最高 14976 |
| `SpriteSheetMeta.columns/width/frameW/H` | 8 / 1536 / 192 / 208 | **不变** | 列宽真相源恒定 |

### 3.2 接口片段

```ts
// src/types/index.ts
/** 单状态映射（v1.2 增量：row→startRow）。 */
export interface StateMapping {
  /** @deprecated v1.1 旧字段；v1.2 起优先用 startRow。 */
  row?: number;
  /** v1.2 新增：该态在精灵图的起始行号（动态行跨度首行）。缺失时按 row/index 回填。 */
  startRow?: number;
  /** 该态实际帧数（1..64，0 表示未配置，导出/播放回退 idle）。 */
  frameCount: number;
  /** 播放帧率。 */
  fps: number;
}

/** 精灵图元信息（rows/height 在 v1.2 变为动态）。 */
export interface SpriteSheetMeta {
  file: string;        // 'spritesheet.webp'
  width: number;       // 1536（恒定 = COLS*FRAME_W）
  height: number;      // 动态 = totalRows * FRAME_H
  frameWidth: number;  // 192（恒定）
  frameHeight: number; // 208（恒定）
  columns: number;     // 8（恒定 = COLS）
  rows: number;        // 动态 = totalRows（v1.1 为 9）
}

/** 每态布局（spriteComposer 与 renderer 共用的单一真相源子集）。 */
export type StateLayout = Record<PetState, { startRow: number; frameCount: number }>;
```

### 3.3 类图（Mermaid classDiagram）

```mermaid
classDiagram
    class StateMapping {
        +number row «deprecated»
        +number startRow
        +number frameCount
        +number fps
    }
    class SpriteSheetMeta {
        +string file
        +number width
        +number height «dynamic»
        +number frameWidth
        +number frameHeight
        +number columns «=COLS»
        +number rows «dynamic»
    }
    class PetConfig {
        +string schemaVersion «1.0»
        +string id
        +string name
        +SpriteSheetMeta spriteSheet
        +Record~PetState,StateMapping~ states
        +number defaultFps
    }
    class StateLayout {
        +Record~PetState,{startRow,frameCount}~ layout
    }
    class SheetLayout {
        <<新增 纯函数模块>>
        +computeStateLayout(frames) : {layout,totalRows}
        +spanRows(n) : number
        +startRowOf(mapping,index) : number
        +normalizePetConfig(config) : PetConfig
    }
    class SpriteComposer {
        +compose(perStateFrames) : Promise~Blob~
    }
    class AssetPipeline {
        +buildPetConfig(meta,frames) : PetConfig
        +importAsset(petId,input,onProgress) : Promise~Frame[]~
    }
    class FrameRenderer {
        +drawFrame(ctx,sheet,state,frameIndex) : void
    }
    class PetEngine {
        -PetConfig config
        +load(config,sheetImage) : void
        +frameCountFor(state) : number «clamp 64»
    }
    class Exporter {
        +exportZip(meta,frames,opts) : Promise~Blob~
        +buildSpriteSheet(frames) : Promise~Blob~
    }

    PetConfig "1" *-- "9" StateMapping : states
    PetConfig "1" *-- "1" SpriteSheetMeta : spriteSheet
    SpriteComposer ..> SheetLayout : computeStateLayout
    AssetPipeline ..> SheetLayout : computeStateLayout
    FrameRenderer ..> SheetLayout : startRowOf
    PetEngine ..> FrameRenderer : drawFrame
    AssetPipeline ..> PetConfig : builds
    Exporter ..> AssetPipeline : buildPetConfig
    Exporter ..> SpriteComposer : compose
    usePetEngine ..> SheetLayout : normalizePetConfig
    usePetEngine ..> PetEngine : load
```

---

## 4. 程序调用流程

### 4.1 关键不变量（共享坐标规则）

```
spanRows(n)  = n <= 0 ? 1 : Math.ceil(n / 8)        // 0 帧态仍占 1 行（灰块/idle 兜底），与 v1.1 一致
startRow[i]  = Σ_{j<i} spanRows(frameCount[j])        // 累计偏移
totalRows    = Σ_i spanRows(frameCount[i])            // v1.1=9，最高 72
row          = startRow + floor(frameIndex / 8)
col          = frameIndex % 8
x            = col * FRAME_W
y            = row * FRAME_H
frameCount   = min(rawLen, MAX_FRAMES_PER_STATE=64)
```

### 4.2 上传 → 合成 → 渲染 → 播放 → 导出 时序图

```mermaid
sequenceDiagram
    participant U as 用户(面板)
    participant UP as UploadControls/StateEditor
    participant AP as AssetPipeline
    participant DB as IndexedDB
    participant SL as sheetLayout
    participant SC as spriteComposer
    participant BP as buildPetConfig
    participant OE as usePetEngine
    participant ENG as PetEngine
    participant R as renderer
    participant EX as exporter

    Note over U,EX: ① 上传素材（GIF 41 帧 / MP4 / 横条 / PNG）
    U->>UP: 选帧数(默认8，上限64)
    UP->>AP: importAsset(petId, input)
    AP->>DB: saveFrames(petId, state, frames)
    AP-->>UP: 归一化帧

    Note over U,EX: ② 预览/应用到桌宠（PetOverlay）
    U->>AP: openOverlay → loadAllFrames
    AP->>DB: loadFrames(petId)
    DB-->>AP: Map<PetState, Frame[]>
    AP->>SC: compose(frames)
    SC->>SL: computeStateLayout(frames)
    SL-->>SC: {layout, totalRows}
    SC-->>AP: 动态高度精灵图 Blob(1536 × totalRows*208)
    AP->>BP: buildPetConfig(meta, frames)
    BP->>SL: computeStateLayout(frames)
    SL-->>BP: {layout, totalRows}
    BP-->>AP: PetConfig(每态 startRow, spriteSheet.rows=totalRows)
    AP->>OE: start(canvas, config, sheetBlob, source)
    OE->>SL: normalizePetConfig(config)  %% v1.1 回填 startRow
    OE->>ENG: load(config, img)
    OE->>ENG: start()

    Note over ENG,R: ③ 播放循环（requestAnimationFrame）
    loop 每帧
        ENG->>ENG: frameCountFor = min(count, 64)
        ENG->>R: drawFrame(ctx, sheet, state, frameIndex)
        R->>SL: startRowOf(mapping, index)
        SL-->>R: startRow
        R->>R: row=startRow+floor(i/8), col=i%8
        R->>R: drawImage(sheet, col*W, row*H, ...)
    end

    Note over U,EX: ④ 导出
    U->>EX: exportZip(meta, frames, {codexCompat?})
    alt codexCompat (P1-01)
        EX->>EX: 对 >8 帧态均匀降采样到 8 帧
    end
    EX->>BP: buildPetConfig(meta, frames|downsampled)
    EX->>SC: compose(frames|downsampled)
    EX-->>U: pet.json(zip) + spritesheet.webp
```

### 4.3 文字流程要点

1. **上传**：`importAsset` 归一化后写入 `db.saveFrames`（按状态存帧，结构不变）。帧数硬上限在 `buildPetConfig` 处 `min(len, 64)` 夹断。
2. **合成**：`compose` 与 `buildPetConfig` **都调用同一个 `computeStateLayout(frames)`**，因此写出的精灵图坐标与 `pet.json` 的 `startRow` 必然一致，杜绝错位。
3. **渲染**：`drawFrame` 用 `startRowOf(mapping, index)`（含 v1.1 回填）算 `row`，`col = frameIndex % 8`。
4. **播放**：`PetEngine.frameCountFor` 夹 `MAX_FRAMES_PER_STATE=64`，循环 `frameIndex` 在 `[0, frameCount)` 取模 → 完整循环全部帧。
5. **导出**：默认导出即动态 `rows`；`codexCompat` 模式对超 8 帧态均匀降采样回 8 帧再拼合，保证外部 Codex Pet 可加载（P1-01）。

---

## 5. 任务列表（有序、含依赖）

> 优先级：P0=必须（能力/兼容），P1=应尽量，P2=可选。按实现顺序排列。

| 任务 | 名称 | 涉及文件（状态） | 依赖 | 优先级 | 改什么 |
| --- | --- | --- | --- | --- | --- |
| **T01** | 常量与类型基座 | `src/constants/pet.ts`【改】<br>`src/types/index.ts`【改】 | — | P0 | 新增 `MAX_FRAMES_PER_STATE=64`；`MP4_MAX_FRAMES = MAX_FRAMES_PER_STATE`；`StateMapping` 增 `startRow?`（`row` 标 `@deprecated`）；`SpriteSheetMeta.rows/height` 注动态；新增 `StateLayout` 类型 |
| **T02** | 布局单一真相源 | `src/assets/sheetLayout.ts`【新增】 | T01 | P0 | 实现 `computeStateLayout(frames)→{layout,totalRows}`、`spanRows(n)`、`startRowOf(mapping,index)`、`normalizePetConfig(config)` |
| **T03** | 精灵图动态拼合 | `src/assets/spriteComposer.ts`【改】 | T02 | P0 | `compose` 内部 `computeStateLayout`；`canvas.height=totalRows*FRAME_H`；按 `startRow` 累计偏移绘制；空态兜底按新坐标 |
| **T04** | buildPetConfig 写 startRow/动态 rows | `src/assets/AssetPipeline.ts`【改】 | T01,T02 | P0 | `frameCount=min(len,64)`；写每态 `startRow`（累计）；`spriteSheet.rows=totalRows`、`height=totalRows*FRAME_H` |
| **T05** | 渲染/播放坐标改造 + 回填防御 + renderer 测试 | `src/engine/renderer.ts`【改】<br>`src/engine/PetEngine.ts`【改】<br>`src/hooks/usePetEngine.ts`【改】<br>`src/engine/renderer.test.ts`【新增】 | T01,T02 | P0 | `drawFrame` 用 `startRowOf+ floor/ %`；`frameCountFor` 夹 64；`usePetEngine.start` 调 `normalizePetConfig`；新增 renderer 单测锁坐标 |
| **T06** | 面板帧数输入上限放开 | `src/components/Panel/UploadControls.tsx`【改】<br>`src/components/Panel/StateEditor.tsx`【改】 | T01 | P0 (SC4) | MP4 帧数输入 `max` 随 `MP4_MAX_FRAMES=64` 生效；strip 已 `max=64`；去除 8 硬编码；默认仍 8 |
| **T07** | 导出 Codex 降采样 + 动态 rows | `src/export/exporter.ts`【改】 | T02,T04 | P1 (FR-V12-P1-01) | `exportZip(meta, frames, {codexCompat?})`：`codexCompat` 时对 >8 帧态均匀降采样到 8 再 `buildPetConfig`+`compose`；动态 rows 已随 T04 生效；导出提示"已降采样" |
| **T08** | 测试同步 | `pet.test.ts`【改】<br>`assetPipeline.test.ts`【改】<br>`spriteComposer.test.ts`【改】<br>`exporter.test.ts`【改】<br>`assetPipeline.mp4.test.ts`【改】<br>`*.mp4.provider.test.ts`【检查】<br>`videoExtractor.test.ts`/`computeFrameTimestamps.independent.test.ts`【检查】 | T03,T04,T05,T06,T07 | P0 | 同步预期（详见 §2.3 与 §8） |
| **T09** | 面板容量感知与提示（P1/P2） | `StateEditor.tsx`【改】<br>`UploadControls.tsx`【改】<br>`ExportPanel.tsx`【改·可选】 | T06 | P1/P2 (FR-V12-P1-03 / P2) | 显示「X / 64」(P1-03)；高帧顺滑文案、接近上限提示、超限中文兜底(P2) |

**依赖图（Mermaid graph）**

```mermaid
graph TD
    T01[T01 常量与类型基座] --> T02[T02 布局单一真相源]
    T01 --> T04[T04 buildPetConfig]
    T01 --> T05[T05 渲染/播放坐标]
    T01 --> T06[T06 面板帧数上限]
    T02 --> T03[T03 精灵图动态拼合]
    T02 --> T04
    T02 --> T05
    T04 --> T07[T07 导出降采样]
    T03 --> T08[T08 测试同步]
    T04 --> T08
    T05 --> T08
    T06 --> T08
    T07 --> T08
    T06 --> T09[T09 面板容量感知/P1-02]
```

> 说明：`PetOverlay.tsx` 因 `compose` 与 `buildPetConfig` 共用 `computeStateLayout`，**不在任务内（无需改）**，自然保持坐标一致。

---

## 6. 依赖包列表

**无新增依赖。** 复用现有 `gifuct-js`、`jszip`、`react`、`react-dom`；测试依赖 `vitest`、`jsdom`、`fake-indexeddb` 均已有。动态高度、降采样、坐标计算均用浏览器原生 Canvas API（`drawImage` / `getImageData` / `OffscreenCanvas`）即可实现，无需引入图像处理库。

---

## 7. 共享知识（跨文件约定）

1. **列宽唯一真相源**：`COLS=8`、`FRAME_W=192`、`FRAME_H=208`、`SHEET_W=1536` 恒定不变；任何列相关计算只引用 `COLS`，禁止硬编码 `8`。
2. **行跨度规则**：`spanRows(n) = n<=0 ? 1 : Math.ceil(n/8)`；`startRow[i] = Σ_{j<i} spanRows(frameCount[j])`；`totalRows = Σ_i spanRows(frameCount[i])`。0 帧态仍占 1 行（与 v1.1 灰块/idle 兜底一致）。
3. **坐标公式**：`row = startRow + floor(frameIndex/8)`，`col = frameIndex % 8`，`x = col*FRAME_W`，`y = row*FRAME_H`。
4. **帧数硬上限**：单态 `frameCount = min(rawLen, MAX_FRAMES_PER_STATE=64)`；`COLS` 仅用于列取模，不再用于夹帧数。
5. **向后兼容回填**：`startRowOf(mapping, index) = mapping.startRow ?? mapping.row ?? index`。v1.1 的 `pet.json`（`row` 存在、`startRow` 缺失）加载时零改动、动画与 v1.1 逐像素一致。
6. **布局单一真相源**：`spriteComposer.compose` 与 `AssetPipeline.buildPetConfig` **都必须调用 `computeStateLayout(frames)`** 得到布局，禁止各自独立计算行号。
7. **Schema 版本**：`SCHEMA_VERSION` 保持 `'1.0'`；`startRow` 为可选字段；v1.1 文件零迁移、零改动加载。
8. **精灵图尺寸边界**：最高 `totalRows=72`（9 态 × 8 行）→ 尺寸 `1536 × 14976`，面积 ≈ **23.0M px²**。Chrome 轴上限 16384、面积上限足够；**Safari 面积上限约 16.7M px²，72 行时会溢出** → 见 §8 待明确 #2（P1-02 必须处理）。
9. **MP4 抽帧上限**：`MP4_MAX_FRAMES = MAX_FRAMES_PER_STATE = 64`（与全局一致）；`MP4_DEFAULT_FRAMES` 保持 8（UI 默认值不变）。
10. **Codex 兼容导出**：`codexCompat` 模式对 `frameCount>8` 的态按"均匀抽 8 帧"降采样（`Math.round(k*(n-1)/7)`，`k=0..7`），再走标准 1 行/态拼合；导出 UI 给出"已降采样"提示。

---

## 8. 待明确事项（需主理人/工程师拍板）

1. **AssetPipeline 如何按状态累计 `startRow` 偏移**
   → 建议：在 `computeStateLayout` 中按 `STATE_ORDER` 顺序遍历，维护 `cursor=0`，对每个态 `startRow=cursor; cursor += spanRows(frameCount)`。该逻辑已收敛到 `sheetLayout.ts`，`buildPetConfig` 与 `spriteComposer` 均调用它，无需在 AssetPipeline 内手算。（已给出明确方案，供确认）

2. **超大精灵图是否加进度/面积保护（P1-02，重要）**
   → 72 行时面积 ≈23M px² **超过 Safari 16.7M 上限**。建议：① 在 `spriteComposer` 拼合前计算 `totalRows`，若超过阈值（建议 `TOTAL_ROWS_WARN = 36`，对应约 7488px / 11.5M px²）弹出"可能较慢/超大"提示；② 若目标浏览器含 Safari，考虑对超阈值宠物做"导出时降采样/切片"或限制 `totalRows` 硬上限。需主理人确认是否纳入 v1.2 以及阈值取值。

3. **exporter 降采样：均匀抽 vs 首末抽**
   → 建议默认**均匀抽 8 帧**（`idx = round(k*(n-1)/7)`），最能代表动作；导出时提示"已降采样"。待确认是否接受均匀抽为唯一策略，还是提供选项。

4. **MP4 默认抽帧是否随上限变 64**
   → 本设计将 `MP4_MAX_FRAMES` 改为 `= MAX_FRAMES_PER_STATE=64`，使 UI 输入上限与全局一致；`MP4_DEFAULT_FRAMES` 仍 8（UI 默认不变）。副作用：`videoExtractor` 无 `options.frames` 时默认抽 64 帧（仅测试/直接 API 路径命中，UI 恒传 8）。`assetPipeline.mp4.test.ts` 中"默认抽满 8 帧"断言需改为 64。请确认此行为变更可接受。

5. **是否补 `renderer.test.ts`**
   → 当前引擎无 `renderer`/`PetEngine` 单测（仅有 `stateSource.test.ts`）。强烈建议 T05 新增 `renderer.test.ts` 锁定 `row=startRow+floor(i/8)` 与回填规则，作为回归护栏。请确认预算。

6. **P1/P2 面板项是否随 v1.2 首发**
   → "X / 64"显示（P1-03）、高帧文案、超限中文兜底（P2）非能力阻塞项；建议 v1.2 核心（T01–T08）先行，P1/P2 面板项（T09）按排期补充。请确认。

---

> **结论**：动态行跨度方案在"零迁移 v1.1、零新增依赖、最小改动面"前提下，将单状态帧数上限从 8 放宽到 64，并锁定 `computeStateLayout` 为布局单一真相源，确保拼合与渲染坐标永不脱节。所有 P0 能力/兼容项均有明确落点，可 100% 回退至 v1.1 物理快照。

**增量设计已交付**。
