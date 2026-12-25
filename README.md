# Antigravity Theme · Nahida Heartflow（纳西妲 · 心流）

一套面向 **Google Antigravity App** 的「纳西妲 · 心流」主题与互动侧边栏插件包：包含纯草系高光浅薄荷主题、花神诞祭灵感动态壁纸，以及能随 AI 实时工作状态自动切换动作的侧边栏纳西妲陪伴面板。

---

## ✨ 包含内容

### 1. 纯草系高光浅色主题（`Nahida Heartflow`）
- **配色体系**：提取自花神诞祭的薄荷天空与草元素翠绿（`#ECFDF4` 背景 / `#0F3021` 正文 / `#127A48` 翠绿主色），全部正文、主按钮、强调色与代码注释均通过 **WCAG AA** 对比度校验（正文 ≥ 13.6:1，强调色 ≥ 4.6:1）。
- **首页与对话区动态 SVG 壁纸**：
  - 居中呈现纳西妲双手合十的正面剪影与草元素星芒高光（不显示五官细节，避免干扰阅读）；
  - 纯草绿 / 薄荷 / 纯白高光单一色系，融入花车拱廊、净善宫轮廓、垂挂星花藤蔓、梦境泡泡、浮空书卷、兰那罗、浮游草蕈兽与草晶蝶等动态光影元素；
  - 完整支持 `@media (prefers-reduced-motion: reduce)` 减少动态效果偏好。

### 2. 侧边栏 AI 状态互动面板（`纳西妲 · 心流陪伴`）
- 内置 **6 套统一绘本画风立绘**（`idle` / `thinking` / `reading` / `tool` / `writing` / `delegate`），在面板内做无缝淡入切换。
- 通过全局生命周期 **Hooks**（`hooks.json`）与对话日志校准，实时跟随当前对话的 AI 状态切换动作：

| AI 当前状态 | 触发事件 / 工具类型 | 纳西妲动作 |
| :--- | :--- | :--- |
| 思考规划 | `PreInvocation` / `PostToolUse` | ✨ 思考推演 |
| 查阅资料 | 读文件、搜索、查看资源等工具 | 📖 翻阅典籍 |
| 执行工具 | 运行命令、调用通用工具等 | 🔮 摆弄道具 |
| 编写起草 | 写文件、修改代码、更新步骤等工具 | ✒️ 运笔起草 |
| **派遣子代理** | `invoke_subagent` / `run_workflow` / `swarm` / `post_message` / `swarm_wait` / 后台子任务运行中 | 🌱 **派遣兰那罗与须弥六大学派**（按子代理角色自动播报知论/因论/妙论/素论/明论/生论派学者与兰那罗） |
| 待机休整 | `SessionStart` / `Stop`（全部任务结束） | 🌿 心流宁静 |

- **全对话便捷入口**：
  - 每个新对话开启时通过 `SessionStart` 自动附带一行零上下文消耗的一键开关链接；
  - 支持在任意对话输入 `/nahida` 或说「打开纳西妲」直接唤出面板；
  - 面板底部自带 6 个动作手动预览按钮与「自动跟随」开关，并按对话 ID 隔离多对话状态；存在活跃子代理或 Swarm 成员时，底部 `🌱 派遣` 按钮会实时显示活跃数量徽章。

