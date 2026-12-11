# iOS 快捷指令一键剪藏器 v1.3.2（零改代码 · YouTube 极速入队 + `_inbox_urls.md` 队列 + 9KB 安全去重）

本目录提供一套经过实测的 **iPhone 移动端收口方案**，直接绕开 X 网页 `⌘P` 丢图/带边栏、手拖粘乱格式，以及 iOS「文件」App 沙盒无法静默写入 Google Drive 子目录的限制。

**v1.3.2 核心升级：全平台零漏链收口 + 单写手防冲突 + 紧凑 9KB 安全去重**
基于你 Google 账号免费自带的 **Google Apps Script**（[Code.gs](./Code.gs)），在并发锁、`x:<statusId>` / `yt:<videoId>` / URL 哈希跨月主键去重（严格压在 GAS 9KB `ScriptProperties` 上限内）、`UrlFetchApp.fetchAll()` 并发拉图、中文口令安全提链与全链路 SSRF 防护基础上，新增：
1. **YouTube 极速收口（+ 可选字幕提取）**：默认直走 `oEmbed` 1 秒取标题写入 `02_个人知识池/_inbox_urls.md`（交桌面 `yt-dlp` / Gemini Notebook 消化，绝不因机房 IP 撞 BotGuard 耗光 iOS 超时）；极客可把顶部 `YOUTUBE_INLINE_CAPTIONS` 设为 `true` 尝试在线拉取中/英公开字幕（失败仍优雅入队）。
2. **`_inbox_urls.md` 跨平台待抓队列**：分享 **微信公众号 / 小红书 / 抖音 / B 站 / 知乎 / 微博**（或 JSON 显式传 `"mode": "inbox"`）时，跳过必撞登录墙的盲爬，1 秒按精确行去重追加到 `02_个人知识池/_inbox_urls.md`（`- [ ] 日期 | [平台] 标题 | URL`），坐回电脑一句「消费待抓队列」即可触发工作流 4B 批抓进池。
3. **单写手索引防冲突**：为避免与桌面端 `scripts/scan_vault.py --sync-index` 双端并发覆写产生 Drive 冲突副本，`CONFIG.UPDATE_INDEX` 默认为 `false`（由桌面单写手原子刷新 `_INDEX.md`；纯手机无桌面用户可手动开启）。

顶部 1 行 `OUTPUT_MODE` 自由切换：

| `OUTPUT_MODE` 档位 | 生成产物 | 最适合谁 |
| :--- | :--- | :--- |
| **`'markdown'`（默认推荐·零冗余）** | 直接在 `02_个人知识池/` 生成带 YAML 头的标准 **`.md`** | **全平台通用**：Antigravity / Claude Code / `tobi/qmd` 本地秒读免插件限流，Obsidian 打开即用，Notion / 飞书一键导入 |
| **`'gdoc'`** | 仅生成内嵌封面与正文实图的**原生 Google 文档** | **纯 Google AI Pro / NotebookLM 极简党**（云盘弹窗直勾听播客，永久离线内嵌实图） |
| **`'both'`** | `02_个人知识池/` 生成原生 Google 文档 + `markdown/` 子目录存同名 `.md` | **双栖用户**：手机 Notebook 直勾文档，电脑 Agent / Obsidian 读 `.md`（内置图片内存缓存，每张图只下载一次） |
| **`'inbox'`**（请求参数临时覆盖） | 直接追加到 `02_个人知识池/_inbox_urls.md` 待抓队列 | 手机上只想 1 秒把链接扔进待办队列、回电脑统一深抓的场景 |

配套图片防裂开关 **`MD_IMAGE_MODE`**：
- `'remote_url'`（默认，最适合 **Notion 导入** / 单文件轻量保存）：`.md` 保留原图 URL，导入 Notion 自动拉图渲染；
- `'drive_assets'`（最适合 **Obsidian 本地离线归档**）：自动把封面与全部配图一并下载到 `assets/<文章slug>/` 并写无空格相对路径（`./assets/.../cover.jpg`），哪怕原帖被删、图床失效依然永久图文完好。

