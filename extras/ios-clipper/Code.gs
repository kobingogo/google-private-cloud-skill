/**
 * Google AI Pro 私有云 · iOS 快捷指令一键剪藏器 v1.3.3
 * （零改代码 + 双源高可用容灾 + mode="memo" 灵感速记 + 并发锁 + 9KB 安全主键去重 + fetchAll 并发拉图 + _inbox_urls.md 待抓队列）
 *
 * 支持：
 *   1. X 长文（X Articles，含 /status/ 与 /article/ 链接）与普通推文：api.fxtwitter.com → api.vxtwitter.com → _inbox_urls.md 自动降级，绝不丢链
 *   2. 普通公开博客 / 资讯网页：defuddle.md（MIT）→ r.jina.ai → _inbox_urls.md 双引擎自动容灾，单源 429/5xx/空正文自动切换
 *   3. 手机语音/文字灵感速记（mode="memo" 或纯文本不含 URL）：零外发请求，带时间戳静默追加至 00_AI_工作台/03_思考与成品库/YYYY-MM-灵感速记.md
 *   4. YouTube 公开视频 / Shorts：默认 oEmbed 1 秒极速入队（可选开启公开字幕抓取），失败优雅落入 _inbox_urls.md
 *   5. 微信 / 小红书 / 抖音 / B 站 / 知乎 / 微博等登录墙链接（或显式 mode="inbox"）：跳过必败爬虫，1 秒去重写入 02_个人知识池/_inbox_urls.md
 *   6. 输出模式（CONFIG.OUTPUT_MODE）：'markdown'（默认） | 'gdoc' | 'both'，并支持单次请求覆盖 'inbox' / 'memo'
 *
 * 极简部署（无需改代码）：
 *   1. 新建项目粘贴本文件 → 顶部函数下拉栏选 `initClipper` 点「运行」
 *      （先生成并打印 32 位随机口令存入 ScriptProperties → 再自动建目录 + 可选冒烟测试，绝不因外网波动吞口令）
 *   2. 从底部执行日志复制生成的随机口令
 *   3. 点右上角「部署 → 新建部署 → Web 应用」（执行身份：我；谁可以访问：所有人），复制 /exec 网址填进 iPhone 快捷指令即可
 */

const CONFIG = {
  // 【免手改】保持默认即可，点一次顶部 `initClipper` 会自动生成 32 位随机口令并安全存入 ScriptProperties；
  // 若 ScriptProperties 中已有口令（含 resetSecretToken 轮换后的新口令），以 ScriptProperties 为最高优先级。
  SECRET_TOKEN: 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN',

  // 【核心开关 1】输出模式：'markdown'（默认·零冗余全平台通用） | 'gdoc'（仅原生 Google 文档） | 'both'（两者双存）
  OUTPUT_MODE: 'markdown',

  // 【核心开关 2】Markdown 配图方式：
  //   'remote_url'   → 保留原图 URL（单文件最轻量，导入 Notion 时图片自动渲染）
  //   'drive_assets' → 下载图片存至 assets/<ascii-slug-hash>/ 并写相对路径（Obsidian 本地离线永久防删帖裂图）
  MD_IMAGE_MODE: 'remote_url',

  // both 模式下 .md 文件存放的子目录名（留空则直接放进 02_个人知识池 同目录；纯 markdown 模式默认直接放根目录）
  MD_SUBFOLDER_NAME: 'markdown',

  // 【可选】如果你知道 02_个人知识池 的文件夹 ID，可直接填在下面；
  // 留空时会自动在「我的云端硬盘」里查找 00_AI_工作台 / 02_个人知识池
  TARGET_FOLDER_ID: '',
  PARENT_FOLDER_NAME: '00_AI_工作台',
  TARGET_FOLDER_NAME: '02_个人知识池',
  // 【v1.3.3 新增】手机语音/文字灵感速记目录（默认落在 00_AI_工作台/03_思考与成品库/YYYY-MM-灵感速记.md）
  MEMO_FOLDER_ID: '',
  MEMO_FOLDER_NAME: '03_思考与成品库',
  MEMO_FILE_SUFFIX: '-灵感速记.md',
  // 单条灵感速记字符上限
  MAX_MEMO_CHARS: 20000,
  // 若云盘尚未建好 00_AI_工作台/02_个人知识池（或 03_思考与成品库），自动创建（独立使用剪藏器也能开箱即用）
  AUTO_CREATE_FOLDER: true,

  // 命名日期时区（默认北京时间，避免新脚本默认 UTC/美区时区导致月初日期偏移）
  TIMEZONE: 'Asia/Shanghai',

  // 去重开关：true = 同一主键（x:<statusId> / 标准化 URL 哈希）或同名文件已存在时跳过重复创建；false = 追加 _v2 / _v3
  DEDUPE_BY_NAME: true,

  // 【v1.3.3 新增】公开网页双源解析顺序（默认 defuddle.md 优先，429/5xx/空正文自动切 r.jina.ai，双源皆败优雅入 _inbox_urls.md）
  WEBPAGE_PARSER_ORDER: ['defuddle', 'jina'],
  // 【可选】若高频剪藏普通网页遇匿名限流，可按需填入 defuddle.md 或 Jina API Key
  DEFUDDLE_API_KEY: '',
  JINA_API_KEY: '',

  // 是否自动拉取图片（gdoc 内嵌 / drive_assets 离线落盘；单图失败或超限自动降级为链接，绝不导致保存失败）
  INSERT_IMAGES: true,
  // 450px 适配 Google Docs 默认 A4 / Letter 页边距内容区宽度，避免裁切溢出
  MAX_IMAGE_WIDTH_PX: 450,
  // 单篇最多拉取的实图数量（超出部分自动降级为原图链接，防 iOS 快捷指令 30-60s 超时）
  MAX_IMAGES_PER_DOC: 12,
  // 单图最大允许体积（5MB），防止超大原图撑爆内存或拖慢同步
  MAX_IMAGE_BYTES: 5 * 1024 * 1024,
  // 耗时看门狗（240 秒），逼近 GAS 6 分钟硬上限前自动将剩余图片降级为外链保住正文落盘
  EXECUTION_BUDGET_MS: 240 * 1000,

  // 单篇网页正文字符上限
  MAX_TEXT_CHARS: 80000,

  // 【v1.3.2 新增】大库增量索引与跨平台待抓队列
  // 默认 false（单写手架构）：避免与桌面 scan_vault.py --sync-index 双端并发覆写产生冲突副本；
  // 若仅纯手机使用不跑桌面脚本，可手动改为 true。
  UPDATE_INDEX: false,
  INDEX_FILENAME: '_INDEX.md',
  INBOX_FILENAME: '_inbox_urls.md',

  // 【v1.3.2 新增】YouTube 处理策略：
  //   false（默认·稳且快）→ 直接走 oEmbed 秒取标题写入 _inbox_urls.md，回电脑交 yt-dlp / NotebookLM 消化，避免 GAS 机房 IP 撞 BotGuard 耗光 iOS 超时
  //   true （实验开关）    → 尝试在线抓取公开字幕，失败仍自动优雅降级进 _inbox_urls.md
  YOUTUBE_INLINE_CAPTIONS: false,
  YOUTUBE_SUBTITLE_LANGS: ['zh-Hans', 'zh-CN', 'zh', 'zh-Hant', 'en'],
};

const USER_AGENT_ = 'GoogleAppsScript-PrivateCloudClipper/1.3.3';
const TOKEN_PROP_KEY_ = 'CLIPPER_SECRET_TOKEN';
const SEEN_INDEX_PROP_KEY_ = 'CLIPPER_SEEN_INDEX_V1';
const MAX_SEEN_INDEX_ENTRIES_ = 80;
// GAS ScriptProperties 单值硬上限 9KB；留足余量压在 7800 字节内防静默抛错冻结去重
const MAX_SEEN_INDEX_BYTES_ = 7800;

/**
 * 【推荐首次一键初始化】在顶部函数下拉栏选 `initClipper` 点「运行」：
 *   1. 自动生成 32 位高熵随机口令并存入 ScriptProperties（先打印口令，绝不因外网波动吞口令）
 *   2. 自动定位或创建 00_AI_工作台/02_个人知识池
 *   3. 用 try/catch 执行一次冒烟测试，输出完整指引
 */
function initClipper() {
  let token = getEffectiveSecretToken_();
  let newlyGenerated = false;
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    PropertiesService.getScriptProperties().setProperty(TOKEN_PROP_KEY_, token);
    newlyGenerated = true;
  }

  const outputMode = normalizeOutputMode_(CONFIG.OUTPUT_MODE);
  const mdImageMode = normalizeMdImageMode_(CONFIG.MD_IMAGE_MODE);

  // 先打印核心口令，确保即使目录权限或外网冒烟失败也绝不吞掉口令
  Logger.log(
    [
      '',
      '================ 你的专属剪藏口令（请先复制） ================',
      'token: ' + token + (newlyGenerated ? '  [本次新生成]' : '  [沿用已有口令]'),
      'mode: ' + outputMode + ' | imageMode: ' + mdImageMode,
      '==============================================================',
    ].join('\n')
  );

  let targetFolderName = '';
  let smokeRes = null;
  let smokeError = '';

  try {
    const folder = resolveTargetFolder_();
    targetFolderName = folder.getName();
  } catch (err) {
    smokeError = '目录初始化失败：' + (err && err.message ? err.message : String(err));
  }

  if (!smokeError) {
    try {
      const sampleUrl = 'https://x.com/KobinFlow/status/2130100156163113416';
      smokeRes = clipUrlToDrive_(
        sampleUrl,
        '来自 initClipper 初始化冒烟测试',
        outputMode,
        mdImageMode,
        Date.now(),
        { allowInboxFallback: false }
      );
    } catch (err) {
      smokeError = '远端冒烟测试跳过（不影响部署，可直接发布 Web 应用）：' + (err && err.message ? err.message : String(err));
    }
  }

  const lines = ['', '================ 初始化摘要 ================'];
  if (targetFolderName) lines.push('目标目录就绪: ' + targetFolderName);
  if (smokeRes) {
    lines.push('冒烟测试结果: ' + smokeRes.notifyTitle + ' — ' + smokeRes.notifyBody);
    if (smokeRes.docUrl) lines.push('  - 原生 Google 文档: ' + smokeRes.docUrl);
    if (smokeRes.mdUrl) lines.push('  - 通用 Markdown: ' + smokeRes.mdUrl);
  } else if (smokeError) {
    lines.push('提示: ' + smokeError);
  }
  lines.push('下一步：点右上角「部署 → 新建部署 → Web 应用 → 谁可以访问选『所有人』」，');
  lines.push('把生成的 /exec 网址和上方口令填进 iPhone 快捷指令即可！');
  lines.push('============================================');
  Logger.log(lines.join('\n'));

  return { token: token, folder: targetFolderName, smokeTest: smokeRes, warning: smokeError };
}

/**
 * 如怀疑口令泄露，可在顶部选 `resetSecretToken` 点运行强制轮换新口令（轮换后记得同步更新手机快捷指令）
 */
function resetSecretToken() {
  const newToken = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty(TOKEN_PROP_KEY_, newToken);
  let extra = '';
  if (CONFIG.SECRET_TOKEN && CONFIG.SECRET_TOKEN !== 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN') {
    extra = '（提示：ScriptProperties 新口令已生效并覆盖 CONFIG.SECRET_TOKEN，建议把代码里的硬编码改回默认占位符）';
  }
  Logger.log('已重置专属口令 (token): ' + newToken + extra);
  return newToken;
}

/**
 * 浏览器直接打开 Web App 链接时用于探活（仅返回最小状态，不暴露额外指纹）
 */
function doGet() {
  return jsonResponse({ ok: true, status: 'ready' });
}

/**
 * iOS 快捷指令 POST 入口（带 LockService 并发锁，防重试双建重复目录/文档）
 * 请求体 JSON 示例：
 *   1. 网页 / X 剪藏：{ "token": "你的口令", "url": "https://x.com/...", "note": "可选备注", "mode": "markdown", "imageMode": "remote_url" }
 *   2. 灵感速记（显式 mode="memo" 或纯文本不含 URL）：{ "token": "你的口令", "mode": "memo", "text": "散步想到...", "tags": ["观点"] }
 */
