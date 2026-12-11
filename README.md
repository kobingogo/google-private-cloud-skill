# Google AI Pro · 24 小时一人 AI 生产引擎 Skill (`google-private-cloud`)

[![CI](https://github.com/kobingogo/google-private-cloud-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/kobingogo/google-private-cloud-skill/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/version-v1.3.1-blue.svg)](./CHANGELOG.md)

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

> **请完整下载 https://github.com/kobingogo/google-private-cloud-skill 整个仓库（含 `references/`），安装到我的全局 Skills 目录（`google-private-cloud`）。安装完成后立即读取其中的 `SKILL.md`，先采访我 3 个问题，再按规矩帮我把 5TB 私有云底盘和说明书建起来。**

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

## 装完后，日常只需说这 3 句大白话（+ 1 句选配保洁）

| 你想做什么 | 直接发给 Agent | 后台自动执行的防翻车护栏 |
| :--- | :--- | :--- |
| **首次建库 + 写说明书** | （安装时自动触发）`把 5TB 私有云底盘和说明书建起来` | 先采访 3 题、按父目录 ID + `trashed=false` 查重防副本、已有非空说明书不覆盖、移动受限时自动降级吐直链 |
| **10 分钟出带出处骨架** | `帮我拉一份「XXX」的大纲`（或 `写 90 秒竖屏 / 5 分钟横屏视频脚本`） | 工作区三态自检、两阶段防爆额（>5MB 或 >50 页 / 扫描件交 Notebook）、专抓 Delta；视频模式自动控字输出 **双 3 秒钩子 + 提词器纯口播稿 + A/B-Roll 分镜花字表** |
| **0 额外成本配图辅助** | `把刚定稿的大纲画成 16:9 架构图` | 产物统一落盘 `03_思考与成品库` 不脏根目录、模块精炼 <=15 字、白底瑞士极简/深色暗夜 HTML/SVG 视觉稿 + Notebook Studio 提示 |
| **周日 2 分钟复盘进化** | `做本周记忆蒸馏`（可顺带贴一句本周作品复盘） | 仅扫根目录直属文档防漏隐私、把漏归档散步笔记移入 `03_思考与成品库`、按需置顶 `【认知修正：旧 → 新】` 在第 ③ 段、先归档后写入 + 回读防截断 |
| **选配 · 顺手理乱文件** | `帮我整理一下知识池里没按日期命名的文件` | 跳过系统隐藏文件与锁文件、`.pdf`/`.md` 本地改名强锁扩展名、原生云端文档按 `fileId` 走云端改名且绝不加 `.gdoc` 后缀、零覆盖零删除 |

---

## 仓库目录结构

```text
google-private-cloud-skill/
├── SKILL.md                  # 5 条工作流 + 7 道防翻车门禁（v1.3.1，Agent 读取入口）
├── CHANGELOG.md              # 版本迭代记录
├── LICENSE                   # MIT 开源协议
├── references/
│   ├── guardrails.md         # 踩坑对照表 + 配套 3 张复制即用短卡
│   └── video-script-guide.md # 口播与视频脚本专项生产规范（字数时长控拍 + 提词器稿 + A/B-Roll 分镜表）
├── extras/
│   └── ios-clipper/          # 【极客彩蛋 v1.3.1】并发锁 + 主键去重 + 并发拉图 + 4 积木 iPhone 快捷指令，三模式落盘
├── tests/
│   └── ios_clipper.test.mjs  # 零依赖 Node 回归测试套件（覆盖并发锁、主键去重、SSRF 与解析边界）
└── .github/workflows/
    └── ci.yml                # GitHub Actions 自动化回归与隐私守卫流水线
```

## 开源协议

[MIT License](./LICENSE) — 欢迎 Fork、二次定制成你自己的个人工作流，点个 Star 支持开源共建。
