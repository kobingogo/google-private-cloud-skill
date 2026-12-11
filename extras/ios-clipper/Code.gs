/**
 * Google AI Pro 私有云 · iOS 快捷指令一键剪藏器 v1.3.1
 * （零改代码自动生口令 + 并发锁 + 主键去重 + fetchAll 并发拉图 + 全链路 SSRF 门禁 + 三模式）
 *
 * 支持：
 *   1. X 长文（X Articles，含 /status/ 与 /article/ 链接）与普通推文：通过免登录 api.fxtwitter.com 提取完整结构、代码块语言、封面与配图
 *   2. 普通公开博客 / 资讯网页：通过 r.jina.ai 提取去边栏纯净正文
 *   3. 三种落盘模式（CONFIG.OUTPUT_MODE）：
 *      - 'markdown' ：（默认·零冗余）直接在 02_个人知识池/ 生成带 YAML 头的标准 .md（Obsidian / Notion / Agent 直吃）
 *      - 'gdoc'     ：生成内嵌实图的原生 Google 文档（最配 Gemini Notebook / 手机 @Google 云端硬盘）
 *      - 'both'     ：一次分享同时保存原生 Google 文档（根目录）+ markdown/ 子目录同名 .md（全平台通吃）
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
  // 若云盘尚未建好 00_AI_工作台/02_个人知识池，自动创建（独立使用剪藏器也能开箱即用）
  AUTO_CREATE_FOLDER: true,

  // 命名日期时区（默认北京时间，避免新脚本默认 UTC/美区时区导致月初日期偏移）
  TIMEZONE: 'Asia/Shanghai',

  // 去重开关：true = 同一主键（x:<statusId> / 标准化 URL 哈希）或同名文件已存在时跳过重复创建；false = 追加 _v2 / _v3
  DEDUPE_BY_NAME: true,

  // 【可选】若频繁剪藏普通网页遇 r.jina.ai 匿名 429 限流，可填入免费申请的 Jina API Key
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
};

const USER_AGENT_ = 'GoogleAppsScript-PrivateCloudClipper/1.3.1';
const TOKEN_PROP_KEY_ = 'CLIPPER_SECRET_TOKEN';
const SEEN_INDEX_PROP_KEY_ = 'CLIPPER_SEEN_INDEX_V1';
const MAX_SEEN_INDEX_ENTRIES_ = 120;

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
      smokeRes = clipUrlToDrive_(sampleUrl, '来自 initClipper 初始化冒烟测试', outputMode, mdImageMode, Date.now());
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
 *   { "token": "你的口令", "url": "https://x.com/...", "note": "可选备注", "mode": "markdown", "imageMode": "remote_url" }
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

    const rawUrl = extractFirstUrl_(payload.url);
    if (!rawUrl) {
      return errorResponse_('未识别到有效链接（url 为空）');
    }

    assertPublicSafeUrl_(rawUrl);
    const resolvedUrl = expandShortUrlIfNeeded_(rawUrl);
    assertPublicSafeUrl_(resolvedUrl);

    const outputMode = normalizeOutputMode_(payload.mode || CONFIG.OUTPUT_MODE);
    const mdImageMode = normalizeMdImageMode_(payload.imageMode || CONFIG.MD_IMAGE_MODE);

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

function clipUrlToDrive_(url, userNote, outputMode, mdImageMode, startedAt) {
  const startMs = startedAt || Date.now();
  const targetFolder = resolveTargetFolder_();
  const dedupeKey = computeSourceDedupeKey_(url);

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

  const notifyTitle = bothSkipped
    ? 'ℹ️ 已存在（跳过重复保存）'
    : '✅ 已静默存入 ' + targetFolder.getName();

  return {
    ok: true,
    mode: bothSkipped ? 'duplicate_skipped' : parsed.kind,
    outputMode: outputMode,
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
  return parseGeneralWebpage_(url, userNote);
}

/* ==================== 解析器 A：X 长文 / 推文 → 统一 IR ==================== */