function doPost(e) {
  const startedAt = Date.now();
  let lock = null;
  let lockAcquired = false;

  try {
    const expectedToken = getEffectiveSecretToken_();
    if (!expectedToken) {
      return errorResponse_('尚未初始化口令：请先在 Apps Script 顶部选 initClipper 点一次「运行」');
    }

    const payload = parseRequestPayload_(e);
    if (!payload.token || payload.token !== expectedToken) {
      return errorResponse_('口令校验失败（token mismatch）');
    }

    const explicitMode = payload.mode ? normalizeOutputMode_(payload.mode) : '';
    const outputMode = normalizeOutputMode_(payload.mode || CONFIG.OUTPUT_MODE);
    const mdImageMode = normalizeMdImageMode_(payload.imageMode || CONFIG.MD_IMAGE_MODE);

    const rawUrl = extractFirstUrl_(payload.url);
    const isExplicitMemo = outputMode === 'memo';
    const isImplicitMemo = !rawUrl && explicitMode !== 'inbox';

    // 路径 1：灵感速记入口（显式 mode="memo"，或传入纯文本不含 URL）——全程零第三方外发请求
    if (isExplicitMemo || isImplicitMemo) {
      const memo = extractMemoPayload_(payload, isExplicitMemo);
      if (!memo.text) {
        return errorResponse_(
          isExplicitMemo
            ? '灵感速记内容为空（请传入 text 或 url 字段）'
            : '未识别到有效链接或灵感内容（url / text 为空）'
        );
      }

      if (typeof LockService !== 'undefined' && LockService.getScriptLock) {
        lock = LockService.getScriptLock();
        lockAcquired = lock.tryLock ? lock.tryLock(15000) : (lock.waitLock(15000), true);
        if (!lockAcquired) {
          return errorResponse_('剪藏器正忙（上一条分享仍在落盘），请 5 秒后重试');
        }
      }

      const memoResult = appendMemoToDrive_(memo.text, memo.note, memo.tags);
      return jsonResponse(memoResult);
    }

    if (!rawUrl) {
      return errorResponse_('未识别到有效链接（url 为空）');
    }

    // 路径 2：链接剪藏入口——始终拦截内网/私网主机；仅对需要外发第三方解析的链接拦截敏感查询参数（不误杀直入本地 _inbox_urls.md 的链接）
    assertPublicSafeHost_(rawUrl);
    const preWalled = outputMode === 'inbox' || Boolean(detectInboxPlatform_(rawUrl));
    let resolvedUrl = rawUrl;
    if (!preWalled) {
      resolvedUrl = expandShortUrlIfNeeded_(rawUrl);
      assertPublicSafeHost_(resolvedUrl);
      const postWalled = Boolean(detectInboxPlatform_(resolvedUrl));
      if (!postWalled) {
        assertNoSensitiveQuery_(resolvedUrl);
      }
    }

    if (typeof LockService !== 'undefined' && LockService.getScriptLock) {
      lock = LockService.getScriptLock();
      lockAcquired = lock.tryLock ? lock.tryLock(15000) : (lock.waitLock(15000), true);
      if (!lockAcquired) {
        return errorResponse_('剪藏器正忙（上一条分享仍在落盘），请 5 秒后重试');
      }
    }

    const result = clipUrlToDrive_(resolvedUrl, payload.note || '', outputMode, mdImageMode, startedAt);
    return jsonResponse(result);
  } catch (err) {
    return errorResponse_(err && err.message ? err.message : String(err));
  } finally {
    if (lock && lockAcquired) {
      try {
        lock.releaseLock();
      } catch (_) {}
    }
  }
}

/**
 * 桌面端冒烟测试入口（保留兼容，可直接运行或改用 initClipper）
 */
function testWithSampleXArticle() {
  const sampleUrl = 'https://x.com/KobinFlow/status/2130100156163113416';
  const res = clipUrlToDrive_(
    sampleUrl,
    '来自 Apps Script 桌面冒烟测试',
    normalizeOutputMode_(CONFIG.OUTPUT_MODE),
    normalizeMdImageMode_(CONFIG.MD_IMAGE_MODE),
    Date.now()
  );
  Logger.log(JSON.stringify(res, null, 2));
}

/* ==================== 核心剪藏与统一渲染调度 ==================== */

function clipUrlToDrive_(url, userNote, outputMode, mdImageMode, startedAt, options) {
  const opts = options || {};
  const startMs = startedAt || Date.now();
  const targetFolder = resolveTargetFolder_();
  const dedupeKey = computeSourceDedupeKey_(url);

  // 0. 显式 inbox 模式或强登录墙平台（微信/小红书/抖音/B站）→ 1 秒直入 _inbox_urls.md 待抓队列
  const walledPlatform = detectInboxPlatform_(url);
  if (outputMode === 'inbox' || walledPlatform) {
    return appendToInboxQueue_(
      targetFolder,
      url,
      walledPlatform || '待抓网页',
      '',
      userNote,
      dedupeKey
    );
  }

  // 1. 跨月/改标题主键去重（验证文件仍在云盘且未进回收站）
  if (CONFIG.DEDUPE_BY_NAME && dedupeKey) {
    const seen = lookupSeenEntry_(dedupeKey, outputMode);
    if (seen) {
      return {
        ok: true,
        mode: 'duplicate_skipped',
        outputMode: outputMode,
        title: seen.title + '（已存在，跳过重复保存）',
        notifyTitle: 'ℹ️ 已存在（跳过重复保存）',
        notifyBody: seen.title,
        folder: targetFolder.getName(),
        docUrl: seen.docUrl || '',
        mdUrl: seen.mdUrl || '',
        imagesInserted: 0,
        assetsSaved: 0,
      };
    }
  }

  const parsed = parseSourceUrl_(url, userNote);
  // 若解析器判定需要优雅降级进待抓队列（如双源网页/X 解析失败、YouTube 无字幕或风控同意页），绝不丢链
  if (parsed && parsed.kind === 'inbox_fallback') {
    if (opts.allowInboxFallback === false) {
      throw new Error(parsed.fallbackReason || '远端解析失败');
    }
    const combinedNote =
      userNote && parsed.fallbackReason
        ? userNote + '（' + parsed.fallbackReason + '）'
        : userNote || parsed.fallbackReason || '';
    return appendToInboxQueue_(
      targetFolder,
      url,
      parsed.platformLabel || '待抓网页',
      parsed.displayTitle || '',
      combinedNote,
      dedupeKey
    );
  }

  parsed.dedupeKey = dedupeKey;
  parsed.shortHash = shortHashHex_(dedupeKey || url);

  // 2. 提前并发拉取本篇需要的实图（fetchAll 并发，耗时压至数秒内）
  const imgCache = {};
  const needImages =
    (outputMode === 'gdoc' && CONFIG.INSERT_IMAGES) ||
    (outputMode === 'markdown' && mdImageMode === 'drive_assets') ||
    (outputMode === 'both' && (CONFIG.INSERT_IMAGES || mdImageMode === 'drive_assets'));

  if (needImages) {
    prefetchImagesBatch_(parsed, imgCache, startMs);
  }

  let gdocRes = null;
  let mdRes = null;

  if (outputMode === 'gdoc' || outputMode === 'both') {
    gdocRes = writeToGoogleDoc_(parsed, targetFolder, imgCache, startMs);
  }
  if (outputMode === 'markdown' || outputMode === 'both') {
    const mdFolder =
      outputMode === 'both' && CONFIG.MD_SUBFOLDER_NAME
        ? getOrCreateSubfolder_(targetFolder, CONFIG.MD_SUBFOLDER_NAME)
        : targetFolder;
    mdRes = writeToMarkdown_(parsed, mdFolder, mdImageMode, imgCache, startMs);
  }

  const primaryTitle =
    (gdocRes && !gdocRes.skipped && gdocRes.title) ||
    (mdRes && !mdRes.skipped && mdRes.title) ||
    (gdocRes && gdocRes.title) ||
    (mdRes && mdRes.title) ||
    parsed.baseName;
  const bothSkipped = (gdocRes ? gdocRes.skipped : true) && (mdRes ? mdRes.skipped : true);

  if (!bothSkipped && dedupeKey) {
    recordSeenEntry_(dedupeKey, {
      title: primaryTitle,
      docId: gdocRes && gdocRes.fileId ? gdocRes.fileId : '',
      docUrl: gdocRes && gdocRes.url ? gdocRes.url : '',
      mdId: mdRes && mdRes.fileId ? mdRes.fileId : '',
      mdUrl: mdRes && mdRes.url ? mdRes.url : '',
    });
  }

  // 3. 可选增量同步 02_个人知识池/_INDEX.md（默认关闭由桌面单写手维护；开启时 gdoc 键补齐 .gdoc 后缀与桌面端一致）
  if (!bothSkipped && CONFIG.UPDATE_INDEX) {
    try {
      const indexRelPath =
        mdRes && !mdRes.skipped
          ? (outputMode === 'both' && CONFIG.MD_SUBFOLDER_NAME ? CONFIG.MD_SUBFOLDER_NAME + '/' : '') + mdRes.title
          : primaryTitle.endsWith('.gdoc')
          ? primaryTitle
          : primaryTitle + '.gdoc';
      appendToIndexFile_(targetFolder, parsed.savedDate, indexRelPath, parsed.tags, parsed.displayTitle);
    } catch (_) {}
  }

  const notifyTitle = bothSkipped
    ? 'ℹ️ 已存在（跳过重复保存）'
    : '✅ 已静默存入 ' + targetFolder.getName();

  return {
    ok: true,
    mode: bothSkipped ? 'duplicate_skipped' : parsed.kind,
    outputMode: outputMode,
    parser: parsed.parserEngine || '',
    title: primaryTitle,
    notifyTitle: notifyTitle,
    notifyBody: primaryTitle,
    folder: targetFolder.getName(),
    docUrl: gdocRes ? gdocRes.url : '',
    mdUrl: mdRes ? mdRes.url : '',
    imagesInserted: gdocRes ? gdocRes.imagesInserted : 0,
    assetsSaved: mdRes ? mdRes.assetsSaved : 0,
  };
}

