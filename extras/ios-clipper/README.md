# iOS 快捷指令一键剪藏器 v1.2（原生 Google 文档 / 通用 Markdown / 双存）

本目录提供一套经过实测的 **iPhone 移动端收口方案**，直接绕开 X 网页 `⌘P` 丢图/带边栏、手拖粘乱格式，以及 iOS「文件」App 沙盒无法静默写入 Google Drive 子目录的限制。

**v1.2 核心升级：一源三模式，全平台通吃**
基于你 Google 账号免费自带的 **Google Apps Script**（[Code.gs](./Code.gs)），在 X App / Safari 点一下分享 **0 弹窗自动落盘**，顶部 1 行 `OUTPUT_MODE` 自由切换：

| `OUTPUT_MODE` 档位 | 生成产物 | 最适合谁 |
| :--- | :--- | :--- |
| **`'both'`（默认推荐）** | `02_个人知识池/` 生成内嵌实图的**原生 Google 文档** + `02_个人知识池/markdown/` 生成带 YAML 头的 **`.md`** | **全平台通吃**：手机 Gemini Notebook 直接勾选原生文档听播客；电脑 Antigravity / Claude Code / `tobi/qmd` / Obsidian / Notion 直接吃 `.md` |
| **`'markdown'`** | 直接在 `02_个人知识池/` 生成带 YAML 头的标准 **`.md`** | **Obsidian / Notion / 飞书 / 本地 Agent 党**：零 `.gdoc` 指针，轻量极速 |
| **`'gdoc'`** | 仅生成内嵌封面与正文实图的**原生 Google 文档** | **纯 Google AI Pro / NotebookLM 极简党** |

配套图片防裂开关 **`MD_IMAGE_MODE`**：
- `'remote_url'`（默认，最适合 **Notion 导入** / 单文件轻量保存）：`.md` 保留原图 URL，导入 Notion 自动拉图渲染；
- `'drive_assets'`（最适合 **Obsidian 本地离线归档**）：自动把封面与全部配图一并下载到 `assets/<文章slug>/` 并写无空格相对路径（`./assets/.../cover.jpg`），哪怕原帖被删、图床失效依然永久图文完好。

> **隐私与安全边界说明**：脚本本身与生成的文档/图片完全存放在你自己的 Google 账号下；但为了免登录提取公开内容，代码会将公开 X 链接发往第三方 `api.fxtwitter.com`，将公开普通网页链接发往第三方 `r.jina.ai` 解析。**因此仅用于剪藏公开内容，严禁剪藏公司内网、私密文档或带 `?token=`/`?sig=`/`@` 鉴权信息的链接**（`Code.gs` 已内置私网与敏感参数拦截）。

---

## 一、3 分钟部署 Google Apps Script 私有剪藏接口（只需在电脑做 1 次）

### 第 1 步：建脚本、改口令、选模式
1. 电脑浏览器登你的 Google 账号，打开 `https://script.google.com`，点左上角「新建项目」。
2. 把默认代码全删掉，把同目录的 [Code.gs](./Code.gs) 完整粘贴进去，项目名改为 `PrivateCloud-Clipper`。
3. 修改顶部 `CONFIG` 里的两项（其余保持默认即可）：
   - `SECRET_TOKEN`：把 `'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN'` 改成一串 32 位随机口令（Mac/Linux 终端可跑 `openssl rand -hex 16` 生成）；
   - `OUTPUT_MODE`：默认 `'both'`（Google 文档 + Markdown 全都有）；只要 `.md` 改 `'markdown'`，只要 Google 文档改 `'gdoc'`；
   - `MD_IMAGE_MODE`：Notion 用户保持 `'remote_url'`；Obsidian 离线防删帖用户改为 `'drive_assets'`。
4. 按 `⌘S / Ctrl+S` 保存。
   > `TARGET_FOLDER_ID` 留空即可——脚本会自动定位云盘里的 `00_AI_工作台/02_个人知识池`。如频繁剪藏普通网页遇到 `r.jina.ai` 限流，可在 `CONFIG.JINA_API_KEY` 填入免费 Key。

### 第 2 步：先在电脑点「运行」做一次真机冒烟测试
1. 在编辑器顶部函数下拉栏选 **`testWithSampleXArticle`**，点「运行」。
2. 首次运行会弹出 Google 账号授权提示：点「审查权限」→ 选你的 Google 账号 → 若提示「未验证应用」，点左下角「高级」→「转至 PrivateCloud-Clipper（不安全）」→「允许」（代码完全开源透明，部署在你自己账号下）。
3. 等 5–10 秒，去你云盘的 `00_AI_工作台/02_个人知识池` 看一眼：
   - 外层多出一份带封面、8 张正文配图、标题列表和代码块的原生 Google 文档；
   - `markdown/` 子目录里多出一份带 YAML 元信息的同名 `.md`！

### 第 3 步：发布为 Web 应用
1. 点右上角蓝色按钮「部署」→「新建部署」。
2. 左上角齿轮选类型「Web 应用」：
   - 说明：`iOS Clipper v1.2`
   - 执行身份：**我（Me）**
   - 谁可以访问：**所有人（Anyone）**（不用担心安全，`doPost` 入口会先校验是否已改默认口令，再强校验 `SECRET_TOKEN`，口令不对直接拒绝）
3. 点「部署」，复制生成的 **`Web 应用网址`**（务必确认以 `/exec` 结尾，形如 `https://script.google.com/macros/s/AKfycb.../exec`）。

> 以后如果改了 `Code.gs` 代码或切换了默认开关，记得点「部署 → 管理部署 → 编辑 → 版本选『新版本』→ 部署」，否则线上跑的还是旧版。

---

## 二、Mac / Linux 终端 5 秒联调验证（可选）