function parseXStatus_(user, statusId, originalUrl, userNote) {
  const apiUrl = 'https://api.fxtwitter.com/' + encodeURIComponent(user) + '/status/' + statusId;
  const resp = fetchWithRetry_(apiUrl, {
    method: 'get',
    muteHttpExceptions: true,
    headers: { 'User-Agent': USER_AGENT_ },
  });

  if (resp.getResponseCode() !== 200) {
    throw new Error('拉取 X 内容失败（HTTP ' + resp.getResponseCode() + '），请确认该帖为公开状态');
  }

  const data = JSON.parse(resp.getContentText('UTF-8'));
  const tweet = data && data.tweet;
  if (!tweet) {
    throw new Error('接口未返回有效推文数据');
  }

  const authorName = (tweet.author && tweet.author.name) || user;
  const authorHandle = (tweet.author && tweet.author.screen_name) || user;
  const tz = CONFIG.TIMEZONE || Session.getScriptTimeZone();
  const ym = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

  // 情况 1：X Articles 长文
  if (tweet.article && tweet.article.content && tweet.article.content.blocks) {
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

    return {
      kind: 'x_article',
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
    };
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

  return {
    kind: 'x_tweet',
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
  };
}

/* ==================== 解析器 B：普通公开网页 → 统一 IR ==================== */

function parseGeneralWebpage_(url, userNote) {
  const jinaUrl = 'https://r.jina.ai/' + url;
  const headers = {
    'Accept': 'text/plain',
    'User-Agent': USER_AGENT_,
  };
  if (CONFIG.JINA_API_KEY) {
    headers['Authorization'] = 'Bearer ' + CONFIG.JINA_API_KEY;
  }

  const resp = fetchWithRetry_(jinaUrl, {
    method: 'get',
    muteHttpExceptions: true,
    headers: headers,
  });

  const code = resp.getResponseCode();
  if (code === 429) {
    throw new Error('r.jina.ai 触发匿名限流（HTTP 429），可稍后再试或在 CONFIG.JINA_API_KEY 填入免费 Key');
  }
  if (code !== 200) {
    throw new Error('网页正文提取失败（HTTP ' + code + '），可能是登录墙或反爬页面');
  }

  const md = resp.getContentText('UTF-8');
  const titleMatch = md.match(/^Title:\s*(.+)$/m);
  const rawTitle = titleMatch ? titleMatch[1].trim() : extractDomain_(url);
  const cleanTitle = sanitizeTitle_(rawTitle);

  const tz = CONFIG.TIMEZONE || Session.getScriptTimeZone();
  const ym = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const baseName = ym + '-网页-' + cleanTitle;

  const marker = 'Markdown Content:';
  const idx = md.indexOf(marker);
  let contentBody = idx >= 0 ? md.slice(idx + marker.length).trim() : md.trim();
  let truncated = false;
  if (contentBody.length > CONFIG.MAX_TEXT_CHARS) {
    contentBody = contentBody.slice(0, CONFIG.MAX_TEXT_CHARS);
    truncated = true;
  }

  const blocks = parseSimpleMarkdownToBlocks_(contentBody);
  if (truncated) {
    blocks.push({
      type: 'p',
      text: '[提示] 原网页超过 ' + CONFIG.MAX_TEXT_CHARS + ' 字符上限已截断，完整内容请查阅顶部原始链接。',
    });
  }

  return {
    kind: 'webpage',
    baseName: baseName,
    displayTitle: rawTitle,
    author: extractDomain_(url),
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

    // 兼容普通图片 ![alt](url "title") 以及包裹在链接里的图片 [![alt](imgUrl)](linkUrl)（允许 alt 内含单层 [标签]）
    const linkedImgMatch = trimmed.match(/^\[!\[((?:[^\]\n]|\[[^\]\n]*\])*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkedImgMatch) {
      blocks.push({ type: 'img', alt: linkedImgMatch[1] || '配图', url: linkedImgMatch[2] });
      continue;
    }
    const imgMatch = trimmed.match(/^!\[((?:[^\]\n]|\[[^\]\n]*\])*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)$/);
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
  // 混入 statusId / 6 位短哈希，根治 48 字截断导致的资产目录碰撞覆盖
  const uniqueSeed = parsed.statusId ? String(parsed.statusId).slice(-8) : parsed.shortHash || shortHashHex_(dedupe.stem);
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

function fetchWithRetry_(url, options) {
  const maxAttempts = 3;
  let lastResp = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    lastResp = UrlFetchApp.fetch(url, options);
    const code = lastResp.getResponseCode();
    if (code !== 429 && code < 500) {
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
  // 网页去重：去掉常见追踪参数与 #fragment 后做短哈希
  const cleaned = String(url || '')
    .replace(/#.*$/, '')
    .replace(/([?&])(utm_[^=&]+|fbclid|gclid|ref|spm|from|s|t)=[^&]*/gi, '$1')
    .replace(/[?&]+$/, '')
    .toLowerCase();
  return 'web:' + shortHashHex_(cleaned);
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

function fileStillActive_(fileId) {
  if (!fileId) return false;
  try {
    const f = DriveApp.getFileById(fileId);
    if (!f) return false;
    if (f.isTrashed && f.isTrashed()) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function lookupSeenEntry_(dedupeKey, outputMode) {
  const idx = loadSeenIndex_();
  const entry = idx[dedupeKey];
  if (!entry) return null;

  const hasDoc = entry.docId ? fileStillActive_(entry.docId) : false;
  const hasMd = entry.mdId ? fileStillActive_(entry.mdId) : false;

  if (outputMode === 'gdoc' && hasDoc) return entry;
  if (outputMode === 'markdown' && hasMd) return entry;
  if (outputMode === 'both' && hasDoc && hasMd) return entry;
  return null;
}

function recordSeenEntry_(dedupeKey, entry) {
  try {
    const idx = loadSeenIndex_();
    const prev = idx[dedupeKey] || {};
    idx[dedupeKey] = {
      title: entry.title || prev.title || '',
      docId: entry.docId || prev.docId || '',
      docUrl: entry.docUrl || prev.docUrl || '',
      mdId: entry.mdId || prev.mdId || '',
      mdUrl: entry.mdUrl || prev.mdUrl || '',
      ts: Date.now(),
    };
    const keys = Object.keys(idx);
    if (keys.length > MAX_SEEN_INDEX_ENTRIES_) {
      keys.sort(function (a, b) {
        return (idx[a].ts || 0) - (idx[b].ts || 0);
      });
      const dropCount = keys.length - MAX_SEEN_INDEX_ENTRIES_;
      for (let i = 0; i < dropCount; i++) {
        delete idx[keys[i]];
      }
    }
    PropertiesService.getScriptProperties().setProperty(SEEN_INDEX_PROP_KEY_, JSON.stringify(idx));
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
    const resp = UrlFetchApp.fetch(currentUrl, {
      muteHttpExceptions: true,
      followRedirects: false,
      headers: { 'User-Agent': USER_AGENT_ },
    });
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
    assertPublicSafeUrl_(current);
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
    } catch (_) {}
    break;
  }
  return current;
}

function assertPublicSafeUrl_(url) {
  const m = String(url).match(/^https?:\/\/([^\/?#]+)/i);
  if (!m) {
    throw new Error('仅支持 http/https 公开链接');
  }
  if (m[1].indexOf('@') >= 0) {
    throw new Error('出于隐私与安全保护，拒绝包含认证信息（@）的链接');
  }
  const rawHost = m[1].toLowerCase();
  const host = rawHost.startsWith('[')
    ? rawHost.replace(/\]:\d+$/, ']').replace(/^\[|\]$/g, '')
    : rawHost.replace(/:\d+$/, '');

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

  // 同时校验 ?query 和 #fragment 中的敏感鉴权参数
  const sensitiveRe = /(?:^|[?&#])(?:token|access_token|id_token|auth|sig|signature|secret|password|api_key|apikey|x-amz-signature|x-amz-credential|x-goog-signature)=/i;
  if (sensitiveRe.test(String(url))) {
    throw new Error('链接包含疑似敏感鉴权参数（token/sig/auth/apikey），已拒绝发送给第三方解析服务');
  }
}

function resolveTargetFolder_() {
  if (CONFIG.TARGET_FOLDER_ID) {
    return DriveApp.getFolderById(CONFIG.TARGET_FOLDER_ID);
  }
  const root = DriveApp.getRootFolder();
  const parents = root.getFoldersByName(CONFIG.PARENT_FOLDER_NAME);
  let workbench;
  if (parents.hasNext()) {
    workbench = parents.next();
  } else if (CONFIG.AUTO_CREATE_FOLDER) {
    workbench = root.createFolder(CONFIG.PARENT_FOLDER_NAME);
  } else {
    throw new Error(
      '云盘根目录找不到文件夹：' + CONFIG.PARENT_FOLDER_NAME + '，请先运行初始化或在 CONFIG.TARGET_FOLDER_ID 填入目标文件夹 ID'
    );
  }
  const targets = workbench.getFoldersByName(CONFIG.TARGET_FOLDER_NAME);
  if (targets.hasNext()) {
    return targets.next();
  }
  if (CONFIG.AUTO_CREATE_FOLDER) {
    return workbench.createFolder(CONFIG.TARGET_FOLDER_NAME);
  }
  throw new Error('在 ' + CONFIG.PARENT_FOLDER_NAME + ' 下找不到子目录：' + CONFIG.TARGET_FOLDER_NAME);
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
  if (v === 'gdoc' || v === 'markdown' || v === 'both') return v;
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
  const m = String(input).match(/https?:\/\/[^\s"'<>]+/i);
  if (!m) return '';
  let url = m[0];
  // 仅剥离未配对的尾部标点，保留维基百科等链接中配对的 (...)
  while (url.length > 0) {
    const last = url.charAt(url.length - 1);
    if (/[.,!?;:\]}'"，。！？；：）】》]/.test(last)) {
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