> **隐私与安全边界说明**：脚本本身与生成的文档/图片完全存放在你自己的 Google 账号下；但为了免登录提取公开内容，代码会将公开 X 链接发往第三方 `api.fxtwitter.com`，将公开普通网页链接发往第三方 `r.jina.ai` 解析。**因此仅用于剪藏公开内容，严禁剪藏公司内网、私密文档或带 `?token=`/`?sig=`/`@` 鉴权信息的链接**（`Code.gs` 已内置私网与敏感参数拦截）。

---

## 一、2 分钟部署 Google Apps Script 私有剪藏接口（零改代码，只需做 1 次）

### 第 1 步：建项目并粘贴代码（一行不用改）
1. 电脑浏览器登你的 Google 账号，打开 `https://script.google.com`，点左上角「新建项目」。
2. 把默认代码全删掉，把同目录的 [Code.gs](./Code.gs) 完整粘贴进去，项目名改为 `PrivateCloud-Clipper`，按 `⌘S / Ctrl+S` 保存。
   > **完全不用手动改口令！**（如只想存 Markdown 或想改用 `drive_assets` 离线图库，可按需改顶部 `OUTPUT_MODE` / `MD_IMAGE_MODE`；其余全部保持默认，连 `00_AI_工作台/02_个人知识池` 未建时也会自动创建。）

### 第 2 步：点 1 下 `initClipper` 自动生成口令 + 真机冒烟
1. 在编辑器顶部函数下拉栏选 **`initClipper`**，点 **「运行」**。
2. 首次运行会弹出 Google 账号授权提示：点「审查权限」→ 选你的 Google 账号 → 若提示「未验证应用」，点左下角灰色小字「高级」→「转至 PrivateCloud-Clipper（不安全）」→ **务必勾选最上方「全选」复选框**（云盘 + 文档 + 外部服务 3 项全勾）→「继续」。
   > **若遇到 `oauthcallback?error=access_denied`**：99% 是 Chrome 同时登录了多个 Google 账号导致串号，或漏勾了权限复选框；开一个**无痕窗口（`⇧⌘N`）只登录这 1 个 Google 账号**再运行即可一次过。
3. 等 5–10 秒，底部「执行日志」会直接打印出一个清晰的框：
   - **复制里面的 32 位专属口令（`token`）**（自动安全保存在 `ScriptProperties`，再次运行不会覆盖旧口令；若日后怀疑泄露，可运行 `resetSecretToken` 强制轮换）；
   - 同时确认云盘 `00_AI_工作台/02_个人知识池` 里已出现测试生成的 `.md`（或原生 Google 文档）。

### 第 3 步：发布为 Web 应用
1. 点右上角蓝色按钮「部署」→「新建部署」。
2. 左上角齿轮选类型「Web 应用」：
   - 说明：`iOS Clipper v1.3.2`
   - 执行身份：**我（Me）**
   - 谁可以访问：**所有人（Anyone）**（`doPost` 入口强校验你专属的 32 位随机口令，没口令直接拒绝）
3. 点「部署」，复制生成的 **`Web 应用网址`**（务必确认以 `/exec` 结尾，形如 `https://script.google.com/macros/s/AKfycb.../exec`）。

> **修改配置后无痛升级（手机端零改动）**：以后想在 `'markdown'` / `'gdoc'` / `'both'` 之间切换，只需改完代码保存，点右上角 **「部署 → 管理部署 → 右上角铅笔图标（编辑）→ 版本选『新版本』→ 部署」**。务必走「管理部署」而不是「新建部署」，这样你的 `/exec` 网址和 32 位口令全部不变，iPhone 快捷指令一个字都不用改！

---

## 二、Mac / Linux 终端 5 秒联调验证（可选）