### 3. 兰纳罗派遣总览（`v1.2.0` 新增 / `v1.3.0` 全面中文化与异步翻译）
- **可点击兰纳罗光环**：当面板处于 `delegate`（派遣）动作（实时同步或手动预览均可）时，立绘右侧兰那罗与须弥学派徽章光环会自动对齐显示柔和的草元素流光可点击热区，点击即可平滑进入面板内集成的 **「兰纳罗派遣总览」** 视图（点击 `← 返回纳西妲` 或按 `Esc` 随时返回）。
- **统一追踪 `/swarm` 与常规 `invoke_subagent` 子代理**：
  - 自动发现当前对话所属的 Swarm（无论当前对话是协调者还是任意成员）与常规 `invoke_subagent` 子代理，自动去重且严格只读；
  - 支持 **6 款统一绘本风兰那罗立绘** 按角色语义映射六大学派与巡林护卫：`arama`（生论派 · 兰罗摩 / 协调者与通用）、`araraka`（知论派 · 兰拉迦 / 调研与审计）、`arapacati`（妙论派 · 兰帕卡提 / 美术与前端 UI）、`arabalika`（因论派 · 兰巴力迦 / 网页与探索）、`aramani`（素论派 · 兰玛尼 / 代码、后端与测试验证）、`arafungus`（巡林护卫 · 护林小蕈兽 / `monitor` 与助手）；
  - 实时呈现每个成员的 **状态动效**（`working` 跃动星芒、`waiting` 轻晃打盹 `Zzz`、`needs_you` 翠金呼唤光环、`done` 柔光完成徽章、`error` / `killed` / `canceled` 柔和状态提示）、**当前正在执行的具体步骤**、步数与未读计数；点击卡片即可通过侧边栏原生跳转一键打开对应子代理对话；
  - 在 `/swarm` 模式下同步展示 **蜂群目标与线程进度卡片**（读取 `plan.json` / `view.json`），并提供 **`🌱 兰纳罗成员` / `📜 留言板`** 切换标签页，实时呈现带兰那罗头像、`@提及` 与 `✓ 已完成` 标记的协作留言板。
- **兰纳罗花名中文化与纯展示层异步翻译（`v1.3.0` 新增）**：
  - **兰纳罗花名为主的全中文命名**：成员卡片与留言板均默认展示须弥风格中文名（如 `兰罗摩 · 协调`、`兰玛尼 · 后端`、`兰帕卡提 · 前端`、`兰伽卢 · 验收`、`兰那库拉 · 美术`、`护林小蕈兽 · 巡守`），配合 `蜂群` 徽章、`✓ 已完成` 状态签与中文 `@提及`（悬停提示原始英文代号）；
  - **纯展示层异步翻译引擎（仿 `dsh-think-translate` 架构）**：严格只读、零模型上下文污染；内置代码块/文件路径/`@提及`/`#序号`/`[done]` 占位保护、批次限流与本地持久化 LRU 缓存；
  - **一键「译 / 原」切换与「⚙ 翻译设置」弹窗**：顶栏一键在中文译文与原始文本间瞬时切换（零额外网络请求）；设置弹窗支持 **自动免费多源回退（免配置）**、**本地 Ollama**、**OpenAI 兼容接口** 与 **仅汉化名字（关闭内容翻译）**，并提供连接测试、清空缓存与密钥脱敏保护。

---

## 📦 安装方式（Windows / macOS / Ubuntu）

插件已内置跨平台钩子启动器（Windows 自动走 `hooks/run_hook.cmd`，macOS / Ubuntu 自动走 `hooks/run_hook.sh`），克隆到全局插件目录 `~/.gemini/config/plugins/nahida-heartflow` 后即可开箱使用，无需修改配置。

### Windows（PowerShell）

```powershell
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.gemini\config\plugins" | Out-Null
git clone https://github.com/JoeXuan123/antigravity-theme-nahida.git "$env:USERPROFILE\.gemini\config\plugins\nahida-heartflow"
```

### macOS（Terminal / zsh）

```bash
mkdir -p ~/.gemini/config/plugins
git clone https://github.com/JoeXuan123/antigravity-theme-nahida.git ~/.gemini/config/plugins/nahida-heartflow
chmod +x ~/.gemini/config/plugins/nahida-heartflow/hooks/run_hook.sh
```

> 若系统未安装 `node`，`run_hook.sh` 会自动检测 Homebrew（`/opt/homebrew/bin/node`、`/usr/local/bin/node`）以及 `/Applications/Antigravity.app` 内置的 Electron Node 运行时；如将 Antigravity 安装在自定义路径，建议通过 `brew install node` 安装 Node.js（≥ 18）。

### Ubuntu / Linux（Bash）