function parseSourceUrl_(url, userNote) {
  const xStatusMatch = url.match(
    /^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i\/web|([^\/?#]+))\/status\/(\d+)/i
  );
  if (xStatusMatch) {
    const user = xStatusMatch[1] || 'i';
    const statusId = xStatusMatch[2];
    return parseXStatus_(user, statusId, url, userNote);
  }

  // 兼容 X Articles 直链：https://x.com/i/article/<id> 或 https://x.com/<user>/article/<id>
  const xArticleMatch = url.match(
    /^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i|([^\/?#]+))\/article\/(\d+)/i
  );
  if (xArticleMatch) {
    const user = xArticleMatch[1] || 'i';
    const articleId = xArticleMatch[2];
    return parseXStatus_(user, articleId, url, userNote);
  }

  if (/^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\//i.test(url)) {
    throw new Error('暂仅支持包含 /status/数字ID 或 /article/数字ID 的公开推文或 X 长文链接，请点帖子「分享链接」后再试');
  }

  // v1.3.2: YouTube 公开视频 / Shorts 轻量字幕提取（无字幕时自动降级进 _inbox_urls.md）
  const ytId = extractYouTubeVideoId_(url);
  if (ytId) {
    return parseYouTubeUrl_(ytId, url, userNote);
  }

  return parseGeneralWebpage_(url, userNote);
}

/* ==================== 解析器 A：X 长文 / 推文双源高可用容灾 → 统一 IR ==================== */

function parseXStatus_(user, statusId, originalUrl, userNote) {
  const tz = CONFIG.TIMEZONE || Session.getScriptTimeZone();
  const now = new Date();
  const ym = Utilities.formatDate(now, tz, 'yyyy-MM');
  const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const failReasons = [];

  // 主源：api.fxtwitter.com（支持完整 X Articles 长文结构与普通推文）
  const fxRes = fetchXViaFxTwitter_(user, statusId, originalUrl, userNote, ym, today);
  if (fxRes.ok) {
    return fxRes.parsed;
  }
  failReasons.push(fxRes.reason);

  // 备源：api.vxtwitter.com（fxtwitter 限流 / 5xx / 异常 / 空正文时自动无缝切源）
  const vxRes = fetchXViaVxTwitter_(user, statusId, originalUrl, userNote, ym, today);
  if (vxRes.ok) {
    return vxRes.parsed;
  }
  failReasons.push(vxRes.reason);

  // 双源皆败：优雅降级进 02_个人知识池/_inbox_urls.md，绝不丢链
  return {
    kind: 'inbox_fallback',
    platformLabel: 'X·待补抓',
    displayTitle: '@' + user + ' status/' + statusId,
    fallbackReason: 'X 双源解析失败（' + failReasons.join('；') + '），已自动转入待抓队列防丢链',
  };
}

function fetchXViaFxTwitter_(user, statusId, originalUrl, userNote, ym, today) {
  const apiUrl = 'https://api.fxtwitter.com/' + encodeURIComponent(user) + '/status/' + statusId;
  let resp;
  try {
    resp = fetchWithRetry_(
      apiUrl,
      {
        method: 'get',
        muteHttpExceptions: true,
        headers: { 'User-Agent': USER_AGENT_ },
      },
      { maxAttempts: 2, retry429: false }
    );
  } catch (err) {
    return { ok: false, reason: 'fxtwitter 网络异常: ' + (err && err.message ? err.message : String(err)) };
  }

  const code = resp.getResponseCode();
  if (code !== 200) {
    return { ok: false, reason: 'fxtwitter HTTP ' + code };
  }

  let data;
  try {
    data = JSON.parse(resp.getContentText('UTF-8'));
  } catch (_) {
    return { ok: false, reason: 'fxtwitter 返回无效 JSON' };
  }

  const tweet = data && data.tweet;
  if (!tweet) {
    return { ok: false, reason: 'fxtwitter 未返回有效推文数据' };
  }

  const authorName = (tweet.author && tweet.author.name) || user;
  const authorHandle = (tweet.author && tweet.author.screen_name) || user;

  // 情况 1：X Articles 长文
  if (tweet.article && tweet.article.content && Array.isArray(tweet.article.content.blocks)) {
    const art = tweet.article;
    const rawTitle = art.title || ('X长文-' + authorHandle);
    const cleanTitle = sanitizeTitle_(rawTitle);
    const baseName = ym + '-X长文-' + cleanTitle;
    const coverUrl =
      (art.cover_media && art.cover_media.media_info && art.cover_media.media_info.original_img_url) || '';

    const mediaUrlById = {};
    (art.media_entities || []).forEach(function (m) {
      if (m && m.media_id && m.media_info && m.media_info.original_img_url) {
        mediaUrlById[String(m.media_id)] = m.media_info.original_img_url;
      }
    });

    const entityByKey = {};
    const rawEntityMap = art.content.entityMap || [];
    if (Array.isArray(rawEntityMap)) {
      rawEntityMap.forEach(function (item) {
        if (item && item.key !== undefined) {
          entityByKey[String(item.key)] = item.value || {};
        }
      });
    } else if (typeof rawEntityMap === 'object') {
      Object.keys(rawEntityMap).forEach(function (k) {
        entityByKey[String(k)] = rawEntityMap[k];
      });
    }

    const blocks = [];
    art.content.blocks.forEach(function (block) {
      const type = block.type || 'unstyled';
      const text = (block.text || '').trim();

      if (type === 'atomic') {
        (block.entityRanges || []).forEach(function (r) {
          const ent = entityByKey[String(r.key)];
          if (!ent) return;
          const eType = ent.type;
          const eData = ent.data || {};
          if (eType === 'MEDIA') {
            (eData.mediaItems || []).forEach(function (mi) {
              const imgUrl = mediaUrlById[String(mi.mediaId)];
              if (imgUrl) blocks.push({ type: 'img', url: imgUrl, alt: '配图' });
            });
          } else if (eType === 'MARKDOWN' && eData.markdown) {
            const parsedFence = parseCodeFence_(eData.markdown);
            blocks.push({ type: 'code', lang: parsedFence.lang, text: parsedFence.code });
          } else if (eType === 'TWEET' && eData.tweetId) {
            blocks.push({ type: 'tweet', url: 'https://x.com/i/status/' + eData.tweetId });
          } else if (eType === 'DIVIDER') {
            blocks.push({ type: 'hr' });
          }
        });
        return;
      }

      if (!text) return;

      const inlineLinks = [];
      (block.entityRanges || []).forEach(function (r) {
        const ent = entityByKey[String(r.key)];
        if (ent && ent.type === 'LINK' && ent.data && ent.data.url) {
          inlineLinks.push(ent.data.url);
        }
      });
      const fullText = inlineLinks.length > 0 ? text + ' (' + inlineLinks.join(', ') + ')' : text;

      if (type === 'header-one') blocks.push({ type: 'h1', text: fullText });
      else if (type === 'header-two') blocks.push({ type: 'h2', text: fullText });
      else if (type === 'header-three') blocks.push({ type: 'h3', text: fullText });
      else if (type === 'unordered-list-item') blocks.push({ type: 'ul', text: fullText });
      else if (type === 'ordered-list-item') blocks.push({ type: 'ol', text: fullText });
      else if (type === 'blockquote') blocks.push({ type: 'quote', text: fullText });
      else if (type === 'code-block') blocks.push({ type: 'code', lang: 'text', text: text });
      else blocks.push({ type: 'p', text: fullText });
    });

    if (blocks.length > 0 || coverUrl) {
      return {
        ok: true,
        parsed: {
          kind: 'x_article',
          parserEngine: 'fxtwitter',
          statusId: statusId,
          baseName: baseName,
          displayTitle: rawTitle,
          author: authorName + ' (@' + authorHandle + ')',
          sourceUrl: originalUrl,
          savedDate: today,
          note: userNote,
          coverUrl: coverUrl,
          blocks: blocks,
          tags: ['clipper', 'x-article'],
        },
      };
    }
  }

  // 情况 2：普通推文 / 长推文（Note Tweet）——附 6 位 statusId 尾缀防同作者系列帖重名碰撞
  const rawText = (tweet.text || '').trim();
  const snippet = sanitizeTitle_(rawText.split('\n')[0].slice(0, 24) || ('推文-' + statusId));
  const idTail = String(statusId).slice(-6);
  const baseName = ym + '-X推文-' + authorHandle + '-' + snippet + '-' + idTail;

  const blocks = [];
  rawText.split(/\n{2,}/).forEach(function (para) {
    const clean = para.trim();
    if (clean) blocks.push({ type: 'p', text: clean });
  });
  ((tweet.media && tweet.media.photos) || []).forEach(function (ph) {
    if (ph && ph.url) blocks.push({ type: 'img', url: ph.url, alt: '推文配图' });
  });
  ((tweet.media && tweet.media.videos) || []).forEach(function (vd) {
    if (vd && vd.thumbnail_url) blocks.push({ type: 'img', url: vd.thumbnail_url, alt: '视频封面' });
    if (vd && vd.url) blocks.push({ type: 'video', url: vd.url });
  });
  if (tweet.quote && tweet.quote.text) {
    blocks.push({
      type: 'quote',
      text: '引用 @' + ((tweet.quote.author && tweet.quote.author.screen_name) || 'unknown') + '：\n' + tweet.quote.text,
    });
  }

  if (blocks.length === 0) {
    return { ok: false, reason: 'fxtwitter 返回空正文' };
  }

  return {
    ok: true,
    parsed: {
      kind: 'x_tweet',
      parserEngine: 'fxtwitter',
      statusId: statusId,
      baseName: baseName,
      displayTitle: authorName + ' (@' + authorHandle + ')',
      author: authorName + ' (@' + authorHandle + ')',
      sourceUrl: originalUrl,
      savedDate: today,
      note: userNote,
      coverUrl: '',
      blocks: blocks,
      tags: ['clipper', 'x-tweet'],
    },
  };
}

function fetchXViaVxTwitter_(user, statusId, originalUrl, userNote, ym, today) {
  const apiUrl = 'https://api.vxtwitter.com/' + encodeURIComponent(user) + '/status/' + statusId;
  let resp;
  try {
    resp = fetchWithRetry_(
      apiUrl,
      {
        method: 'get',
        muteHttpExceptions: true,
        headers: { 'User-Agent': USER_AGENT_ },
      },
      { maxAttempts: 2, retry429: false }
    );
  } catch (err) {
    return { ok: false, reason: 'vxtwitter 网络异常: ' + (err && err.message ? err.message : String(err)) };
  }

  const code = resp.getResponseCode();
  if (code !== 200) {
    return { ok: false, reason: 'vxtwitter HTTP ' + code };
  }

  let data;
  try {
    data = JSON.parse(resp.getContentText('UTF-8'));
  } catch (_) {
    return { ok: false, reason: 'vxtwitter 返回无效 JSON' };
  }

  if (!data || typeof data !== 'object') {
    return { ok: false, reason: 'vxtwitter 未返回有效数据' };
  }
  if (data.code !== undefined && Number(data.code) !== 200) {
    return { ok: false, reason: 'vxtwitter code ' + data.code };
  }

  const authorName = data.user_name || (data.author && data.author.name) || user;
  const authorHandle = data.user_screen_name || (data.author && data.author.screen_name) || user;
  const rawText = String(data.text || '').trim();
  const snippet = sanitizeTitle_(rawText.split('\n')[0].slice(0, 24) || ('推文-' + statusId));
  const idTail = String(statusId).slice(-6);
  const baseName = ym + '-X推文-' + authorHandle + '-' + snippet + '-' + idTail;

  const blocks = [];
  rawText.split(/\n{2,}/).forEach(function (para) {
    const clean = para.trim();
    if (clean) blocks.push({ type: 'p', text: clean });
  });

  if (Array.isArray(data.media_extended) && data.media_extended.length > 0) {
    data.media_extended.forEach(function (m) {
      if (!m) return;
      const mType = String(m.type || '').toLowerCase();
      if (mType === 'image' || mType === 'photo') {
        if (m.url) blocks.push({ type: 'img', url: m.url, alt: m.altText || '推文配图' });
      } else if (mType === 'video' || mType === 'gif') {
        if (m.thumbnail_url) blocks.push({ type: 'img', url: m.thumbnail_url, alt: '视频封面' });
        if (m.url) blocks.push({ type: 'video', url: m.url });
      } else if (m.url) {
        blocks.push({ type: 'img', url: m.url, alt: m.altText || '推文配图' });
      }
    });
  } else if (Array.isArray(data.mediaURLs) && data.mediaURLs.length > 0) {
    data.mediaURLs.forEach(function (u) {
      if (!u) return;
      if (/video\.twimg\.com|\.(?:mp4|m3u8)(?:\?|$)/i.test(String(u))) {
        blocks.push({ type: 'video', url: u });
      } else {
        blocks.push({ type: 'img', url: u, alt: '推文配图' });
      }
    });
  }

  if (data.qrt && data.qrt.text) {
    blocks.push({
      type: 'quote',
      text: '引用 @' + (data.qrt.user_screen_name || 'unknown') + '：\n' + data.qrt.text,
    });
  }

  if (blocks.length === 0) {
    return { ok: false, reason: 'vxtwitter 返回空正文' };
  }

  return {
    ok: true,
    parsed: {
      kind: 'x_tweet',
      parserEngine: 'vxtwitter',
      statusId: statusId,
      baseName: baseName,
      displayTitle: authorName + ' (@' + authorHandle + ')',
      author: authorName + ' (@' + authorHandle + ')',
      sourceUrl: originalUrl,
      savedDate: today,
      note: userNote,
      coverUrl: '',
      blocks: blocks,
      tags: ['clipper', 'x-tweet'],
    },
  };
}

/* ==================== 解析器 C：YouTube 轻量字幕 + _inbox_urls.md / _INDEX.md ==================== */

function extractYouTubeVideoId_(url) {
  const s = String(url || '');
  const m1 = s.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:[^#]*&)?v=([A-Za-z0-9_-]{11})/i);
  if (m1) return m1[1];
  const m2 = s.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})/i);
  if (m2) return m2[1];
  const m3 = s.match(/^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{11})/i);
  if (m3) return m3[1];
  return '';
}

function detectInboxPlatform_(url) {
  const s = String(url || '').toLowerCase();
  if (/^https?:\/\/(?:mp\.weixin\.qq\.com|w\.url\.cn)\//.test(s)) return '微信公众号';
  if (/^https?:\/\/(?:www\.)?(?:xiaohongshu\.com|xhslink\.com)\//.test(s)) return '小红书';
  if (/^https?:\/\/(?:www\.|v\.|m\.)?(?:douyin\.com|iesdouyin\.com)\//.test(s)) return '抖音';
  if (/^https?:\/\/(?:www\.|m\.)?(?:bilibili\.com|b23\.tv)\//.test(s)) return 'B站';
  if (/^https?:\/\/(?:www\.|zhuanlan\.)?zhihu\.com\//.test(s)) return '知乎';
  if (/^https?:\/\/(?:www\.|m\.)?weibo\.(?:com|cn)\//.test(s)) return '微博';
  return '';
}

function extractBalancedJsonAfter_(html, marker) {
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html.charAt(i);
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch (_) {
          return null;
        }
      }
    }
  }
  return null;
}

function selectCaptionTrack_(tracks) {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const langs = CONFIG.YOUTUBE_SUBTITLE_LANGS || ['zh-Hans', 'zh-CN', 'zh', 'en'];
  for (let i = 0; i < langs.length; i++) {
    const target = langs[i].toLowerCase();
    // 优先人工字幕，其次自动字幕
    const manual = tracks.find(function (t) {
      return t && t.baseUrl && String(t.languageCode || '').toLowerCase() === target && t.kind !== 'asr';
    });
    if (manual) return manual;
    const auto = tracks.find(function (t) {
      return t && t.baseUrl && String(t.languageCode || '').toLowerCase() === target;
    });
    if (auto) return auto;
    const prefixMatch = tracks.find(function (t) {
      return t && t.baseUrl && String(t.languageCode || '').toLowerCase().indexOf(target + '-') === 0;
    });
    if (prefixMatch) return prefixMatch;
  }
  return tracks.find(function (t) {
    return t && t.baseUrl;
  }) || null;
}

function decodeHtmlEntities_(s) {
  // &amp; 必须最后解码，防止 &amp;lt; 被二次反转义；支持十六进制与大码位
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch (_) {
        return '';
      }
    })
    .replace(/&#(\d+);/g, function (_, n) {
      try {
        return String.fromCodePoint(Number(n));
      } catch (_) {
        return '';
      }
    })
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatTimestamp_(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return (m < 10 ? '0' + m : String(m)) + ':' + (r < 10 ? '0' + r : String(r));
}

function parseYouTubeCaptionsToParagraphs_(rawText) {
  const trimmed = String(rawText || '').trim();
  const segments = [];

  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed);
      (data.events || []).forEach(function (ev) {
        if (!ev || !Array.isArray(ev.segs)) return;
        const txt = ev.segs
          .map(function (seg) {
            return (seg && seg.utf8) || '';
          })
          .join('')
          .replace(/\r?\n+/g, ' ')
          .trim();
        if (txt) {
          segments.push({ startSec: (ev.tStartMs || 0) / 1000, text: txt });
        }
      });
    } catch (_) {}
  }

  if (segments.length === 0 && trimmed.indexOf('<text') >= 0) {
    const re = /<text\b[^>]*\bstart="([^"]+)"[^>]*>([\s\S]*?)<\/text>/gi;
    let m;
    while ((m = re.exec(trimmed)) !== null) {
      const txt = decodeHtmlEntities_(m[2]);
      if (txt) {
        segments.push({ startSec: parseFloat(m[1]) || 0, text: txt });
      }
    }
  }

  if (segments.length === 0) return [];

  // 按 ~45 秒或 ~220 字聚合成清爽分段，避免逐秒时间戳刷屏
  const paras = [];
  let bucketStart = segments[0].startSec;
  let buf = [];
  let bufLen = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const shouldFlush =
      buf.length > 0 && (seg.startSec - bucketStart >= 45 || bufLen >= 220);
    if (shouldFlush) {
      paras.push('[' + formatTimestamp_(bucketStart) + '] ' + buf.join(' '));
      bucketStart = seg.startSec;
      buf = [];
      bufLen = 0;
    }
    buf.push(seg.text);
    bufLen += seg.text.length;
  }
  if (buf.length > 0) {
    paras.push('[' + formatTimestamp_(bucketStart) + '] ' + buf.join(' '));
  }
  return paras;
}