把下面两个占位符换成你的网址和口令，在终端跑一下，看到 `"ok": true` 以及 `docUrl` / `mdUrl` 就说明云端接口 100% 就绪（注意：**不要加 `-X POST`**，`-d` 会自动以 POST 提交并在 Google 302 跳转时正确切为 GET；支持在 JSON 里传可选 `"mode":"markdown"` 与 `"imageMode":"drive_assets"` 临时覆盖默认配置）：

```bash
curl -sL "https://script.google.com/macros/s/你的部署ID/exec" \
  -H "Content-Type: application/json" \
  -d '{"token":"你的口令","url":"https://x.com/KobinFlow/status/2130100156163113416"}'
```

---

## 三、iPhone 苹果「快捷指令」1 分钟拼装（仅 4 个积木，实机校准简体中文 UI）

因为 `Code.gs` v1.3 在成功和失败时都会统一吐出 `notifyTitle` 和 `notifyBody`，手机端**完全不用写「如果 / 否则」分支，也不用改变量类型**，4 个积木一次搞定：

打开 iPhone 自带的 **「快捷指令（Shortcuts）」** App，点右上角 `+` 新建，名称设为 **`存进知识池`**：

1. **开启共享表单入口**
   - 点底部信息图标 `ⓘ` → 打开 **「在共享表单中显示」**；
   - 顶部绿色卡片点「任意内容」→ 点「清除」→ 只保留勾选 **URL** 和 **文本**。
2. **积木 1：`获取 URL 内容`（Get Contents of URL）**
   - URL 粘入你刚才复制的 **Web 应用网址**（以 `/exec` 结尾）；
   - 点「内容」右侧的 **蓝色圆圈箭头 `⌄`** 展开（若点不动，先点空白黑区收起键盘再精准点蓝圈）：
     - 方法：点 `GET` 改 **`POST`**
     - 请求体：保持 **`JSON`**
     - 点 `+ 添加新字段` → 文本：键 `token`，值粘入第 2 步日志里的 32 位口令；
     - 点 `+ 添加新字段` → 文本：键 `url`，值选变量 **`输入快捷指令的信息`**（英文为 `Shortcut Input`）。
3. **积木 2：`获取字典值`（⚠️ 简体中文搜索 **`字典`** 或点「脚本」分类，不是「词典」）**
   - 点灰色的 **`字典`** → 选积木 1 下方的 **`URL 的内容`**；
   - 点 `键` → 填 **`notifyTitle`**（`T` 大写），`值` 保持默认。
4. **积木 3：`获取字典值`（再添加一次）**
   - 同样点灰色的 **`字典`**（若自动连了上一块则先清除）→ 选积木 1 下方的 **`URL 的内容`**；
   - 点 `键` → 填 **`notifyBody`**（`B` 大写）。
5. **积木 4：`显示通知`（Show Notification）**
   - 删掉默认正文 `你好，世界` → 点「选择变量」选 **积木 3（`notifyBody`）下方的 `字典值`**；
   - 若屏幕顶部还停留在「选择变量」模式，先点右上角 **`×`** 退出，再点积木 4 右侧蓝圈 **`>`** 展开 → 点 **`标题`** → 点「选择变量」选 **积木 2（`notifyTitle`）下方的 `字典值`**。

> **如何打包成「30 秒傻瓜安装模板」分享给朋友 / 团队？（把安装门槛砍掉 80%）**  
> 1. **Apps Script 只读模板**：在你的 Apps Script 项目点右上角「共享」→ 设为「知道链接的任何人 · **仅查看（Viewer）**」（⚠️ 务必确保代码里 `SECRET_TOKEN` 保持默认占位符，真实口令只存在你私有的 `ScriptProperties` 里不会被别人看到），朋友打开链接点左侧「概览 → 创建副本」即可免复制粘贴，直接点 `initClipper` 生成自己的口令。  
> 2. **iCloud 快捷指令一键导入链接**：在自己手机拼完上面 4 个积木后，点顶部详情 →「设置 → 导入问题」添加 2 个问题（① 粘贴你的 `/exec` 网址 → 绑定积木 1 的 URL；② 粘贴你的 32 位口令 → 绑定积木 1 的 `token`）→ 点「共享 → 拷贝 iCloud 链接」。朋友点开链接只填 2 个空即可 30 秒用上！