```bash
mkdir -p ~/.gemini/config/plugins
git clone https://github.com/JoeXuan123/antigravity-theme-nahida.git ~/.gemini/config/plugins/nahida-heartflow
chmod +x ~/.gemini/config/plugins/nahida-heartflow/hooks/run_hook.sh
```

> 若系统未预装 `git` 或 `node`（推荐 Node.js ≥ 18），可先执行：
> ```bash
> sudo apt update && sudo apt install -y git nodejs
> ```
> `run_hook.sh` 也会在找不到系统 `node` 时自动回退检测 `/usr/share/antigravity/antigravity`、`/opt/Antigravity/antigravity` 等内置运行时。

### 更新插件

已安装后如需拉取最新版，在对应目录执行：

```bash
# macOS / Ubuntu
git -C ~/.gemini/config/plugins/nahida-heartflow pull --ff-only
```

```powershell
# Windows (PowerShell)
git -C "$env:USERPROFILE\.gemini\config\plugins\nahida-heartflow" pull --ff-only
```

---

## 🚀 启用步骤

1. **刷新或重启 Antigravity App**（若插件列表或侧边栏尚未刷新缓存）。
2. **应用浅色主题**：打开左侧 **Plugins → Installed → 纳西妲 · 心流 (Nahida Heartflow)**，在 **Themes** 中点击 **Nahida Heartflow** 的 **Apply**（随时可在 **Settings → Appearance → Preset** 切回 `Default`）。
3. **打开右侧互动面板**：
   - 展开窗口右上角右侧边栏，点击顶部 **+** 选择 **纳西妲**；
   - 或在任意本地对话中输入 `/nahida` 点击返回的面板胶囊。

> **跨端范围说明**：浅色主题与动态壁纸属于桌面客户端外观，在所有对话界面中均生效；右侧实时状态联动面板依赖本地 Hooks 与本地 Sidecar，适用于本机对话及 Remote Control 会话，不支持云端隔离沙箱（Remote Agents）事件监听。

---

## 📁 目录结构

```text
.
├── plugin.json                        # 插件清单
├── hooks.json                         # 跨平台生命周期钩子配置
├── themes/
│   └── nahida-heartflow.json          # 浅色主题配色、语法高亮与壁纸映射
├── assets/
│   ├── logo.svg                       # 插件图标
│   ├── home-heartflow.svg             # 首页动态壁纸
│   ├── chat-heartflow.svg             # 对话区动态壁纸
│   └── chat-column-aura.svg           # 阅读列边缘流光
├── hooks/
│   ├── run_hook.cmd                   # Windows 钩子启动器
│   ├── run_hook.sh                    # macOS / Ubuntu 钩子启动器
│   └── update_state.mjs               # AI 状态与六大学派派遣映射脚本
├── sidecars/
│   └── nahida_companion/              # 侧边栏互动面板服务端与前端
│       ├── sidecar.json
│       ├── package.json
│       ├── main.mjs
│       ├── dispatch_data.mjs          # Swarm 与子代理实时状态/留言板只读聚合模块
│       ├── translator.mjs             # 纯展示层异步中文化翻译与本地缓存引擎
│       ├── index.html
│       ├── styles.css
│       ├── app.js
│       └── assets/                    # 6 套纳西妲动作立绘（WebP）
│           └── aranara/               # 6 套绘本风兰那罗立绘（arama/araraka/arapacati/arabalika/aramani/arafungus）
├── skills/
│   └── nahida/SKILL.md                # /nahida 快捷唤出技能
└── rules/
    └── AGENTS.md                      # 面板唤出全局规则
```

---

## ⚠️ 非官方同人二创声明

本项目为个人爱好者制作的非官方同人二次创作主题与界面扩展，与米哈游（miHoYo / HoYoverse）及 Google Antigravity 官方均无隶属或授权关系。

- 角色「纳西妲（Nahida）」及相关世界观元素版权归属原著作权方 **miHoYo / HoYoverse** 所有。
- 仓库内图像素材为基于同人创作目的生成的衍生视觉素材，仅供个人学习与非商业交流体验，**禁止用于任何商业用途**。如涉及版权方权益问题，请联系仓库维护者及时处理或下架。
