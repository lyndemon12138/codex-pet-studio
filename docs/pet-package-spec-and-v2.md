# Codex Pet Studio — 宠物包制作规范与 V2 待办

> 维护说明：本文档面向「想自己做宠物包分享给别人」或「要规划 V2」的协作者。
> 最后更新：2026-08-04（v1.4 快照，多宠物独立窗口已验收通过；V2 #1 一键分发、#2 宠物生态已确认要做）。

---

## 一、宠物包格式总览

本软件导入宠物包支持两种 zip 结构，二者**几何参数完全一致**，仅 `pet.json` 字段详略不同：

| 维度 | 原生格式（app 导出） | petdex 简化格式（社区下载） |
|---|---|---|
| zip 内路径 | `pets/{id}/pet.json` + `pets/{id}/spritesheet.webp` | 根目录 `pet.json` + `spritesheet.webp` |
| 判定方式 | `pet.json` 同时含 `spriteSheet` 与 `states` | 否则按 petdex 处理 |
| 精灵图 | 标准 8 列 × 9 行，每帧 192×208 | 同左（1536×1872 基线） |
| frame 数来源 | 读 `states` 里每态 `frameCount` | 逐行扫 alpha 自动检测 |

> 几何对齐：单帧 **192×208 px**，列数恒为 **8**，行数**可变**（标准包 9 行 1872；Hatch Pet v2 为 11 行 2288，导入器两者皆兼容）。

---

## 二、精灵图网格规范（9 态行序）

**实测校准结论（2026-08-04，来源：真实 Hatch Pet v2 产物 `xiaoqing` 含 `validation.json`）**：

- 我们的 9 态行序，**与 Hatch Pet v2 生成器的前 9 行完全一致**（见下表），因此 Hatch Pet 包导入**无需重排**。
- Hatch Pet v2 实际为 **11 行**（1536×2288），第 10/11 行是 `look-000-to-157.5`、`look-180-to-337.5` 两个"张望"扩展态；本 app 无对应状态，导入时**自动忽略**。

| 行号 | 我们的 STATE_ORDER | Hatch Pet v2 生成器输出行序 |
|---|---|---|
| 0 | `idle` 待机 | `idle` 待机 ✅ 一致 |
| 1 | `running-right` 向右跑 | `running-right` 向右跑 ✅ 一致 |
| 2 | `running-left` 向左跑 | `running-left` 向左跑 ✅ 一致 |
| 3 | `waving` 挥手 | `waving` 挥手 ✅ 一致 |
| 4 | `jumping` 跳跃 | `jumping` 跳跃 ✅ 一致 |
| 5 | `failed` 失败 | `failed` 失败 ✅ 一致 |
| 6 | `waiting` 等待 | `waiting` 等待 ✅ 一致 |
| 7 | `running` 奔跑 | `running` 奔跑 ✅ 一致 |
| 8 | `review` 审阅 | `review` 审阅 ✅ 一致 |
| 9 | （无） | `look-000-to-157.5` 张望（忽略） |
| 10 | （无） | `look-180-to-337.5` 张望（忽略） |

制作规则：
- 每个状态占**一行**，帧从左往右排，单帧 **192×208**。
- 每行最多 **8 帧**（要 petdex/Codex 兼容就别超 8；原生格式上限 64，但跨生态会错位）。
- 不要在某状态中间留空帧：导入器逐行扫非透明像素，**遇连续 2 个空帧（alpha<1%）就截断**，后面的帧会被当成没有。

---

## 三、pet.json 字段

### 原生完整格式（app 导出，可被精确还原）
```json
{
  "schemaVersion": "1.0",
  "id": "shinchan-abc123",
  "name": "Shinchan",
  "description": "可选描述",
  "spriteSheet": {
    "file": "spritesheet.webp",
    "width": 1536,
    "height": 1872,
    "frameWidth": 192,
    "frameHeight": 208,
    "columns": 8,
    "rows": 9
  },
  "states": {
    "idle":        { "startRow": 0, "frameCount": 8, "fps": 12 },
    "running-right":{ "startRow": 1, "frameCount": 8, "fps": 12 },
    "running-left": { "startRow": 2, "frameCount": 8, "fps": 12 },
    "waving":      { "startRow": 3, "frameCount": 8, "fps": 12 },
    "jumping":     { "startRow": 4, "frameCount": 8, "fps": 12 },
    "failed":      { "startRow": 5, "frameCount": 8, "fps": 12 },
    "waiting":     { "startRow": 6, "frameCount": 8, "fps": 12 },
    "running":     { "startRow": 7, "frameCount": 8, "fps": 12 },
    "review":      { "startRow": 8, "frameCount": 8, "fps": 12 }
  },
  "defaultFps": 12,
  "createdAt": "2026-08-03T00:00:00.000Z",
  "updatedAt": "2026-08-03T00:00:00.000Z"
}
```