**真机实测用法**：
- **X 长文 / 推文 / 公开网页**：点右下角 **分享图标** → 下滑点 **`存进知识池`** → 2–5 秒顶部弹出 `✅ 已静默存入 02_个人知识池`。
- **微信公众号 / 小红书 / 抖音 / B 站 / 知乎 / 微博 / YouTube**：同样点分享（支持直接分享自带中文口令的文案，自动精准剥离中文提纯 URL）→ 1 秒弹出 `📥 已入待抓队列（_inbox_urls.md）`。坐回电脑后对桌面 Agent 说一句：
  > **`帮我消费待抓队列`**（触发工作流 4B：每次批抓 `<= 5` 条，优先调用 `Agent-Reach` / `yt-dlp` 存标准 `.md`，失败标 `[!]` 防死循环，完成后自动 `--sync-index` 刷新索引）。

---

## 四、各平台怎么消费落盘文件？

- **Google AI Pro / Gemini Notebook**：在云端硬盘直接勾选 `02_个人知识池/` 里的原生 Google 文档听播客、出幻灯片，或在 Gemini App 输入 `@Google 云端硬盘` 直读。
- **Antigravity / Claude Code / `tobi/qmd`**：通过 Google Drive 桌面流式盘毫秒级直读 `.md`（默认 `'markdown'` 模式直接落在 `02_个人知识池/*.md`；`'both'` 模式落在 `02_个人知识池/markdown/*.md`），零云端插件消耗。
- **Obsidian**：将 Google Drive 桌面流式盘里的 `02_个人知识池/`（或 `'both'` 模式下的 `markdown/` 子目录）设为 Vault 或软链到现有 Vault（建议把 `MD_IMAGE_MODE` 设为 `'drive_assets'`，自动生成无空格 ASCII+哈希目录 `./assets/<slug-hash>/` 实现永久离线看图）。
- **Notion / 飞书 / Logseq**：在 `MD_IMAGE_MODE: 'remote_url'` 模式下，直接把单个 `.md` 拖进 Notion「导入 → Markdown」，封面、配图、标题与带语言标识的代码块自动还原（注意：若使用 `'drive_assets'` 离线图模式，导入 Notion 时需把 `.md` 与 `assets/` 一并打包为 `.zip` 导入）。

---

## 五、备选路线 1：纯零代码 iOS 快捷指令（仅限 Safari 公开网页，2 步手动选目录）

如果不愿碰任何脚本，且**只需要剪藏 Safari 普通公开网页**（X 推文与 X 长文因登录墙与复杂结构，请统一使用上面的 Apps Script 方案），可在快捷指令里纯拖拽拼一条 `.md` 收口流：

1. 接收共享表单的 `URL`；
2. 添加 **`获取网页文章`（Get Article using Safari Reader）** → 输入选 `快捷指令输入`；
3. 添加 **`从富文本制作 Markdown`（Make Markdown from Rich Text）** → 输入选 `文章`；
4. 添加 **`格式化日期`（Format Date）**：日期选 `当前日期`，自定义格式填 `yyyy-MM`；
5. 添加 **`设定名称`（Set Name）**：给上一步的 Markdown 命名为 `[格式化后的日期]-[文章标题].md`（保持「不包括文件扩展名」为关闭状态，或仅用文章前 20 字防含斜杠）；
6. 添加 **`存储文件`（Save File，务必保持「询问存储位置」为开启状态）** → 运行时在弹出的苹果「文件」面板选 `Google Drive → 我的云端硬盘 → 00_AI_工作台 → 02_个人知识池 → 存储`。
