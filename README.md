# Codex Pet Studio

可自定义的桌面宠物 + 网页管理面板。支持多宠物独立窗口、9 态动画编辑、以及直接导入 ChatGPT Hatch Pet / Petdex 社区宠物包。

## 功能特性

- **多宠物独立窗口**：每只宠物一个独立窗口，可单独拖拽、缩放、关闭，互不干扰；关闭单只只关那只。
- **9 态动画系统**：idle / running / waving / jumping / failed / waiting / review 等状态独立编辑，可做细腻动作。
- **一键导入宠物包**：原生支持 ChatGPT Hatch Pet（`/pet` 生成）与 Petdex 社区包，零手动改动直接上桌。
- **多种素材来源**：PNG 序列、横条精灵图、GIF、MP4 抽帧都能用，自己拼也行。
- **导出分享**：面板一键导出标准 ZIP 宠物包，发给朋友即导即用。
- **内置宠物市场**：面板内直达 https://petdex.dev 逛社区宠物。
- **本地优先**：宠物与窗口布局本地保存，重启自动恢复。

![管理面板预览](docs/screenshots/main-panel.png)

## 下载与运行

在 GitHub Releases 下载 `Codex-Pet-Studio-vX.X.X-portable.zip`：

1. 解压到任意位置（建议英文路径，如 `D:\Apps\`）。
2. 双击 `Codex Pet Studio.exe` 即可，**无需安装、无需 Node.js**。

## 关于 Windows SmartScreen 提示

本软件是开源免费工具，发布版本**未做代码签名**（与绝大多数 GitHub 开源项目一致）。

首次运行时 Windows 可能弹出「Windows 已保护你的电脑 / SmartScreen」拦截，这**不是病毒**：

- 点击「详细信息」
- 再点击「仍要运行」

即可正常使用。若杀毒软件误报，请将本文件夹加入白名单。

## 怎么加宠物

- **Hatch Pet（ChatGPT 桌面应用）**：对话框输入 `/pet` 描述宠物，生成后把 `~/.codex/pets/<名字>/` 文件夹压成 zip，在面板「导入宠物包」里选中即可，**零手动改动**。
- **Petdex 社区包**：从 https://petdex.dev 下载的宠物包同样可直接导入。
- **自己拼**：在面板里逐状态上传 PNG 序列 / 横条图 / GIF / MP4 抽帧。
- **导出分享**：面板「导出 ZIP 宠物包」可得到标准包，方便发给别人。

详见 `docs/hatch-pet-tutorial.md` 与 `docs/pet-package-spec-and-v2.md`。

## 从源码构建（开发者）

### 前置环境

- **Node.js 18+**（推荐 20 LTS；Electron 31 已内置 Chromium，无需单独装浏览器）
- **Git**

### 步骤

```bash
# 1. 克隆仓库
git clone https://github.com/lyndemon12138/codex-pet-studio.git
cd codex-pet-studio

# 2. 安装依赖
npm install

# 3. 类型检查 + 打包前端到 dist/
npm run build

# 4. 直接启动桌面应用（开发调试用，无需打包）
npm run electron:start

# 5. 打包成可分发包
npm run pack           # 产出 nsis 安装器（release/ 下；未签名会有 SmartScreen）
npm run pack:portable  # 产出单文件便携版（解压即用）
```

### 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器（仅前端面板热更新） |
| `npm run build` | `tsc` 类型检查 + `vite build` 打包 |
| `npm run test` | 运行 vitest 单元测试 |
| `npm run electron:start` | 用本机 Electron 直接跑桌面端 |
| `npm run pack` | electron-builder 产出 nsis 安装器 |
| `npm run pack:portable` | electron-builder 产出便携版 |

> 注：未做代码签名的安装包在首次运行时会触发 Windows SmartScreen，按「详细信息 → 仍要运行」即可，详见上方说明。

## 更新日志

- **v1.4.4** — 交互总开关与关闭按钮优化：①「停止鼠标互动」升级为**全局总开关**，任意一只宠物操作 → 所有宠物窗口集体静默（主进程广播同步）；② 新增「⌨ 打字陪伴」独立开关，关掉时不触发奔跑动画；③ 修复打字陪伴开关只管动画、不管移动（关掉后宠物窗口仍会移动贴向当前窗口），现已统一为完全停在原地（不跑、不移动）；④ 关闭按钮（红×）默认隐藏，仅鼠标悬停宠物时显示、移开立即消失（瞬间切换），隐藏时不拦截画布单击；保留主动拖拽能力。
- **v1.4.3** — 鼠标交互 9 态触发接线：拖拽窗口 → 左右奔跑跟随；首次出现 → 挥手招呼；单击 → 跳跃；双击 → 出错受惊（failed）；打字时 → 奔跑去看当前使用的窗口；全屏 / 副屏 → 转头看向光标；连点 3 下 → 审阅（review），播完自动进入等待（waiting）；其余 → 待机（idle）。
- **v1.4.2** — Electron 桌面应用化：透明窗口常驻桌面，宠物作为独立桌面应用运行。
- **v1.4.1** — Hatch Pet / petdex 包一键导入兼容：支持 11 行精灵图（1536×2288）、自动品红背景抠图、优先读取 `validation.json` 权威映射、忽略扩展态。原 9 行包仍兼容。
- **v1.4** — 多宠物独立窗口、启动默认宠物、各宠物独立拖拽、关闭单只只关那只、重启恢复布局。

## 贡献指南

欢迎提交 Issue 和 Pull Request。

1. Fork 本仓库并克隆到本地。
2. 创建特性分支：`git checkout -b feature/你的功能`。
3. 安装依赖并启动开发：
   - `npm install`
   - `npm run dev` 仅前端面板热更新
   - `npm run electron:start` 直接跑桌面端调试
4. 提交前请跑 `npm run build` 与 `npm run test` 确保通过。
5. 向 `main` 分支发起 Pull Request，并在描述里说明改动目的。

> 说明：未做代码签名的打包产物在首次运行会触发 Windows SmartScreen（点「仍要运行」即可），属正常现象，不影响功能。

## 许可证

MIT。
