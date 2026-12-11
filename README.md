# Google AI Pro · 24 小时一人 AI 生产引擎 Skill (`google-private-cloud`)

[![CI](https://github.com/kobingogo/google-private-cloud-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/kobingogo/google-private-cloud-skill/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/version-v1.3.3-blue.svg)](./CHANGELOG.md)

只靠一张 **Google AI Pro** 订阅（5TB 开放底盘 + Antigravity 桌面 Agent + Gemini Notebook / Live / Scheduled Actions），不写代码、不买额外笔记与同步软件，跑通一套 **「自动选题雷达 → 研报播客消化 → 散步观点碰撞 → 10 分钟出带出处长文/视频脚本 → 视觉化一鱼多吃 → 周日复盘进化」** 的 24 小时一人 AI 生产引擎。

装完本 Skill 后，日常只需发 **3 句大白话**（外加 1 句选配保洁口令），全部防翻车工程护栏都在后台静默兜底。

> **架构定位说明（底盘与文风解耦）**：本 Skill 在整条创作链路中扮演 **「底层记忆与弹药库总控」**——专注把 5TB 资料、1,500 字《个人说明书》与真实出处稳稳托到 **80 分不瞎编的原料骨架**，不强行锁死文风；从 80 分骨架打磨成 95 分爆款成文，可按个人手感改写或无缝接力给任意专职写作风格 / 编剧 Skill。

---

## 前置准备（5 分钟一次配好）

1. **安装 Google 云端硬盘桌面版（Google Drive for Desktop）**：登录你的 Google AI Pro 账号，在设置中开启 **「流式传输文件（Stream files）」**（不占本机硬盘，macOS 默认挂载在 `~/Library/CloudStorage/GoogleDrive-*/My Drive`，Windows 默认为 `G:\我的云端硬盘`）。
2. **配置桌面 Agent 云端插件**：
   - **Antigravity 用户（开箱即用）**：在「设置 → 通用」建议切到「日常工作（Knowledge Work）」极简布局，并在左侧 `Customizations → Marketplace` 装好 Google 官方的 `Google Drive` 与 `Google Docs` 插件。
   - **Claude Code 用户**：先按 [Google 官方 `gwscli` 文档](https://developers.google.com/workspace/guides/cli) 完成授权登录（或接入具备读写权限的 Google Drive/Docs MCP）即可同样兼容。

---

## 一句话安装（支持 Antigravity / Claude Code）

打开新对话（先不用打开文件夹），直接复制发送这一句：

> **请完整下载 https://github.com/kobingogo/google-private-cloud-skill 整个仓库（含 `scripts/` 与 `references/`），安装到我的全局 Skills 目录（`google-private-cloud`）。安装完成后立即读取其中的 `SKILL.md`，先采访我 3 个问题，再按规矩帮我把 5TB 私有云底盘和说明书建起来。**

> 提示：本 Skill 的 `scripts/` 仅使用 Python 3.8+ 标准库（零额外依赖）；若你的电脑未装 Python（例如部分 Windows 环境），全部工作流仍会自动无缝回退到纯指令护栏，不影响开箱使用。

安装过程中对弹出的权限确认框核对无误点允许即可；Antigravity 用户可点左侧 `Customizations → Skills` 确认列表已出现 `google-private-cloud`。

<details>
<summary>无 git 环境手动 ZIP 安装 / CLI 安装方式（点开查看）</summary>

- **命令行一行安装（已装 Node.js）**：
  ```bash
  npx skills add kobingogo/google-private-cloud-skill
  ```
- **Windows / 无 git 手动下载 ZIP**：
  1. 点右上角绿色按钮 `Code → Download ZIP` 并解压；
  2. 将解压后**直接包含 `SKILL.md` 的那一层文件夹**重命名为 `google-private-cloud`（务必确认最终路径是 `.../skills/google-private-cloud/SKILL.md`，不要多套一层 `google-private-cloud-skill-main/`）；
  3. 移入对应全局 Skills 目录后重启软件：
     - **Antigravity（macOS / Linux）**：`~/.gemini/config/skills/google-private-cloud/`
     - **Antigravity（Windows）**：`%USERPROFILE%\.gemini\config\skills\google-private-cloud\`
     - **Claude Code（macOS / Linux）**：`~/.claude/skills/google-private-cloud/`
     - **Claude Code（Windows）**：`%USERPROFILE%\.claude\skills\google-private-cloud\`

</details>

---

## 装完后，日常只需说这几句大白话

| 你想做什么 | 直接发给 Agent | 后台自动执行的确定性护栏（v1.3.3） |
| :--- | :--- | :--- |
| **一键环境体检（新增）** | `体检私有云` / `跑一下 doctor` | 运行 `scripts/doctor.py` 出红绿灯报告：查 ZIP 套壳、命中 `01_个人与家庭档案` 直接 `exit 2` 硬拦、查说明书新鲜度心跳与 `_INDEX.md` / `_inbox_urls.md` 积压 |
| **首次建库 + 写说明书** | （安装时自动触发）`把 5TB 私有云底盘和说明书建起来` | 先采访 3 题、按父目录 ID + `trashed=false` 查重防副本、已有非空说明书不覆盖、移动受限时自动降级吐直链 |
| **10 分钟出带出处骨架** | `帮我拉一份「XXX」的大纲`（或 `写 90 秒竖屏 / 5 分钟横屏视频脚本`） | `scan_vault.py` 结合 `02/_INDEX.md` 两阶段防爆额、专抓 Delta；视频模式输出双 3 秒钩子 + 提词器稿 + A/B-Roll 分镜表；**文末附顺风车心跳防弃坑** |
| **0 额外成本配图辅助** | `把刚定稿的大纲画成 16:9 架构图` | 产物统一收进 **`03_思考与成品库/visuals/`** 不混堆文字稿、模块精炼 <=15 字、白底瑞士极简/深色暗夜 HTML/SVG 视觉稿 + Notebook Studio 提示 |
| **周日进化 / 30 秒救火** | `做本周记忆蒸馏`（超两周可喊 `30 秒快速蒸馏`） | 仅扫根目录防漏隐私、**写入前跑 `lint_manual.py` 硬校验**（字数/结构/禁用词/UTF-16 Emoji）、按季度归档至 `历史归档_YYYY_Q*` + 回读防截断 |
| **选配 · 顺手理乱文件** | `帮我整理一下知识池里没按日期命名的文件` | `plan_rename.py` 默认干跑（跳过 `_INDEX.md` / `_inbox_urls.md` 与锁文件）、支持 `--plan-json` 执行定制语义名、实文件强锁扩展名、云端指针绝不本地 `mv`、改完自动 `--sync-index` |
| **选配 · 消费待抓队列** | `消费待抓队列`（微信/小红书/抖音/B站/YouTube） | 工作流 4B 每次批抓 `<= 5` 条，优先调 `Agent-Reach` / `yt-dlp` 落标准 `.md`，失败标 `[!]` 防死循环，抓完单写手原子刷新 `_INDEX.md` |

---

## 仓库目录结构

```text
google-private-cloud-skill/
├── SKILL.md                  # 6 条工作流（0–5）+ 7 道门禁 + 顺风车心跳（v1.3.3，Agent 读取入口）
├── CHANGELOG.md              # 版本迭代记录
├── LICENSE                   # MIT 开源协议
├── scripts/                  # 【v1.3.2 新增】零依赖 Python 确定性工程脚本（防长对话规则衰减）
│   ├── doctor.py             # 工作流 0 一键红绿灯体检（套壳 / 三态隔离 exit 2 / 说明书心跳）
│   ├── scan_vault.py         # 阶段一元数据扫描 + 大 PDF/扫描件识别 + 02/_INDEX.md 增量维护
│   ├── lint_manual.py        # 说明书写入前硬校验（<=1,500 字 / 三段结构 / 禁用词 / UTF-16 Emoji）
│   └── plan_rename.py        # 知识池保洁干跑规划器（实文件强锁扩展名、云端指针零本地 mv）
├── references/
│   ├── guardrails.md         # 踩坑对照表 + 配套 3 张复制即用短卡（含周日早报 3 条进化草案）
│   └── video-script-guide.md # 口播与视频脚本专项生产规范（字数时长控拍 + 提词器稿 + A/B-Roll 分镜表）
├── extras/
│   └── ios-clipper/          # 【极客彩蛋 v1.3.3】网页/X 双源高可用容灾 + mode="memo" 语音速记（替代 flomo）+ _inbox_urls.md 队列
├── tests/
│   ├── ios_clipper.test.mjs  # 零依赖 Node 回归测试套件（21 组：双源容灾 / memo 速记 / 并发锁 / 去重 / SSRF / YouTube / 队列）
│   └── test_scripts.py       # 零依赖 Python 单元测试套件（覆盖 4 个确定性脚本全边界）
└── .github/workflows/
    └── ci.yml                # GitHub Actions 自动化 Node + Python 回归与隐私守卫流水线
```

## 开源协议

[MIT License](./LICENSE) — 欢迎 Fork、二次定制成你自己的个人工作流，点个 Star 支持开源共建。