function fetchYouTubeOEmbedTitle_(url) {
  try {
    const oembedUrl = 'https://www.youtube.com/oembed?url=' + encodeURIComponent(url) + '&format=json';
    const resp = UrlFetchApp.fetch(oembedUrl, {
      method: 'get',
      muteHttpExceptions: true,
      headers: { 'User-Agent': USER_AGENT_ },
    });
    if (resp.getResponseCode() === 200) {
      const data = JSON.parse(resp.getContentText('UTF-8'));
      return {
        title: (data && data.title) || '',
        author: (data && data.author_name) || '',
      };
    }
  } catch (_) {}
  return { title: '', author: '' };
}

function parseYouTubeUrl_(videoId, originalUrl, userNote) {
  const watchUrl = 'https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=zh-CN';
  const tz = CONFIG.TIMEZONE || Session.getScriptTimeZone();
  const ym = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

  // 默认直走极速 oEmbed → _inbox_urls.md，避免 GAS 机房 IP 撞 YouTube BotGuard 浪费 iOS 超时窗口
  if (!CONFIG.YOUTUBE_INLINE_CAPTIONS) {
    const oembed = fetchYouTubeOEmbedTitle_(originalUrl);
    return {
      kind: 'inbox_fallback',
      platformLabel: 'YouTube·待补字幕',
      displayTitle: oembed.title || ('YouTube-' + videoId),
      fallbackReason: '默认极速入队（回电脑交 yt-dlp / Gemini Notebook 消化，或在 CONFIG 设 YOUTUBE_INLINE_CAPTIONS=true）',
    };
  }

  let title = '';
  let author = 'YouTube';
  let description = '';
  let coverUrl = 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg';
  let captionParas = [];
  let captionLang = '';

  try {
    const resp = fetchWithRetry_(watchUrl, {
      method: 'get',
      muteHttpExceptions: true,
      headers: {
        'User-Agent': USER_AGENT_,
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
    if (resp.getResponseCode() === 200) {
      const html = resp.getContentText('UTF-8');
      const player =
        extractBalancedJsonAfter_(html, 'var ytInitialPlayerResponse =') ||
        extractBalancedJsonAfter_(html, 'ytInitialPlayerResponse =');
      if (player) {
        const vd = player.videoDetails || {};
        title = vd.title || title;
        author = vd.author || author;
        description = (vd.shortDescription || '').slice(0, 600);
        const tracks =
          player.captions &&
          player.captions.playerCaptionsTracklistRenderer &&
          player.captions.playerCaptionsTracklistRenderer.captionTracks;
        const chosen = selectCaptionTrack_(tracks);
        if (chosen && chosen.baseUrl) {
          captionLang = chosen.languageCode || '';
          const subUrl =
            chosen.baseUrl.indexOf('fmt=') >= 0 ? chosen.baseUrl : chosen.baseUrl + '&fmt=json3';
          // 仅允许请求 YouTube 官方 timedtext 接口（其自带官方签名参数，且绝不外发给第三方解析服务）
          if (!/^https:\/\/(?:www\.)?youtube\.com\/api\/timedtext\?/i.test(subUrl) || subUrl.indexOf('@') >= 0) {
            throw new Error('非官方 YouTube 字幕地址，已拒绝拉取');
          }
          const subResp = fetchWithRetry_(subUrl, {
            method: 'get',
            muteHttpExceptions: true,
            followRedirects: false,
            headers: { 'User-Agent': USER_AGENT_ },
          });
          if (subResp.getResponseCode() === 200) {
            captionParas = parseYouTubeCaptionsToParagraphs_(subResp.getContentText('UTF-8'));
          }
        }
      }
    }
  } catch (_) {}

  // 若无可用字幕（或遇到地区/同意页拦截），优雅降级进 _inbox_urls.md 待抓队列，绝不报错丢链
  if (captionParas.length === 0) {
    if (!title) {
      const oembed = fetchYouTubeOEmbedTitle_(originalUrl);
      title = oembed.title || ('YouTube-' + videoId);
    }
    return {
      kind: 'inbox_fallback',
      platformLabel: 'YouTube·待补字幕',
      displayTitle: title,
      fallbackReason: '无公开字幕或需桌面 yt-dlp / Gemini Notebook 消化',
    };
  }

  const rawTitle = title || ('YouTube-' + videoId);
  const cleanTitle = sanitizeTitle_(rawTitle);
  const baseName = ym + '-YouTube-' + cleanTitle + '-' + videoId.slice(-6);

  const blocks = [];
  if (description) {
    blocks.push({ type: 'h2', text: '视频简介' });
    blocks.push({ type: 'quote', text: description });
  }
  blocks.push({ type: 'h2', text: '字幕全文' + (captionLang ? '（' + captionLang + '）' : '') });
  let totalChars = 0;
  for (let i = 0; i < captionParas.length; i++) {
    if (totalChars + captionParas[i].length > CONFIG.MAX_TEXT_CHARS) {
      blocks.push({ type: 'p', text: '[提示] 字幕超过字符上限已截断，完整内容请看顶部原视频链接。' });
      break;
    }
    blocks.push({ type: 'p', text: captionParas[i] });
    totalChars += captionParas[i].length;
  }

  return {
    kind: 'youtube_transcript',
    statusId: videoId,
    baseName: baseName,
    displayTitle: rawTitle,
    author: author,
    sourceUrl: originalUrl,
    savedDate: today,
    note: userNote,
    coverUrl: coverUrl,
    blocks: blocks,
    tags: ['clipper', 'youtube', 'transcript'],
  };
}

function readDriveTextFile_(file) {
  if (!file) return '';
  if (file.getBlob && file.getBlob().getDataAsString) {
    return file.getBlob().getDataAsString('UTF-8');
  }
  if (typeof file.content === 'string') return file.content;
  return '';
}

function inboxHasPendingUrl_(content, url) {
  // 仅对未消费 `- [ ]` 行做精确边界匹配，防止 /demo123 误匹配 /demo12345 且允许 [x] 后按需重剪
  const lines = String(content || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/^\s*-\s*\[\s\]\s+/.test(line)) continue;
    const parts = line.split(' | ');
    for (let j = 0; j < parts.length; j++) {
      if (parts[j].trim() === url) return true;
    }
  }
  return false;
}

function appendToInboxQueue_(targetFolder, url, platformLabel, titleHint, userNote, dedupeKey) {
  const tz = CONFIG.TIMEZONE || Session.getScriptTimeZone();
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const fileName = CONFIG.INBOX_FILENAME || '_inbox_urls.md';
  const header =
    '# 待抓链接队列（_inbox_urls.md）\n\n' +
    '> 手机端分享的微信 / 小红书 / 抖音 / B 站 / 知乎 / 微博 / YouTube 链接先静默落盘于此。坐回电脑打开 Antigravity / Claude Code 说「消费待抓队列」即可按工作流 4B 批抓进知识池。\n\n';

  const iter = targetFolder.getFilesByName(fileName);
  const existingFile = iter.hasNext() ? iter.next() : null;
  let current = existingFile ? readDriveTextFile_(existingFile) : header;

  if (inboxHasPendingUrl_(current, url)) {
    return {
      ok: true,
      mode: 'inbox_duplicate_skipped',
      outputMode: 'inbox',
      title: '[' + platformLabel + '] ' + (titleHint || extractDomain_(url)),
      notifyTitle: 'ℹ️ 已在待抓队列中（跳过重复）',
      notifyBody: '[' + platformLabel + '] ' + (titleHint || url),
      folder: targetFolder.getName(),
      docUrl: '',
      mdUrl: existingFile ? existingFile.getUrl() : '',
      imagesInserted: 0,
      assetsSaved: 0,
    };
  }

  const label = titleHint ? sanitizeTitle_(titleHint) : extractDomain_(url);
  const notePart = userNote ? ' | 备注：' + String(userNote).replace(/[\r\n|]+/g, ' ').trim() : '';
  const line = '- [ ] ' + today + ' | [' + platformLabel + '] ' + label + ' | ' + url + notePart;
  const nextContent = (current.trim() ? current.trimEnd() + '\n' : header) + line + '\n';

  let savedFile;
  if (existingFile && existingFile.setContent) {
    existingFile.setContent(nextContent);
    savedFile = existingFile;
  } else {
    savedFile = targetFolder.createFile(fileName, nextContent, MimeType.PLAIN_TEXT);
  }

  return {
    ok: true,
    mode: 'inbox_queued',
    outputMode: 'inbox',
    dedupeKey: dedupeKey || '',
    title: '[' + platformLabel + '] ' + label,
    notifyTitle: '📥 已入待抓队列（' + fileName + '）',
    notifyBody: '[' + platformLabel + '] ' + label,
    folder: targetFolder.getName(),
    docUrl: '',
    mdUrl: savedFile.getUrl(),
    imagesInserted: 0,
    assetsSaved: 0,
  };
}

function appendToIndexFile_(targetFolder, savedDate, relPath, tags, summaryTitle) {
  const fileName = CONFIG.INDEX_FILENAME || '_INDEX.md';
  const header =
    '# 02_个人知识池 · 增量索引（_INDEX.md）\n\n' +
    '> 由 `scripts/scan_vault.py --sync-index` 或 iOS 剪藏器自动维护。突破 200+ 篇大库文件名盲扫与云端单页 100 条分页限制。\n\n' +
    '| 日期 | 相对路径 | 类型 / 标签 | 核心摘要 |\n' +
    '| :--- | :--- | :--- | :--- |\n';

  const iter = targetFolder.getFilesByName(fileName);
  const existingFile = iter.hasNext() ? iter.next() : null;
  const current = existingFile ? readDriveTextFile_(existingFile) : header;

  const cleanRel = String(relPath || '').replace(/[|\r\n`]+/g, ' ').trim();
  if (!cleanRel || current.indexOf('`' + cleanRel + '`') >= 0) {
    return;
  }
  const cleanTags = Array.isArray(tags) ? tags.join(', ') : String(tags || 'clipper');
  const cleanSum = String(summaryTitle || cleanRel).replace(/[|\r\n]+/g, ' ').trim().slice(0, 90);
  const row = '| ' + (savedDate || '') + ' | `' + cleanRel + '` | ' + cleanTags + ' | ' + cleanSum + ' |';
  const nextContent = (current.trim() ? current.trimEnd() + '\n' : header) + row + '\n';

  if (existingFile && existingFile.setContent) {
    existingFile.setContent(nextContent);
  } else {
    targetFolder.createFile(fileName, nextContent, MimeType.PLAIN_TEXT);
  }
}

/* ==================== 灵感速记入口（mode="memo" / 纯文本零外发直写 03_思考与成品库） ==================== */

function normalizeMemoTags_(rawTags) {
  let list = [];
  if (Array.isArray(rawTags)) {
    list = rawTags;
  } else if (typeof rawTags === 'string' && rawTags.trim()) {
    list = rawTags.split(/[\s,，、;；]+/);
  }
  const seen = {};
  const result = [];
  for (let i = 0; i < list.length; i++) {
    const clean = String(list[i] || '')
      .replace(/^#+/, '')
      .replace(/[\r\n#]+/g, '')
      .trim();
    if (!clean || seen[clean]) continue;
    seen[clean] = true;
    result.push('#' + clean);
  }
  return result;
}

function extractMemoPayload_(payload, isExplicitMemo) {
  const p = payload || {};
  const candidates = [p.text, p.memo, p.content, p.url];
  let primary = '';
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i] !== undefined && candidates[i] !== null) {
      const s = String(candidates[i]).trim();
      if (s) {
        primary = s;
        break;
      }
    }
  }

  let extraNote = p.note !== undefined && p.note !== null ? String(p.note).trim() : '';
  if (!primary && extraNote) {
    primary = extraNote;
    extraNote = '';
  } else if (primary && extraNote && primary === extraNote) {
    extraNote = '';
  }

  // 非显式 memo 模式下若未提供任何文本，直接返回空
  if (!primary && !isExplicitMemo) {
    return { text: '', note: '', tags: [] };
  }

  const maxChars = CONFIG.MAX_MEMO_CHARS || 20000;
  let normalized = primary.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (normalized.length > maxChars) {
    normalized = normalized.slice(0, maxChars).trimEnd() + '\n\n[提示] 灵感速记超过 ' + maxChars + ' 字符上限已截断。';
  }

  return {
    text: normalized,
    note: extraNote.replace(/\r\n/g, '\n').trim(),
    tags: normalizeMemoTags_(p.tags),
  };
}

function appendMemoToDrive_(memoText, memoNote, memoTags) {
  const memoFolder = resolveMemoFolder_();
  const tz = CONFIG.TIMEZONE || Session.getScriptTimeZone();
  const now = new Date();
  const ym = Utilities.formatDate(now, tz, 'yyyy-MM');
  const timestamp = Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm');
  const suffix = CONFIG.MEMO_FILE_SUFFIX || '-灵感速记.md';
  const fileName = ym + suffix;

  const header =
    '---\n' +
    'title: ' + yamlEscape_(ym + ' 灵感速记') + '\n' +
    'kind: "memo"\n' +
    'month: ' + yamlEscape_(ym) + '\n' +
    'tags: [memo, thoughts, personal-voice]\n' +
    '---\n\n' +
    '# ' + ym + ' 灵感速记\n\n' +
    '> 手机语音/文字闪念自动静默收口于此（`' +
    (CONFIG.PARENT_FOLDER_NAME || '00_AI_工作台') +
    '/' +
    memoFolder.getName() +
    '/`），供工作流 2 提取个人观点 Delta 与工作流 5 周日记忆蒸馏自动引用。\n';

  const tagsSuffix = memoTags && memoTags.length > 0 ? ' · ' + memoTags.join(' ') : '';
  const entryLines = ['### ' + timestamp + tagsSuffix, '', memoText];
  if (memoNote) {
    entryLines.push('', '> 备注：' + memoNote.replace(/\n+/g, ' '));
  }
  const entryBlock = entryLines.join('\n');

  const iter = memoFolder.getFilesByName(fileName);
  const existingFile = iter.hasNext() ? iter.next() : null;
  const current = existingFile ? readDriveTextFile_(existingFile) : '';

  const firstLine = memoText.split('\n')[0].trim();
  const preview = firstLine.length > 36 ? firstLine.slice(0, 36) + '…' : firstLine;

  // 同分钟内 iOS 弱网重试幂等保护：仅当文件末尾已是完全相同的同时间戳条目时跳过重复追加
  if (existingFile && current.trimEnd().endsWith(entryBlock.trimEnd())) {
    return {
      ok: true,
      mode: 'memo_duplicate_skipped',
      outputMode: 'memo',
      title: fileName,
      fileName: fileName,
      timestamp: timestamp,
      notifyTitle: 'ℹ️ 灵感已保存（跳过重复提交）',
      notifyBody: preview + '（' + fileName + '）',
      folder: memoFolder.getName(),
      docUrl: '',
      mdUrl: existingFile.getUrl(),
      imagesInserted: 0,
      assetsSaved: 0,
    };
  }

  const base = current.trim() ? current.trimEnd() : header.trimEnd();
  const nextContent = base + '\n\n' + entryBlock + '\n';

  let savedFile;
  if (existingFile && existingFile.setContent) {
    existingFile.setContent(nextContent);
    savedFile = existingFile;
  } else {
    savedFile = memoFolder.createFile(fileName, nextContent, MimeType.PLAIN_TEXT);
  }

  return {
    ok: true,
    mode: 'memo_saved',
    outputMode: 'memo',
    title: fileName,
    fileName: fileName,
    timestamp: timestamp,
    notifyTitle: '💡 灵感已存入 ' + memoFolder.getName(),
    notifyBody: preview + '（' + fileName + '）',
    folder: memoFolder.getName(),
    docUrl: '',
    mdUrl: savedFile.getUrl(),
    imagesInserted: 0,
    assetsSaved: 0,
  };
}

/* ==================== 解析器 B：普通公开网页双源高可用容灾（defuddle.md + r.jina.ai）→ 统一 IR ==================== */

function unquoteYamlScalar_(val) {
  const s = String(val || '').trim();
  if (s.length >= 2 && s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim();
  }
  if (s.length >= 2 && s.charAt(0) === "'" && s.charAt(s.length - 1) === "'") {
    return s.slice(1, -1).replace(/''/g, "'").trim();
  }
  return s;
}

function parseYamlFrontmatter_(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = text.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!m || !/^[A-Za-z0-9_-]+\s*:/m.test(m[1])) {
    return { meta: {}, body: text.trim() };
  }
  const meta = {};
  m[1].split('\n').forEach(function (line) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) {
      meta[kv[1].toLowerCase()] = unquoteYamlScalar_(kv[2]);
    }
  });
  return { meta: meta, body: text.slice(m[0].length).trim() };
}

function isHtmlErrorDocument_(body) {
  const s = String(body || '').trim();
  return /^<(?:!doctype\s+html|html)\b/i.test(s);
}

function fetchWebpageViaDefuddle_(url) {
  const defuddleUrl = 'https://defuddle.md/' + url;
  const headers = {
    Accept: 'text/markdown, text/plain;q=0.9',
    'User-Agent': USER_AGENT_,
  };
  if (CONFIG.DEFUDDLE_API_KEY) {
    headers['Authorization'] = 'Bearer ' + CONFIG.DEFUDDLE_API_KEY;
  }

  let resp;
  try {
    resp = fetchWithRetry_(
      defuddleUrl,
      {
        method: 'get',
        muteHttpExceptions: true,
        headers: headers,
      },
      { maxAttempts: 2, retry429: false }
    );
  } catch (err) {
    return { ok: false, reason: 'defuddle 网络异常: ' + (err && err.message ? err.message : String(err)) };
  }

  const code = resp.getResponseCode();
  if (code !== 200) {
    return { ok: false, reason: 'defuddle HTTP ' + code };
  }

  const raw = resp.getContentText('UTF-8');
  const fm = parseYamlFrontmatter_(raw);
  let contentBody = fm.body;
  if (!contentBody) {
    return { ok: false, reason: 'defuddle 返回空正文' };
  }
  if (isHtmlErrorDocument_(contentBody)) {
    return { ok: false, reason: 'defuddle 返回非正文 HTML' };
  }

  let rawTitle = fm.meta.title || '';
  const bodyLines = contentBody.split('\n');
  let firstNonEmptyIdx = -1;
  for (let i = 0; i < bodyLines.length; i++) {
    if (bodyLines[i].trim()) {
      firstNonEmptyIdx = i;
      break;
    }
  }
  if (firstNonEmptyIdx >= 0 && bodyLines[firstNonEmptyIdx].trim().startsWith('# ')) {
    const h1Title = bodyLines[firstNonEmptyIdx].trim().slice(2).trim();
    if (!rawTitle && h1Title) {
      rawTitle = h1Title;
    }
    // 避免与顶层渲染的 `# displayTitle` 产生重复一级标题
    if (rawTitle && h1Title && h1Title.toLowerCase() === rawTitle.toLowerCase()) {
      bodyLines.splice(firstNonEmptyIdx, 1);
      contentBody = bodyLines.join('\n').trim();
    }
  }

  if (!contentBody) {
    return { ok: false, reason: 'defuddle 仅含标题无正文' };
  }

  let truncated = false;
  if (contentBody.length > CONFIG.MAX_TEXT_CHARS) {
    contentBody = contentBody.slice(0, CONFIG.MAX_TEXT_CHARS);
    truncated = true;
  }

  const blocks = parseSimpleMarkdownToBlocks_(contentBody);
  if (blocks.length === 0) {
    return { ok: false, reason: 'defuddle 正文解析为空' };
  }

  return {
    ok: true,
    engine: 'defuddle',
    rawTitle: rawTitle || extractDomain_(url),
    author: fm.meta.author || extractDomain_(url),
    blocks: blocks,
    truncated: truncated,
  };
}

function fetchWebpageViaJina_(url) {
  const jinaUrl = 'https://r.jina.ai/' + url;
  const headers = {
    Accept: 'text/plain',
    'User-Agent': USER_AGENT_,
  };
  if (CONFIG.JINA_API_KEY) {
    headers['Authorization'] = 'Bearer ' + CONFIG.JINA_API_KEY;
  }

  let resp;
  try {
    resp = fetchWithRetry_(
      jinaUrl,
      {
        method: 'get',
        muteHttpExceptions: true,
        headers: headers,
      },
      { maxAttempts: 2, retry429: false }
    );
  } catch (err) {
    return { ok: false, reason: 'jina 网络异常: ' + (err && err.message ? err.message : String(err)) };
  }

  const code = resp.getResponseCode();
  if (code !== 200) {
    return { ok: false, reason: 'jina HTTP ' + code };
  }

  const md = String(resp.getContentText('UTF-8') || '').replace(/\r\n/g, '\n');
  const titleMatch = md.match(/^Title:\s*(.+)$/m);
  let rawTitle = titleMatch ? titleMatch[1].trim() : '';

  const marker = 'Markdown Content:';
  const idx = md.indexOf(marker);
  let contentBody = idx >= 0 ? md.slice(idx + marker.length).trim() : md.trim();
  if (!contentBody) {
    return { ok: false, reason: 'jina 返回空正文' };
  }
  if (isHtmlErrorDocument_(contentBody)) {
    return { ok: false, reason: 'jina 返回非正文 HTML' };
  }

  if (!rawTitle) {
    const h1Match = contentBody.match(/^#\s+(.+)$/m);
    if (h1Match) rawTitle = h1Match[1].trim();
  }

  let truncated = false;
  if (contentBody.length > CONFIG.MAX_TEXT_CHARS) {
    contentBody = contentBody.slice(0, CONFIG.MAX_TEXT_CHARS);
    truncated = true;
  }

  const blocks = parseSimpleMarkdownToBlocks_(contentBody);
  if (blocks.length === 0) {
    return { ok: false, reason: 'jina 正文解析为空' };
  }

  return {
    ok: true,
    engine: 'jina',
    rawTitle: rawTitle || extractDomain_(url),
    author: extractDomain_(url),
    blocks: blocks,
    truncated: truncated,
  };
}

function parseGeneralWebpage_(url, userNote) {
  const order =
    Array.isArray(CONFIG.WEBPAGE_PARSER_ORDER) && CONFIG.WEBPAGE_PARSER_ORDER.length > 0
      ? CONFIG.WEBPAGE_PARSER_ORDER
      : ['defuddle', 'jina'];
  const failReasons = [];
  let winner = null;

  for (let i = 0; i < order.length; i++) {
    const eng = String(order[i] || '').toLowerCase().trim();
    let res = null;
    if (eng === 'defuddle') {
      res = fetchWebpageViaDefuddle_(url);
    } else if (eng === 'jina') {
      res = fetchWebpageViaJina_(url);
    } else {
      continue;
    }
    if (res && res.ok) {
      winner = res;
      break;
    }
    failReasons.push((res && res.reason) || eng + ' 解析失败');
  }

  // 双引擎全失败：优雅降级落入 02_个人知识池/_inbox_urls.md，绝不丢链
  if (!winner) {
    return {
      kind: 'inbox_fallback',
      platformLabel: '公开网页·待补抓',
      displayTitle: extractDomain_(url),
      fallbackReason: '双源解析失败（' + failReasons.join('；') + '），已自动转入待抓队列防丢链',
    };
  }

  const rawTitle = winner.rawTitle || extractDomain_(url);
  const cleanTitle = sanitizeTitle_(rawTitle);
  const tz = CONFIG.TIMEZONE || Session.getScriptTimeZone();
  const now = new Date();
  const ym = Utilities.formatDate(now, tz, 'yyyy-MM');
  const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const baseName = ym + '-网页-' + cleanTitle;

  const blocks = winner.blocks.slice();
  if (winner.truncated) {
    blocks.push({
      type: 'p',
      text: '[提示] 原网页超过 ' + CONFIG.MAX_TEXT_CHARS + ' 字符上限已截断，完整内容请查阅顶部原始链接。',
    });
  }

  return {
    kind: 'webpage',
    parserEngine: winner.engine,
    baseName: baseName,
    displayTitle: rawTitle,
    author: winner.author || extractDomain_(url),
    sourceUrl: url,
    savedDate: today,
    note: userNote,
    coverUrl: '',
    blocks: blocks,
    tags: ['clipper', 'webpage'],
  };
}

function parseSimpleMarkdownToBlocks_(md) {
  const lines = String(md || '').split('\n');
  const blocks = [];
  let inCode = false;
  let codeLang = 'text';
  let codeBuf = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // 防止单行 ```inline code``` 误开启多行围栏吞掉全文
    if (!inCode && /^```[^`]+```$/.test(trimmed)) {
      const inner = trimmed.slice(3, -3).trim();
      if (inner) blocks.push({ type: 'code', lang: 'text', text: inner });
      continue;
    }

    if (trimmed.startsWith('```')) {
      if (inCode) {
        blocks.push({ type: 'code', lang: codeLang, text: codeBuf.join('\n') });
        codeBuf = [];
        codeLang = 'text';
        inCode = false;
      } else {
        const langMatch = trimmed.match(/^```\s*([A-Za-z0-9_+#.-]+)/);
        codeLang = langMatch ? langMatch[1] : 'text';
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    if (!trimmed) continue;

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      continue;
    }

    // 兼容普通图片 ![alt](url "title") 以及包裹在链接里的图片 [![alt](imgUrl)](linkUrl)（非重叠字符类消除 ReDoS）
    const linkedImgMatch = trimmed.match(/^\[!\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkedImgMatch) {
      blocks.push({ type: 'img', alt: linkedImgMatch[1] || '配图', url: linkedImgMatch[2] });
      continue;
    }
    const imgMatch = trimmed.match(/^!\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)$/);
    if (imgMatch) {
      blocks.push({ type: 'img', alt: imgMatch[1] || '配图', url: imgMatch[2] });
      continue;
    }

    if (trimmed.startsWith('#### ')) blocks.push({ type: 'h4', text: trimmed.slice(5) });
    else if (trimmed.startsWith('### ')) blocks.push({ type: 'h3', text: trimmed.slice(4) });
    else if (trimmed.startsWith('## ')) blocks.push({ type: 'h2', text: trimmed.slice(3) });
    else if (trimmed.startsWith('# ')) blocks.push({ type: 'h1', text: trimmed.slice(2) });
    else if (/^[-*+]\s+/.test(trimmed)) blocks.push({ type: 'ul', text: trimmed.replace(/^[-*+]\s+/, '') });
    else if (/^\d+\.\s+/.test(trimmed)) blocks.push({ type: 'ol', text: trimmed.replace(/^\d+\.\s+/, '') });
    else if (trimmed.startsWith('> ')) blocks.push({ type: 'quote', text: trimmed.slice(2) });
    else blocks.push({ type: 'p', text: trimmed });
  }

  if (codeBuf.length > 0) {
    blocks.push({ type: 'code', lang: codeLang, text: codeBuf.join('\n') });
  }
  return blocks;
}

/* ==================== 渲染器 1：原生 Google 文档 ==================== */

function writeToGoogleDoc_(parsed, targetFolder, imgCache, startedAt) {
  const dedupe = resolveNameOrExisting_(targetFolder, parsed.baseName, '');
  if (dedupe.existing) {
    return {
      skipped: true,
      fileId: dedupe.existing.getId ? dedupe.existing.getId() : '',
      title: dedupe.name + '（已存在，跳过重复创建）',
      url: dedupe.existing.getUrl(),
      imagesInserted: 0,
    };
  }

  let imgCount = 0;
  const saved = createDocWithCleanup_(dedupe.name, targetFolder, function (body) {
    const titleHeading =
      parsed.kind === 'x_tweet' ? DocumentApp.ParagraphHeading.HEADING2 : DocumentApp.ParagraphHeading.HEADING1;
    body.appendParagraph(parsed.displayTitle).setHeading(titleHeading);
    appendMetaBlock_(body, parsed);

    if (parsed.coverUrl) {
      if (
        CONFIG.INSERT_IMAGES &&
        imgCount < CONFIG.MAX_IMAGES_PER_DOC &&
        withinTimeBudget_(startedAt) &&
        insertImageSafe_(body, parsed.coverUrl, imgCache)
      ) {
        imgCount++;
      } else {
        body.appendParagraph('[封面图链接] ' + parsed.coverUrl);
      }
    }

    parsed.blocks.forEach(function (b) {
      if (b.type === 'h1') body.appendParagraph(b.text).setHeading(DocumentApp.ParagraphHeading.HEADING1);
      else if (b.type === 'h2') body.appendParagraph(b.text).setHeading(DocumentApp.ParagraphHeading.HEADING2);
      else if (b.type === 'h3') body.appendParagraph(b.text).setHeading(DocumentApp.ParagraphHeading.HEADING3);
      else if (b.type === 'h4') body.appendParagraph(b.text).setHeading(DocumentApp.ParagraphHeading.HEADING4);
      else if (b.type === 'ul') body.appendListItem(b.text).setGlyphType(DocumentApp.GlyphType.BULLET);
      else if (b.type === 'ol') body.appendListItem(b.text).setGlyphType(DocumentApp.GlyphType.NUMBER);
      else if (b.type === 'quote') appendQuoteParagraph_(body, b.text);
      else if (b.type === 'code') appendCodeBlock_(body, b.text);
      else if (b.type === 'hr') body.appendHorizontalRule();
      else if (b.type === 'tweet') {
        const p = body.appendParagraph('[引用推文] ' + b.url);
        p.setIndentStart(18);
      } else if (b.type === 'video') {
        body.appendParagraph('[附视频链接] ' + b.url);
      } else if (b.type === 'img') {
        if (
          CONFIG.INSERT_IMAGES &&
          imgCount < CONFIG.MAX_IMAGES_PER_DOC &&
          withinTimeBudget_(startedAt) &&
          insertImageSafe_(body, b.url, imgCache)
        ) {
          imgCount++;
        } else {
          body.appendParagraph('[配图链接' + (b.alt && b.alt !== '配图' ? '：' + b.alt : '') + '] ' + b.url);
        }
      } else if (b.text) {
        body.appendParagraph(b.text);
      }
    });
  });

  return {
    skipped: false,
    fileId: saved.docId,
    title: saved.name,
    url: saved.docUrl,
    imagesInserted: imgCount,
  };
}

/* ==================== 渲染器 2：标准 Markdown (.md) ==================== */

function writeToMarkdown_(parsed, mdFolder, mdImageMode, imgCache, startedAt) {
  const dedupe = resolveNameOrExisting_(mdFolder, parsed.baseName, '.md');
  if (dedupe.existing) {
    return {
      skipped: true,
      fileId: dedupe.existing.getId ? dedupe.existing.getId() : '',
      title: dedupe.name + '（已存在，跳过重复创建）',
      url: dedupe.existing.getUrl(),
      assetsSaved: 0,
    };
  }

  let assetsSaved = 0;
  let assetSubfolder = null;
  // 混入 statusId 与 dedupe.stem，根治 48 字截断碰撞及 DEDUPE_BY_NAME=false 下 _v2 误删 _v1 资产目录
  const uniqueSeed = (parsed.statusId ? String(parsed.statusId).slice(-8) : parsed.shortHash || '') + ':' + dedupe.stem;
  const assetSlug = slugifyAssetDir_(dedupe.stem, uniqueSeed);

  const resolveMdImage = function (imgUrl, fileStem) {
    if (mdImageMode !== 'drive_assets' || assetsSaved >= CONFIG.MAX_IMAGES_PER_DOC || !withinTimeBudget_(startedAt)) {
      return escapeMdUrl_(imgUrl);
    }
    try {
      const fetched = fetchImageBlobCached_(imgUrl, imgCache);
      if (!fetched) return escapeMdUrl_(imgUrl);
      const blob = fetched.blob;
      const ct = fetched.contentType;
      let ext = 'jpg';
      if (ct.indexOf('png') >= 0) ext = 'png';
      else if (ct.indexOf('gif') >= 0) ext = 'gif';
      else if (ct.indexOf('webp') >= 0) ext = 'webp';

      if (!assetSubfolder) {
        const assetsRoot = getOrCreateSubfolder_(mdFolder, 'assets');
        assetSubfolder = getOrCreateSubfolder_(assetsRoot, assetSlug);
      }
      const imgFileName = fileStem + '.' + ext;
      assetSubfolder.createFile(blob.copyBlob ? blob.copyBlob().setName(imgFileName) : blob.setName(imgFileName));
      assetsSaved++;
      return './assets/' + encodeURIComponent(assetSlug) + '/' + imgFileName;
    } catch (_) {
      return escapeMdUrl_(imgUrl);
    }
  };

  try {
    const lines = [];
    lines.push('---');
    lines.push('title: ' + yamlEscape_(parsed.displayTitle));
    lines.push('author: ' + yamlEscape_(parsed.author));
    lines.push('source: ' + yamlEscape_(parsed.sourceUrl));
    lines.push('saved_date: ' + yamlEscape_(parsed.savedDate));
    lines.push('kind: ' + yamlEscape_(parsed.kind));
    if (parsed.note) lines.push('note: ' + yamlEscape_(parsed.note));
    lines.push('tags: [' + parsed.tags.join(', ') + ']');
    lines.push('---');
    lines.push('');
    lines.push('# ' + parsed.displayTitle);
    lines.push('');
    lines.push('> 作者 / 来源：' + parsed.author + '  ');
    lines.push('> 原始链接：' + parsed.sourceUrl + '  ');
    lines.push('> 收藏日期：' + parsed.savedDate);
    if (parsed.note) lines.push('> 个人备注：' + parsed.note);
    lines.push('');

    if (parsed.coverUrl) {
      const coverRef = resolveMdImage(parsed.coverUrl, 'cover');
      lines.push('![封面](' + coverRef + ')');
      lines.push('');
    }

    let imgIdx = 0;
    let olIdx = 0;
    let prevType = '';
    parsed.blocks.forEach(function (b) {
      if ((prevType === 'ul' || prevType === 'ol') && b.type !== prevType) {
        lines.push('');
      }
      if (b.type !== 'ol') olIdx = 0;
      prevType = b.type;

      if (b.type === 'h1') lines.push('# ' + b.text, '');
      else if (b.type === 'h2') lines.push('## ' + b.text, '');
      else if (b.type === 'h3') lines.push('### ' + b.text, '');
      else if (b.type === 'h4') lines.push('#### ' + b.text, '');
      else if (b.type === 'ul') lines.push('- ' + b.text);
      else if (b.type === 'ol') {
        olIdx++;
        lines.push(olIdx + '. ' + b.text);
      } else if (b.type === 'quote') {
        String(b.text)
          .split('\n')
          .forEach(function (ql) {
            lines.push('> ' + ql);
          });
        lines.push('');
      } else if (b.type === 'code') {
        const parsedFence = parseCodeFence_(b.text, b.lang);
        if (parsedFence.code) {
          lines.push('```' + parsedFence.lang, parsedFence.code, '```', '');
        }
      } else if (b.type === 'hr') {
        lines.push('---', '');
      } else if (b.type === 'tweet') {
        lines.push('> [引用推文](' + escapeMdUrl_(b.url) + ')', '');
      } else if (b.type === 'video') {
        lines.push('[附视频链接](' + escapeMdUrl_(b.url) + ')', '');
      } else if (b.type === 'img') {
        imgIdx++;
        const pad = imgIdx < 10 ? '0' + imgIdx : String(imgIdx);
        const ref = resolveMdImage(b.url, 'img_' + pad);
        lines.push('![' + escapeMdAlt_(b.alt || '配图') + '](' + ref + ')', '');
      } else if (b.text) {
        lines.push(b.text, '');
      }
    });

    const mdContent = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    const created = mdFolder.createFile(dedupe.name, mdContent, MimeType.PLAIN_TEXT);

    return {
      skipped: false,
      fileId: created.getId ? created.getId() : '',
      title: dedupe.name,
      url: created.getUrl(),
      assetsSaved: assetsSaved,
    };
  } catch (err) {
    // 写入 .md 失败时清理半成品 assets 子目录，避免孤儿图片残留
    if (assetSubfolder && assetSubfolder.setTrashed) {
      try {
        assetSubfolder.setTrashed(true);
      } catch (_) {}
    }
    throw err;
  }
}

/* ==================== 排版、并发拉图、主键去重与安全护栏 ==================== */

function withinTimeBudget_(startedAt) {
  if (!startedAt) return true;
  return Date.now() - startedAt < CONFIG.EXECUTION_BUDGET_MS;
}

function prefetchImagesBatch_(parsed, imgCache, startedAt) {
  if (!withinTimeBudget_(startedAt)) return;
  const rawUrls = [];
  if (parsed.coverUrl) rawUrls.push(parsed.coverUrl);
  (parsed.blocks || []).forEach(function (b) {
    if (b.type === 'img' && b.url) rawUrls.push(b.url);
  });

  const uniqueUrls = [];
  const seen = {};
  for (let i = 0; i < rawUrls.length && uniqueUrls.length < CONFIG.MAX_IMAGES_PER_DOC; i++) {
    const fetchUrl = normalizeImageUrlForDocs_(rawUrls[i]);
    if (!fetchUrl || seen[fetchUrl]) continue;
    if (imgCache && Object.prototype.hasOwnProperty.call(imgCache, fetchUrl)) continue;
    try {
      assertPublicSafeUrl_(fetchUrl);
    } catch (_) {
      if (imgCache) imgCache[fetchUrl] = null;
      continue;
    }
    seen[fetchUrl] = true;
    uniqueUrls.push(fetchUrl);
  }
  if (uniqueUrls.length === 0) return;

  // 若宿主支持 UrlFetchApp.fetchAll，一次性并发拉取全部安全图片（耗时从 30s+ 压到 ~3-5s）
  if (typeof UrlFetchApp.fetchAll === 'function' && uniqueUrls.length > 1) {
    try {
      const reqs = uniqueUrls.map(function (u) {
        return {
          url: u,
          method: 'get',
          muteHttpExceptions: true,
          followRedirects: false,
          headers: { 'User-Agent': USER_AGENT_ },
        };
      });
      const resps = UrlFetchApp.fetchAll(reqs);
      for (let i = 0; i < resps.length; i++) {
        const u = uniqueUrls[i];
        const r = resps[i];
        const code = r.getResponseCode();
        if (code === 200) {
          imgCache[u] = validateImageBlob_(r.getBlob());
        } else if (code >= 300 && code < 400) {
          // 遇到 302 交由安全单图方法验证重定向目标
          fetchImageBlobCached_(u, imgCache);
        } else {
          imgCache[u] = null;
        }
      }
      return;
    } catch (_) {
      // fetchAll 偶发异常时回退到单图安全拉取
    }
  }

  for (let i = 0; i < uniqueUrls.length && withinTimeBudget_(startedAt); i++) {
    fetchImageBlobCached_(uniqueUrls[i], imgCache);
  }
}

function validateImageBlob_(blob) {
  if (!blob) return null;
  const ct = String(blob.getContentType() || '').toLowerCase();
  if (ct && !/^image\/(png|jpeg|jpg|gif|webp)\b/.test(ct)) {
    return null;
  }
  if (blob.getBytes) {
    const bytes = blob.getBytes();
    if (bytes && bytes.length > CONFIG.MAX_IMAGE_BYTES) {
      return null;
    }
  }
  return { blob: blob, contentType: ct };
}

function fetchWithRetry_(url, options, retryOpts) {
  const cfg = retryOpts || {};
  const maxAttempts = cfg.maxAttempts || 3;
  const retry429 = cfg.retry429 !== undefined ? cfg.retry429 : true;
  let lastResp = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    lastResp = UrlFetchApp.fetch(url, options);
    const code = lastResp.getResponseCode();
    const shouldRetry = (code === 429 && retry429) || code >= 500;
    if (!shouldRetry) {
      return lastResp;
    }
    if (attempt < maxAttempts && typeof Utilities !== 'undefined' && Utilities.sleep) {
      Utilities.sleep(800 * attempt);
    }
  }
  return lastResp;
}

function computeSourceDedupeKey_(url) {
  const xMatch = String(url || '').match(
    /^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i\/web|[^\/?#]+)\/(?:status|article)\/(\d+)/i
  );
  if (xMatch) {
    return 'x:' + xMatch[1];
  }
  const ytId = extractYouTubeVideoId_(url);
  if (ytId) {
    return 'yt:' + ytId;
  }
  // 网页去重：安全重拼 query（剔除常见追踪参数与 #fragment，绝不残留 ?& / && 且保留 s/t 等有效参数）
  const noHash = String(url || '').replace(/#.*$/, '');
  const qIdx = noHash.indexOf('?');
  let cleaned = noHash;
  if (qIdx >= 0) {
    const base = noHash.slice(0, qIdx);
    const trackingRe = /^(?:utm_[^=]+|fbclid|gclid|ref|spm|from|share_source|si)$/i;
    const kept = noHash
      .slice(qIdx + 1)
      .split('&')
      .filter(function (pair) {
        if (!pair) return false;
        const eqIdx = pair.indexOf('=');
        const key = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
        return !trackingRe.test(key);
      });
    cleaned = kept.length > 0 ? base + '?' + kept.join('&') : base;
  }
  return 'web:' + shortHashHex_(cleaned.toLowerCase());
}

function loadSeenIndex_() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(SEEN_INDEX_PROP_KEY_);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function getActiveFileUrl_(fileId) {
  if (!fileId) return '';
  try {
    const f = DriveApp.getFileById(fileId);
    if (!f) return '';
    if (f.isTrashed && f.isTrashed()) return '';
    return f.getUrl ? f.getUrl() : '';
  } catch (_) {
    return '';
  }
}

function lookupSeenEntry_(dedupeKey, outputMode) {
  const idx = loadSeenIndex_();
  const entry = idx[dedupeKey];
  if (!entry) return null;

  // 兼容旧字段名 (docId/mdId/title) 与紧凑字段名 (d/m/t)
  const docId = entry.d || entry.docId || '';
  const mdId = entry.m || entry.mdId || '';
  const docUrl = docId ? getActiveFileUrl_(docId) : '';
  const mdUrl = mdId ? getActiveFileUrl_(mdId) : '';
  const hasDoc = Boolean(docUrl);
  const hasMd = Boolean(mdUrl);

  const hit =
    (outputMode === 'gdoc' && hasDoc) ||
    (outputMode === 'markdown' && hasMd) ||
    (outputMode === 'both' && hasDoc && hasMd);
  if (!hit) return null;

  return {
    title: entry.t || entry.title || '',
    docId: docId,
    docUrl: docUrl,
    mdId: mdId,
    mdUrl: mdUrl,
  };
}

function utf8ByteLength_(str) {
  let bytes = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++; // skip low surrogate
    } else bytes += 3;
  }
  return bytes;
}

function recordSeenEntry_(dedupeKey, entry) {
  try {
    const idx = loadSeenIndex_();
    const prev = idx[dedupeKey] || {};
    // 紧凑结构：仅存截短标题与 fileId（省去冗余 URL），按真实 UTF-8 字节数严控 <= MAX_SEEN_INDEX_BYTES_（避开 GAS 9KB 硬上限）
    idx[dedupeKey] = {
      t: String(entry.title || prev.t || prev.title || '').slice(0, 48),
      d: entry.docId || prev.d || prev.docId || '',
      m: entry.mdId || prev.m || prev.mdId || '',
      ts: Date.now(),
    };

    const evictOldest = function () {
      const keys = Object.keys(idx);
      if (keys.length <= 1) return false;
      keys.sort(function (a, b) {
        return (idx[a].ts || 0) - (idx[b].ts || 0);
      });
      delete idx[keys[0]];
      return true;
    };

    while (Object.keys(idx).length > MAX_SEEN_INDEX_ENTRIES_) {
      if (!evictOldest()) break;
    }
    let serialized = JSON.stringify(idx);
    while (utf8ByteLength_(serialized) > MAX_SEEN_INDEX_BYTES_) {
      if (!evictOldest()) break;
      serialized = JSON.stringify(idx);
    }
    PropertiesService.getScriptProperties().setProperty(SEEN_INDEX_PROP_KEY_, serialized);
  } catch (_) {}
}

function createDocWithCleanup_(docName, targetFolder, builderFn) {
  const doc = DocumentApp.create(docName);
  const docId = doc.getId();
  const docUrl = doc.getUrl();
  try {
    const body = doc.getBody();
    builderFn(body);
    doc.saveAndClose();
    DriveApp.getFileById(docId).moveTo(targetFolder);
    return { name: docName, docId: docId, docUrl: docUrl };
  } catch (err) {
    try {
      doc.saveAndClose();
    } catch (_) {}
    try {
      DriveApp.getFileById(docId).setTrashed(true);
    } catch (_) {}
    throw err;
  }
}

function resolveNameOrExisting_(folder, baseName, ext) {
  const fullName = baseName + ext;
  const existingIter = folder.getFilesByName(fullName);
  if (existingIter.hasNext()) {
    if (CONFIG.DEDUPE_BY_NAME) {
      return { stem: baseName, name: fullName, existing: existingIter.next() };
    }
    let idx = 2;
    while (folder.getFilesByName(baseName + '_v' + idx + ext).hasNext()) {
      idx++;
    }
    return { stem: baseName + '_v' + idx, name: baseName + '_v' + idx + ext, existing: null };
  }
  return { stem: baseName, name: fullName, existing: null };
}

function getOrCreateSubfolder_(parentFolder, name) {
  const iter = parentFolder.getFoldersByName(name);
  if (iter.hasNext()) return iter.next();
  return parentFolder.createFolder(name);
}

function appendMetaBlock_(body, meta) {
  const lines = [
    '作者 / 来源：' + meta.author,
    '原始链接：' + meta.sourceUrl,
    '收藏日期：' + meta.savedDate,
  ];
  if (meta.note) lines.push('个人备注：' + meta.note);

  const p = body.appendParagraph(lines.join('\n'));
  p.editAsText().setFontSize(9).setForegroundColor('#5F6368');
  body.appendHorizontalRule();
}

function appendQuoteParagraph_(body, text) {
  const p = body.appendParagraph(text);
  p.setIndentStart(20);
  p.editAsText().setForegroundColor('#4A5568').setItalic(true);
}

function parseCodeFence_(rawMarkdown, fallbackLang) {
  const raw = String(rawMarkdown || '').trim();
  const openMatch = raw.match(/^```([A-Za-z0-9_+#.-]*)\s*\n?/);
  const lang = (openMatch && openMatch[1]) || fallbackLang || 'text';
  const code = raw
    .replace(/^```[^\n]*\n?/, '')
    .replace(/\n?```$/, '')
    .trim();
  return { lang: lang, code: code };
}

function appendCodeBlock_(body, rawMarkdown) {
  const parsed = parseCodeFence_(rawMarkdown);
  if (!parsed.code) return;
  const p = body.appendParagraph(parsed.code);
  p.setIndentStart(16);
  p.editAsText().setFontFamily('Courier New').setFontSize(9).setBackgroundColor('#F1F3F4');
}

function normalizeImageUrlForDocs_(imgUrl) {
  let u = String(imgUrl || '').trim();
  if (/pbs\.twimg\.com/i.test(u)) {
    if (/[?&]format=webp/i.test(u)) {
      u = u.replace(/([?&])format=webp/i, '$1format=jpg');
    } else if (/\.webp(\?|$)/i.test(u)) {
      u = u.replace(/\.webp(\?|$)/i, '.jpg$1');
    }
  }
  return u;
}

function fetchImageBlobCached_(imgUrl, imgCache) {
  const fetchUrl = normalizeImageUrlForDocs_(imgUrl);
  if (imgCache && Object.prototype.hasOwnProperty.call(imgCache, fetchUrl)) {
    return imgCache[fetchUrl];
  }

  let currentUrl = fetchUrl;
  for (let hop = 0; hop < 3; hop++) {
    try {
      assertPublicSafeUrl_(currentUrl);
    } catch (_) {
      if (imgCache) imgCache[fetchUrl] = null;
      return null;
    }
    let resp;
    try {
      resp = UrlFetchApp.fetch(currentUrl, {
        muteHttpExceptions: true,
        followRedirects: false,
        headers: { 'User-Agent': USER_AGENT_ },
      });
    } catch (_) {
      if (imgCache) imgCache[fetchUrl] = null;
      return null;
    }
    const code = resp.getResponseCode();
    if (code >= 300 && code < 400) {
      const headers = resp.getHeaders() || {};
      const loc = headers.Location || headers.location;
      if (!loc || !/^https?:\/\//i.test(loc)) {
        if (imgCache) imgCache[fetchUrl] = null;
        return null;
      }
      currentUrl = String(loc).trim();
      continue;
    }
    if (code !== 200) {
      if (imgCache) imgCache[fetchUrl] = null;
      return null;
    }
    const entry = validateImageBlob_(resp.getBlob());
    if (imgCache) imgCache[fetchUrl] = entry;
    return entry;
  }

  if (imgCache) imgCache[fetchUrl] = null;
  return null;
}

function insertImageSafe_(body, imgUrl, imgCache) {
  try {
    const fetched = fetchImageBlobCached_(imgUrl, imgCache);
    if (!fetched) return false;
    const ct = fetched.contentType;
    if (ct && !/^image\/(png|jpeg|jpg|gif)\b/.test(ct)) {
      return false;
    }
    const img = body.appendImage(fetched.blob);
    const w = img.getWidth();
    const h = img.getHeight();
    if (w > CONFIG.MAX_IMAGE_WIDTH_PX) {
      const ratio = CONFIG.MAX_IMAGE_WIDTH_PX / w;
      img.setWidth(CONFIG.MAX_IMAGE_WIDTH_PX);
      img.setHeight(Math.round(h * ratio));
    }
    return true;
  } catch (e) {
    return false;
  }
}

function expandShortUrlIfNeeded_(url) {
  const shortHostRe = /^https?:\/\/(?:t\.co|bit\.ly|tinyurl\.com|buff\.ly|ow\.ly|dlvr\.it|goo\.gl)\/[^\s?#]+/i;
  let current = url;
  for (let hop = 0; hop < 3 && shortHostRe.test(current); hop++) {
    assertPublicSafeHost_(current);
    try {
      const resp = UrlFetchApp.fetch(current, {
        method: 'get',
        followRedirects: false,
        muteHttpExceptions: true,
        headers: { 'User-Agent': USER_AGENT_ },
      });
      const code = resp.getResponseCode();
      const headers = resp.getHeaders() || {};
      const loc = headers.Location || headers.location;
      if (code >= 300 && code < 400 && loc && /^https?:\/\//i.test(loc)) {
        current = String(loc).trim();
        continue;
      }
      // 兼容 t.co 返回 200 HTML meta refresh 跳转
      if (code === 200) {
        const body = resp.getContentText ? resp.getContentText('UTF-8') : '';
        const metaMatch = String(body).match(/http-equiv=["']?refresh["']?[^>]*content=["'][^"']*url=([^"'\s>]+)/i);
        if (metaMatch && /^https?:\/\//i.test(metaMatch[1])) {
          current = decodeHtmlEntities_(metaMatch[1]);
          continue;
        }
      }
    } catch (_) {}
    break;
  }
  return current;
}

function assertPublicSafeHost_(url) {
  const m = String(url).match(/^https?:\/\/([^\/?#]+)/i);
  if (!m) {
    throw new Error('仅支持 http/https 公开链接');
  }
  if (m[1].indexOf('@') >= 0) {
    throw new Error('出于隐私与安全保护，拒绝包含认证信息（@）的链接');
  }
  const rawHost = m[1].toLowerCase();
  const host = (rawHost.startsWith('[')
    ? rawHost.replace(/\]:\d+$/, ']').replace(/^\[|\]$/g, '')
    : rawHost.replace(/:\d+$/, '')
  ).replace(/\.+$/, ''); // 剥离尾点（防 localhost. / docs.google.com. 绕过）

  // 拦截十进制整数 IP、十六进制 IP 与省略段短 IP（如 2130706433、0x7f000001、127.1）
  if (/^(?:\d+|0x[0-9a-f]+)$/i.test(host) || /^\d+\.\d+(?:\.\d+)?$/.test(host)) {
    throw new Error('出于隐私与安全保护，禁止剪藏非标准数字 IP 链接：' + host);
  }

  const blockedHostPatterns = [
    /^localhost$/,
    /^0\.0\.0\.0$/,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^169\.254\./,
    /^172\.(1[6-9]|2\d|3[0-1])\./,
    /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./, // CGNAT / Tailscale 100.64.0.0/10
    /^::1$/,
    /^::$/,
    /^(?:0{1,4}:){7}0{0,3}[01]$/, // 展开形态 IPv6 :: / ::1
    /^f[cd][0-9a-f]{2}:/, // IPv6 ULA fc00::/7
    /^fe[89ab][0-9a-f]:/, // IPv6 link-local fe80::/10
    /^::ffff:/, // IPv4-mapped IPv6
    /\.(local|internal|lan|corp|intranet|home\.arpa)$/,
    /^(docs|drive|mail|calendar|script)\.google\.com$/,
  ];
  for (let i = 0; i < blockedHostPatterns.length; i++) {
    if (blockedHostPatterns[i].test(host)) {
      throw new Error('出于隐私与安全保护，禁止剪藏内网或私有账号域链接：' + host);
    }
  }
}

function assertNoSensitiveQuery_(url) {
  // 同时校验 ?query 和 #fragment 中的敏感鉴权参数
  const sensitiveRe = /(?:^|[?&#])(?:token|access_token|id_token|auth|sig|signature|secret|password|api_key|apikey|x-amz-signature|x-amz-credential|x-goog-signature)=/i;
  if (sensitiveRe.test(String(url))) {
    throw new Error('链接包含疑似敏感鉴权参数（token/sig/auth/apikey），已拒绝发送给第三方解析服务');
  }
}

function assertPublicSafeUrl_(url) {
  assertPublicSafeHost_(url);
  assertNoSensitiveQuery_(url);
}

function resolveWorkbenchFolder_() {
  const root = DriveApp.getRootFolder();
  const parents = root.getFoldersByName(CONFIG.PARENT_FOLDER_NAME);
  if (parents.hasNext()) {
    return parents.next();
  }
  if (CONFIG.AUTO_CREATE_FOLDER) {
    return root.createFolder(CONFIG.PARENT_FOLDER_NAME);
  }
  throw new Error(
    '云盘根目录找不到文件夹：' + CONFIG.PARENT_FOLDER_NAME + '，请先运行初始化或在 CONFIG.TARGET_FOLDER_ID 填入目标文件夹 ID'
  );
}

function resolveTargetFolder_() {
  if (CONFIG.TARGET_FOLDER_ID) {
    return DriveApp.getFolderById(CONFIG.TARGET_FOLDER_ID);
  }
  const workbench = resolveWorkbenchFolder_();
  const targets = workbench.getFoldersByName(CONFIG.TARGET_FOLDER_NAME);
  if (targets.hasNext()) {
    return targets.next();
  }
  if (CONFIG.AUTO_CREATE_FOLDER) {
    return workbench.createFolder(CONFIG.TARGET_FOLDER_NAME);
  }
  throw new Error('在 ' + CONFIG.PARENT_FOLDER_NAME + ' 下找不到子目录：' + CONFIG.TARGET_FOLDER_NAME);
}

function resolveMemoFolder_() {
  if (CONFIG.MEMO_FOLDER_ID) {
    return DriveApp.getFolderById(CONFIG.MEMO_FOLDER_ID);
  }
  const workbench = resolveWorkbenchFolder_();
  const memoDirName = CONFIG.MEMO_FOLDER_NAME || '03_思考与成品库';
  const targets = workbench.getFoldersByName(memoDirName);
  if (targets.hasNext()) {
    return targets.next();
  }
  if (CONFIG.AUTO_CREATE_FOLDER) {
    return workbench.createFolder(memoDirName);
  }
  throw new Error('在 ' + CONFIG.PARENT_FOLDER_NAME + ' 下找不到子目录：' + memoDirName);
}

function getEffectiveSecretToken_() {
  // ScriptProperties 优先级高于 CONFIG.SECRET_TOKEN，保证 resetSecretToken() 轮换始终立即生效
  const saved = PropertiesService.getScriptProperties().getProperty(TOKEN_PROP_KEY_);
  if (saved && String(saved).trim()) {
    return String(saved).trim();
  }
  if (CONFIG.SECRET_TOKEN && CONFIG.SECRET_TOKEN !== 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN') {
    return String(CONFIG.SECRET_TOKEN).trim();
  }
  return '';
}

function errorResponse_(msg) {
  return jsonResponse({
    ok: false,
    error: msg,
    notifyTitle: '❌ 剪藏失败（未保存）',
    notifyBody: msg,
  });
}

function normalizeOutputMode_(raw) {
  const v = String(raw || 'markdown').toLowerCase().trim();
  if (v === 'gdoc' || v === 'markdown' || v === 'both' || v === 'inbox' || v === 'memo') return v;
  return 'markdown';
}

function normalizeMdImageMode_(raw) {
  const v = String(raw || 'remote_url').toLowerCase().trim();
  if (v === 'remote_url' || v === 'drive_assets') return v;
  return 'remote_url';
}

function parseRequestPayload_(e) {
  if (e && e.postData && e.postData.contents) {
    const raw = e.postData.contents.trim();
    if (raw.startsWith('{')) {
      return JSON.parse(raw);
    }
  }
  return (e && e.parameter) || {};
}

function extractFirstUrl_(input) {
  if (!input) return '';
  // 严格 ASCII URL 字符白名单，防止抖音/小红书分享口令中紧贴链接的中文（如 https://v.douyin.com/xxx/复制此链接）被吞入
  const m = String(input).match(/https?:\/\/[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+/i);
  if (!m) return '';
  let url = m[0];
  // 仅剥离未配对的尾部标点，保留维基百科等链接中配对的 (...)
  while (url.length > 0) {
    const last = url.charAt(url.length - 1);
    if (/[.,!?;:\]}'"]/.test(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ')') {
      const opens = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      if (closes > opens) {
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return url;
}

function extractDomain_(url) {
  const m = String(url).match(/https?:\/\/([^\/?#]+)/i);
  return m ? m[1].replace(/^www\./, '') : 'webpage';
}

function sanitizeTitle_(s) {
  const cleaned = String(s || '')
    .replace(/[\\/:*?"<>|#\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
  return cleaned || '未命名';
}

function shortHashHex_(input) {
  const str = String(input || '');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
  }
  return ('00000000' + h.toString(16)).slice(-6);
}

function slugifyAssetDir_(stem, uniqueSeed) {
  const suffix = shortHashHex_(uniqueSeed || stem);
  const ascii = String(stem || '')
    .replace(/[^\x20-\x7E]+/g, '-')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 32);
  return (ascii ? ascii + '-' : 'clip-') + suffix;
}

function escapeMdAlt_(alt) {
  return String(alt || '配图')
    .replace(/\r?\n/g, ' ')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .trim();
}

function escapeMdUrl_(url) {
  return String(url || '')
    .trim()
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\s/g, '%20');
}

function yamlEscape_(s) {
  const str = String(s || '').replace(/\r?\n/g, ' ').trim();
  return '"' + str.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