### 最简可用格式（手搓 zip 用，导入器认这个）
```json
{
  "id": "my-pet",
  "displayName": "我的宠物",
  "description": "可选",
  "spritesheetPath": "spritesheet.webp"
}
```

---

## 四、制作方法（两条路）

### 路径 A：在 app 内做（最稳，推荐）
1. 管理面板选宠物 → 每个状态（待机/向右跑/…/审阅）单独上传素材：支持 **PNG 序列、横条图、GIF、MP4 抽帧**。
2. 右侧「属性/导出」设好默认帧率。
3. 点 **导出 ZIP 宠物包** → 得到标准原生包，自己可再导入。
4. 想让包也能在 petdex/Codex 加载 → 勾 **Codex 兼容**（超 8 帧状态自动降采样到 8）。

### 路径 B：手搓 zip（有现成图/会画图）
根目录放两个文件再压缩：
```
my-pet.zip
├── pet.json          # 用上面「最简可用」写法
└── spritesheet.webp  # 按第二节表格的「我们行序」排布
```
导入即识别。注意帧数检测规则（连续 2 空帧截断，别留中间空帧）。

---

## 五、跨生态兼容（重要，务必看）

- 几何（192×208 / 8 列 / 每行最多 8 帧 / webp）与文件名（pet.json + spritesheet.webp）**两边一致**；Hatch Pet v2 为 11 行 2288，导入器已兼容。
- **Hatch Pet v2 包 → 本 app**：前 9 态行序完全一致，导入器优先读 `validation.json` 权威映射、自动品红抠图、忽略 2 个 look 扩展态，**现在可一键导入，零手动改动**（V2 #2 已落地）。
- **本 app 原生包 → petdex/Codex**：行序一致（均 idle…review），只需导出时勾 **Codex 兼容**（超 8 帧状态降采样）即可被外部 Codex Pet 加载。
- **petdex 社区早期 9 行包**：行序与本 app 一致，按行号导入即可；个别旧包若带品红背景，导入器自动抠图。

---

## 六、V2 待办清单

### 6.1 已知遗留（确定没做）
| 项 | 现状 | 阻塞分享？ |
|---|---|---|
| nsis 正经安装包 | 沙箱拦 electron-builder trash，未产出 | 不阻塞，便携版可用 |
| 「收起全部桌宠」走 IPC 同步到桌面宠物窗 | 面板只清自己空浮层，桌面宠物窗需右键退出隐藏 | 体验瑕疵，不阻塞 |
| 跨屏拖拽边界处理 / 边缘吸附 | 未做 | 纯体验增强 |
| 诊断用 console.log 清理 | 关键路径留过调试日志，待清理 | 不阻塞 |

### 6.2 V2 主题（基于「可以分享给别人用」目标）
> 用户已确认（2026-08-04）：**#1 一键分发、#2 宠物生态** 进 V2，待拆任务清单。

1. ✅ **一键分发** —— 解决 exe 无签名/SmartScreen 拦截，出正经安装器或代码签名。（已选）
2. ✅ **宠物生态** —— Hatch Pet v2 / petdex 包一键导入兼容已实现（v1.4.1）：导入器兼容 9 行/11 行精灵图、自动品红抠图、优先读 `validation.json` 权威映射、忽略 look 扩展态；内置宠物市场（拉取 petdex manifest）仍待做。
3. ⬜ **宠物制作向导** —— 现在只能 app 内逐态上传，无引导式拼图工具。
4. ⬜ **多宠物布局预设** —— 保存/切换一组桌面宠物布局。
5. ⬜ **设置面板** —— 缩放、气泡开关、开机自启（petdex 桌面端已有能力）。

> 注：以上 5 项由「分享给他人用」必然要补的能力反推。项目内暂无正式 V2 路线图文档，代码里的 "v2" 仅为 `ElectronBridge` 内部实现版本号。Hatch Pet 生成包与本 app 的兼容细节见 `docs/hatch-pet-tutorial.md`。

---

## 附：petdex / GitHub 来源速查
- GitHub：`crafter-station/petdex`（MIT，TypeScript）
- 官网：`https://petdex.dev`
- 社区宠物生产主渠道：**ChatGPT 桌面应用内置 Hatch Pet 技能**（`/pet` 生成精灵图 + pet.json，落盘 `~/.codex/pets/<name>/`）；详见 `docs/hatch-pet-tutorial.md`
- 分发命令：`npx petdex install <slug>` 安装、`npx petdex submit <dir>` 发布到社区
- 标准网格：8 列 ×（9 行 1872 / Hatch Pet v2 的 11 行 2288），每帧 192×208，webp/png 均可
