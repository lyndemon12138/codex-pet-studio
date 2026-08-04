# Codex / ChatGPT「Hatch Pet」技能使用教程：从零拿到宠物包 zip

> 目标：讲清楚用 Hatch Pet 技能需要准备什么、怎么操作、最后怎么拿到一个标准宠物包 zip。
> 适用对象：想快速生成一只 9 态动画桌宠、并（可选）导入到「Codex Pet Studio」或分享到 Petdex 社区的人。

---

## 一、这个技能是什么 / 前置条件

**Hatch Pet** 是 **ChatGPT 桌面应用** 内置的一个技能（skill）。你输入一句话描述，它就生成一只 9 态动画桌宠，自动落盘到本机 `~/.codex/pets/<name>/`，产物是 `pet.json` + `spritesheet.webp` 两个文件。

注意它和网页版 ChatGPT 不一样：必须在**桌面应用**里用，因为产物要写进本机文件夹、并且能在客户端里直接当宠物跑。

### 需要准备的东西
1. **ChatGPT 桌面应用**（macOS / Windows / Linux 均可），已登录账号。
2. **能调用图像生成的订阅**：Hatch Pet 内部用图像模型画精灵图，通常需 **Plus / Pro / Enterprise** 之一（免费版大概率没有该技能或无法生成）。
3. 几十 MB 磁盘空间 + 联网。
4. （仅当你想分享到社区时才需要）**Node.js + npx**，用于 `npx petdex submit`。
5. （可选）**参考图**：比如你家猫/狗的照片、想复刻的角色，对话里直接上传即可让 AI 照着生成。

---

## 二、操作步骤

### 1. 安装技能
打开 ChatGPT 桌面应用 → 顶部导航栏 **Skills** → 搜索 **Hatch Pet** → 安装。

### 2. 孵化宠物
在对话框输入 `/pet`，然后用自然语言描述你想要的宠物。

- 中文描述示例（具体化胜过大词）：
  - "一只会写代码的橘猫，戴黑框眼镜，蓬松尾巴，慵懒但专注的氛围"
  - "一个软乎乎的白色小海豹，圆眼睛，微笑，治愈系 kawaii 风格"
- 技巧：给"工程可执行"的细节。`tiny black dot eyes` 比 `cute eyes` 更不容易跑偏；`fluffy, marshmallow-like body` 能锁定体积感。
- 可上传参考图："照这张照片生成一个像素风桌宠"。

### 3. 等待生成
技能会输出精灵图 + 9 态动画，并自动写入 `~/.codex/pets/<name>/`。无需你手动拼图。

### 4.（可选）本地预览
重启 ChatGPT 桌面应用 → `Settings → Appearance → Pets` → 在 **Custom pets** 下点 **Select** 激活，宠物会浮在屏幕上。之后用 `/pet` 可再次唤醒 / 收起。

### 5. 拿到 zip（重点）
打开文件管理器，进入：

```
Windows:  C:\Users\<你的用户名>\.codex\pets\<name>\
macOS:    ~/.codex/pets/<name>/
Linux:    ~/.codex/pets/<name>/
```

文件夹里就是：

```
<name>/
├── pet.json
└── spritesheet.webp
```

**把整个文件夹压缩成 zip，这就是"标准宠物包 zip"。** 不需要任何额外工具。

---

## 三、你拿到的精灵图长什么样（产物规格，实测校准）

> ⚠️ 下方规格来自对一个真实 Hatch Pet 产物的逐项校验（含 `validation.json`），与早期传闻不同，**以本表为准**。

| 项目 | 规格 |
|---|---|
| 画布尺寸 | **1536 × 2288 px**（Hatch Pet v2，`spriteVersionNumber: 2`） |
| 网格 | **8 列 × 11 行**，共 88 格 |
| 单帧 | **192 × 208 px** |
| 背景 | **RGBA 透明**（实测无品红残留；个别旧版可能品红，导入器已自动抠图） |

**11 个动画状态（按行从上到下，第 0~8 行即本 app 的 9 态）：**

```
行0  idle            待机
行1  running-right   向右跑
行2  running-left    向左跑
行3  waving          挥手
行4  jumping         跳跃
行5  failed          失败
行6  waiting         等待
行7  running         奔跑
行8  review          审阅
行9  look-000-to-157.5   张望（0°→157.5°）  ← 扩展态，本 app 暂无对应状态
行10 look-180-to-337.5   张望（180°→337.5°）← 扩展态，本 app 暂无对应状态
```

**关键结论（省流版）：**
- 前 9 行状态名与本 app 的 `STATE_ORDER` **完全一致**（idle…review），不需要任何重排。
- 第 10/11 行是两个"张望"扩展动画，本 app 没有对应状态，**导入时自动忽略**，不影响使用。
- 包里通常还带 `validation.json`：内含每格 `(state,row,column)` 的权威映射，本 app 导入时优先采用它，比"逐格扫 alpha"更准。

> 注：早期 Hatch Pet 的旧版（9 行 1872）也曾存在，导入器两种都兼容。

---

## 四、关键：怎么用进「Codex Pet Studio」（咱们这个 app）

**好消息（V2 #2 已落地）：Hatch Pet 生成的包现在可以直接拖进 app「导入宠物包」，零手动改动。** 之前文档里写的两大"坑"经实测已不成立：

### 原来的坑 1：背景品红 → 已不是问题
- 实测 Hatch Pet v2 产出的是 **RGBA 透明背景**（品红像素≈0），无需抠图。
- 即便极少数旧版带品红，导入器也已内置 **自动品红抠图**（把 #FF00FF 转透明），所以带品红包也能直接进。

### 原来的坑 2：9 态行序错位 → 已不是问题
- 实测 Hatch Pet v2 的**前 9 行状态名与本 app 完全一致**（idle / running-right / running-left / waving / jumping / failed / waiting / running / review），根本不用重排。
- 导入器会优先读取包内 `validation.json` 的 `(state,row,column)` 权威映射来切帧，比"逐格扫 alpha"更精准；没有 validation.json 时回退到"行号 i 对应 STATE_ORDER[i]"同样正确。

### 操作步骤（现在）
1. ChatGPT 桌面应用里 `/pet` 生成宠物 → 产物在 `~/.codex/pets/<name>/`。
2. 把该文件夹压成 zip（或直接拿现成 zip）。
3. 在 Codex Pet Studio 面板点 **导入宠物包** → 选中 zip → 预览 → 确认导入。宠物即出现，9 态全部正确。
4. （进阶）若想把它当"标准原生包"反复用，可在 app 里再**导出 ZIP**，得到本 app 原生的 `pets/{id}/pet.json + spritesheet.webp` 包。

---

## 五、（可选）分享到 Petdex 社区

- **网页**：把 `~/.codex/pets/<name>` 文件夹或 zip 拖到 https://petdex.dev/submit ，填名发布；过审后别人 `npx petdex install <slug>` 就能装。
- **命令行**：`npx petdex login` → `npx petdex submit ~/.codex/pets/<name>`。
- **限制**：10 次 / 24h；精灵图 ≥ 256×256（建议 1536×1872）。

---

## 六、一句话总结
装 Hatch Pet 技能 → `/pet` 描述宠物 → 等它落到 `~/.codex/pets/<name>/` → 压缩该文件夹即得宠物包 zip。**进 Petdex 生态零改动；进 Codex Pet Studio 现在也零改动（V2 #2 已支持 Hatch Pet v2 的 11 行格式 + 自动品红抠图 + validation.json 权威映射）。**