把下面两个占位符换成你的网址和口令，在终端跑一下，看到 `"ok": true` 以及 `docUrl` / `mdUrl` 就说明云端接口 100% 就绪（注意：**不要加 `-X POST`**，`-d` 会自动以 POST 提交并在 Google 302 跳转时正确切为 GET；支持在 JSON 里传可选 `"mode":"markdown"` 与 `"imageMode":"drive_assets"` 临时覆盖默认配置）：

```bash
curl -sL "https://script.google.com/macros/s/你的部署ID/exec" \
  -H "Content-Type: application/json" \
  -d '{"token":"你的口令","url":"https://x.com/KobinFlow/status/2130100156163113416"}'
```

---

## 三、iPhone 苹果「快捷指令」2 分钟拼装（5 步 · 7 个积木，真区分成功与失败）

打开 iPhone 自带的 **「快捷指令（Shortcuts）」** App，点右上角 `+` 新建，名称设为 **`存进知识池`**：

1. **开启共享表单入口（设置，非积木）**：
   - 点底部信息图标 `ⓘ` → 打开 **「在共享表单中显示」**；
   - 顶部绿色卡片会自动变成「从共享表单接收『任意内容』」，点「任意内容」只保留勾选 **URL** 和 **文本**（X App 分享时有时给 URL、有时给文本，两个都勾最稳）。
2. **积木 1：`获取 URL 内容`（Get Contents of URL）**
   - URL 填你刚才复制的 **Web 应用网址**（以 `/exec` 结尾）；
   - 点开箭头展开选项：
     - 方法：`POST`
     - 请求体：`JSON`
     - 点「添加新字段」→ 文本：键 `token`，值填你的口令；
     - 点「添加新字段」→ 文本：键 `url`，值选变量 **`快捷指令输入`**；
3. **积木 2：`获取词典值`（Get Dictionary Value）**
   - 获取：`值`
   - 键：`ok`
   - 词典：`URL 的内容`
4. **积木 3：`如果`（If）**
   - 点蓝色变量 `词典值` 将类型改为 **`数字`（Number）**，再选条件 **`是`** `1`（快捷指令中 JSON 布尔 `true` 对应数字 `1`）
5. **在「如果」成功分支里放 2 个积木**：
   - 添加 `获取词典值`：从 `URL 的内容` 获取键 `title`；
   - 添加 `显示通知`：标题填 `✅ 已静默存入 02_个人知识池`，正文选上一步取到的 `title`。
6. **在「否则」失败分支里放 2 个积木**：
   - 添加 `获取词典值`：从 `URL 的内容` 获取键 `error`；
   - 添加 `显示通知`：标题填 `❌ 剪藏失败（未保存）`，正文选上一步取到的 `error`（若弹出空白，请检查 Web 应用权限是否选了「所有人」且网址以 `/exec` 结尾）。

**真机实测用法**：
在 iPhone 上刷 X App 看到一篇好长文（或 Safari 看到好文章）→ 点帖子右下角 **分享图标** → 下滑点 **`存进知识池`** → 2–5 秒后顶部弹出 `✅ 已静默存入 02_个人知识池`（失败则明确弹 `❌ 剪藏失败` 绝不静默丢稿）。

---

## 四、各平台怎么消费落盘文件？

- **Google AI Pro / Gemini Notebook**：在云端硬盘直接勾选 `02_个人知识池/` 里的原生 Google 文档听播客、出幻灯片，或在 Gemini App 输入 `@Google 云端硬盘` 直读。
- **Antigravity / Claude Code / `tobi/qmd`**：通过 Google Drive 桌面流式盘毫秒级直读 `02_个人知识池/markdown/*.md`，零云端插件消耗。
- **Obsidian**：将 Google Drive 桌面流式盘里的 `markdown/` 文件夹设为 Vault 或软链到现有 Vault（建议把 `MD_IMAGE_MODE` 设为 `'drive_assets'` 实现永久离线看图）。
- **Notion / 飞书 / Logseq**：在 `MD_IMAGE_MODE: 'remote_url'` 模式下，直接把 `.md` 拖进 Notion「导入 → Markdown」，封面、配图、标题与代码块自动还原。

---

## 五、备选路线 1：纯零代码 iOS 快捷指令（仅限 Safari 公开网页，2 步手动选目录）

如果不愿碰任何脚本，且**只需要剪藏 Safari 普通公开网页**（X 推文与 X 长文因登录墙与复杂结构，请统一使用上面的 Apps Script 方案），可在快捷指令里纯拖拽拼一条 `.md` 收口流：

1. 接收共享表单的 `URL`；
2. 添加 **`获取网页文章`（Get Article using Safari Reader）** → 输入选 `快捷指令输入`；
3. 添加 **`从富文本制作 Markdown`（Make Markdown from Rich Text）** → 输入选 `文章`；
4. 添加 **`格式化日期`（Format Date）**：日期选 `当前日期`，自定义格式填 `yyyy-MM`；
5. 添加 **`设定名称`（Set Name）**：给上一步的 Markdown 命名为 `[格式化后的日期]-[文章标题].md`（保持「不包括文件扩展名」为关闭状态，或仅用文章前 20 字防含斜杠）；
6. 添加 **`存储文件`（Save File，务必保持「询问存储位置」为开启状态）** → 运行时在弹出的苹果「文件」面板选 `Google Drive → 我的云端硬盘 → 00_AI_工作台 → 02_个人知识池 → 存储`。
   > 说明：受 iOS File Provider 沙盒限制，Google Drive 不支持在快捷指令里关闭「询问存储位置」静默写入，因此纯零代码路线必须多点这一下「存储」；想彻底 0 弹窗且支持 X 长文带图保存，请使用上面的 Apps Script 方案。
