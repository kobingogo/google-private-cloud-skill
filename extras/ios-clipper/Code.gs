/**
 * Google AI Pro 私有云 · iOS 快捷指令一键剪藏器 v1.3（零改代码自动生口令 + 三模式：Google 文档 / Markdown / 双存）
 * 支持：
 *   1. X 长文（X Articles）与普通推文：通过免登录 api.fxtwitter.com 提取完整标题、段落、列表、代码块、引用推文、封面与配图
 *   2. 普通公开博客 / 资讯网页：通过 r.jina.ai 提取去边栏纯净正文
 *   3. 三种落盘模式（CONFIG.OUTPUT_MODE）：
 *      - 'gdoc'     ：生成内嵌实图的原生 Google 文档（最配 Gemini Notebook / 手机 @Google 云端硬盘）
 *      - 'markdown' ：生成带标准 YAML 头的 .md 文件（Obsidian / Notion / Claude Code / tobi/qmd 直吃）
 *      - 'both'     ：一次分享同时保存原生 Google 文档 + markdown/ 子目录同名 .md（全平台通吃）
 *
 * 极简部署（无需改代码）：
 *   1. 制作副本或新建项目粘贴本文件 → 顶部函数下拉栏选 `initClipper` 点「运行」
 *      （自动生成 32 位随机口令存入 ScriptProperties + 自动建目录 + 跑通真机冒烟测试）
 *   2. 从底部执行日志复制生成的随机口令
 *   3. 点右上角「部署 → 新建部署 → Web 应用」（执行身份：我；谁可以访问：所有人），复制 /exec 网址填进 iPhone 快捷指令即可
 */

const CONFIG = {
  // 【免手改】保持默认即可，点一次顶部 `initClipper` 会自动生成 32 位随机口令并安全存入 ScriptProperties；
  // 若习惯硬编码口令，也可直接把下方改成你自己的 32 位随机串（优先生效）
  SECRET_TOKEN: 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN',

  // 【核心开关 1】输出模式：'markdown'（默认·零冗余全平台通用） | 'gdoc'（仅原生 Google 文档） | 'both'（两者双存）
  OUTPUT_MODE: 'markdown',

  // 【核心开关 2】Markdown 配图方式：
  //   'remote_url'   → 保留原图 URL（单文件最轻量，导入 Notion 时图片自动渲染）
  //   'drive_assets' → 下载图片存至 assets/<文章slug>/ 并写相对路径（Obsidian 本地离线永久防删帖裂图）
  MD_IMAGE_MODE: 'remote_url',

  // both 模式下 .md 文件存放的子目录名（留空则直接放进 02_个人知识池 同目录）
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

  // 同名文档去重：true = 遇到同名已存在文档直接跳过并返回已有链接；false = 自动追加 _v2 / _v3
  DEDUPE_BY_NAME: true,

  // 【可选】若频繁剪藏普通网页遇 r.jina.ai 匿名 429 限流，可填入免费申请的 Jina API Key
  JINA_API_KEY: '',

  // 是否在原生 Google 文档中自动拉取并插入封面与正文配图（单图失败自动降级为链接，绝不导致保存失败）
  INSERT_IMAGES: true,
  // 450px 适配 Google Docs 默认 A4 / Letter 页边距内容区宽度，避免裁切溢出
  MAX_IMAGE_WIDTH_PX: 450,
  MAX_IMAGES_PER_DOC: 20,

  // 单篇网页正文字符上限（防止超长页面触发 Apps Script 6 分钟超时）
  MAX_TEXT_CHARS: 80000,
};

const TOKEN_PROP_KEY_ = 'CLIPPER_SECRET_TOKEN';

/**
 * 【推荐首次一键初始化】在顶部函数下拉栏选 `initClipper` 点「运行」：
 *   1. 自动生成 32 位高熵随机口令并存入 ScriptProperties（重复运行不会覆盖旧口令，防手机失联）
 *   2. 自动定位或创建 00_AI_工作台/02_个人知识池
 *   3. 跑一次真机 X 长文冒烟测试，并在日志里清晰打印你的口令与测试结果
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
  const sampleUrl = 'https://x.com/KobinFlow/status/2130100156163113416';
  const res = clipUrlToDrive_(sampleUrl, '来自 initClipper 初始化冒烟测试', outputMode, mdImageMode);

  const lines = [
    '',
    '================ 初始化成功（直接复制下方口令） ================',
    '你的专属口令 (token): ' + token + (newlyGenerated ? '  [本次新生成]' : '  [沿用已有口令]'),
    '当前输出模式 (mode): ' + outputMode + ' | Markdown 配图: ' + mdImageMode,
    '冒烟测试结果: ' + res.notifyTitle + ' — ' + res.notifyBody,
  ];
  if (res.docUrl) lines.push('  - 原生 Google 文档: ' + res.docUrl);
  if (res.mdUrl) lines.push('  - 通用 Markdown: ' + res.mdUrl);
  lines.push('下一步：点右上角「部署 → 新建部署 → Web 应用 → 谁可以访问选『所有人』」，');
  lines.push('把生成的 /exec 网址和上方口令填进 iPhone 快捷指令即可！');
  lines.push('================================================================');
  Logger.log(lines.join('\n'));
  return { token: token, smokeTest: res };
}

/**
 * 如怀疑口令泄露，可在顶部选 `resetSecretToken` 点运行强制轮换新口令（轮换后记得同步更新手机快捷指令）
 */
function resetSecretToken() {
  const newToken = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty(TOKEN_PROP_KEY_, newToken);
  Logger.log('已重置专属口令 (token): ' + newToken);
  return newToken;
}

/**
 * 浏览器直接打开 Web App 链接时用于探活（仅返回最小状态，不暴露额外指纹）
 */
function doGet() {
  return jsonResponse({ ok: true, status: 'ready' });
}

/**
 * iOS 快捷指令 POST 入口
 * 请求体 JSON 示例：
 *   { "token": "你的口令", "url": "https://x.com/...", "note": "可选备注", "mode": "both", "imageMode": "remote_url" }
 */
function doPost(e) {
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

    const resolvedUrl = expandShortUrlIfNeeded_(rawUrl);
    assertPublicSafeUrl_(resolvedUrl);

    const outputMode = normalizeOutputMode_(payload.mode || CONFIG.OUTPUT_MODE);
    const mdImageMode = normalizeMdImageMode_(payload.imageMode || CONFIG.MD_IMAGE_MODE);

    const result = clipUrlToDrive_(resolvedUrl, payload.note || '', outputMode, mdImageMode);
    return jsonResponse(result);
  } catch (err) {
    return errorResponse_(err && err.message ? err.message : String(err));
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
    normalizeMdImageMode_(CONFIG.MD_IMAGE_MODE)
  );
  Logger.log(JSON.stringify(res, null, 2));
}

/* ==================== 核心剪藏与统一渲染调度 ==================== */

function clipUrlToDrive_(url, userNote, outputMode, mdImageMode) {
  const targetFolder = resolveTargetFolder_();
  const parsed = parseSourceUrl_(url, userNote);
  const imgCache = {};

  let gdocRes = null;
  let mdRes = null;

  if (outputMode === 'gdoc' || outputMode === 'both') {
    gdocRes = writeToGoogleDoc_(parsed, targetFolder, imgCache);
  }
  if (outputMode === 'markdown' || outputMode === 'both') {
    const mdFolder =
      outputMode === 'both' && CONFIG.MD_SUBFOLDER_NAME
        ? getOrCreateSubfolder_(targetFolder, CONFIG.MD_SUBFOLDER_NAME)
        : targetFolder;
    mdRes = writeToMarkdown_(parsed, mdFolder, mdImageMode, imgCache);
  }

  const primaryTitle =
    (gdocRes && !gdocRes.skipped && gdocRes.title) ||
    (mdRes && !mdRes.skipped && mdRes.title) ||
    (gdocRes && gdocRes.title) ||
    (mdRes && mdRes.title) ||
    parsed.baseName;
  const bothSkipped =
    (gdocRes ? gdocRes.skipped : true) && (mdRes ? mdRes.skipped : true);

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
  const xMatch = url.match(
    /^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i\/web|([^\/?#]+))\/status\/(\d+)/i
  );
  if (xMatch) {
    const user = xMatch[1] || 'i';
    const statusId = xMatch[2];
    return parseXStatus_(user, statusId, url, userNote);
  }
  if (/^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\//i.test(url)) {
    throw new Error('暂仅支持包含 /status/数字ID 的公开推文或 X 长文链接，请点帖子「分享链接」后再试');
  }
  return parseGeneralWebpage_(url, userNote);
}

/* ==================== 解析器 A：X 长文 / 推文 → 统一 IR ==================== */

function parseXStatus_(user, statusId, originalUrl, userNote) {
  const apiUrl = 'https://api.fxtwitter.com/' + encodeURIComponent(user) + '/status/' + statusId;
  const resp = UrlFetchApp.fetch(apiUrl, {
    method: 'get',
    muteHttpExceptions: true,
    headers: { 'User-Agent': 'GoogleAppsScript-PrivateCloudClipper/1.2' },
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
            blocks.push({ type: 'code', text: eData.markdown });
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
      else if (type === 'code-block') blocks.push({ type: 'code', text: text });
      else blocks.push({ type: 'p', text: fullText });
    });

    return {
      kind: 'x_article',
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

  // 情况 2：普通推文 / 长推文（Note Tweet）
  const rawText = (tweet.text || '').trim();
  const snippet = sanitizeTitle_(rawText.split('\n')[0].slice(0, 28) || ('推文-' + statusId));
  const baseName = ym + '-X推文-' + authorHandle + '-' + snippet;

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
    'User-Agent': 'GoogleAppsScript-PrivateCloudClipper/1.2',
  };
  if (CONFIG.JINA_API_KEY) {
    headers['Authorization'] = 'Bearer ' + CONFIG.JINA_API_KEY;
  }

  const resp = UrlFetchApp.fetch(jinaUrl, {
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
  const lines = md.split('\n');
  const blocks = [];
  let inCode = false;
  let codeBuf = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      if (inCode) {
        blocks.push({ type: 'code', text: codeBuf.join('\n') });
        codeBuf = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      continue;
    }

    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/);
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
    blocks.push({ type: 'code', text: codeBuf.join('\n') });
  }
  return blocks;
}

/* ==================== 渲染器 1：原生 Google 文档 ==================== */

function writeToGoogleDoc_(parsed, targetFolder, imgCache) {
  const dedupe = resolveNameOrExisting_(targetFolder, parsed.baseName, '');
  if (dedupe.existing) {
    return {
      skipped: true,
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
      if (CONFIG.INSERT_IMAGES && imgCount < CONFIG.MAX_IMAGES_PER_DOC && insertImageSafe_(body, parsed.coverUrl, imgCache)) {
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
        if (CONFIG.INSERT_IMAGES && imgCount < CONFIG.MAX_IMAGES_PER_DOC && insertImageSafe_(body, b.url, imgCache)) {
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
    title: saved.name,
    url: saved.docUrl,
    imagesInserted: imgCount,
  };
}

/* ==================== 渲染器 2：标准 Markdown (.md) ==================== */

function writeToMarkdown_(parsed, mdFolder, mdImageMode, imgCache) {
  const dedupe = resolveNameOrExisting_(mdFolder, parsed.baseName, '.md');
  if (dedupe.existing) {
    return {
      skipped: true,
      title: dedupe.name + '（已存在，跳过重复创建）',
      url: dedupe.existing.getUrl(),
      assetsSaved: 0,
    };
  }

  let assetsSaved = 0;
  let assetSubfolder = null;
  const assetSlug = slugifyAssetDir_(dedupe.stem);

  const resolveMdImage = function (imgUrl, fileStem) {
    if (mdImageMode !== 'drive_assets' || assetsSaved >= CONFIG.MAX_IMAGES_PER_DOC) {
      return imgUrl;
    }
    try {
      const fetched = fetchImageBlobCached_(imgUrl, imgCache);
      if (!fetched) return imgUrl;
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
      return './assets/' + assetSlug + '/' + imgFileName;
    } catch (_) {
      return imgUrl;
    }
  };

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
      const cleaned = stripCodeFence_(b.text);
      if (cleaned) {
        lines.push('```text', cleaned, '```', '');
      }
    } else if (b.type === 'hr') {
      lines.push('---', '');
    } else if (b.type === 'tweet') {
      lines.push('> [引用推文](' + b.url + ')', '');
    } else if (b.type === 'video') {
      lines.push('[附视频链接](' + b.url + ')', '');
    } else if (b.type === 'img') {
      imgIdx++;
      const pad = imgIdx < 10 ? '0' + imgIdx : String(imgIdx);
      const ref = resolveMdImage(b.url, 'img_' + pad);
      lines.push('![' + (b.alt || '配图') + '](' + ref + ')', '');
    } else if (b.text) {
      lines.push(b.text, '');
    }
  });

  const mdContent = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  const created = mdFolder.createFile(dedupe.name, mdContent, MimeType.PLAIN_TEXT);

  return {
    skipped: false,
    title: dedupe.name,
    url: created.getUrl(),
    assetsSaved: assetsSaved,
  };
}

/* ==================== 排版、安全与工具函数 ==================== */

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

function stripCodeFence_(rawMarkdown) {
  return String(rawMarkdown || '')
    .replace(/^```[^\n]*\n?/, '')
    .replace(/\n?```$/, '')
    .trim();
}

function appendCodeBlock_(body, rawMarkdown) {
  const cleaned = stripCodeFence_(rawMarkdown);
  if (!cleaned) return;
  const p = body.appendParagraph(cleaned);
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
  const resp = UrlFetchApp.fetch(fetchUrl, { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) {
    if (imgCache) imgCache[fetchUrl] = null;
    return null;
  }
  const blob = resp.getBlob();
  const entry = {
    blob: blob,
    contentType: String(blob.getContentType() || '').toLowerCase(),
  };
  if (imgCache) imgCache[fetchUrl] = entry;
  return entry;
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
  if (!/^https?:\/\/t\.co\/[A-Za-z0-9]+/i.test(url)) {
    return url;
  }
  try {
    const resp = UrlFetchApp.fetch(url, {
      method: 'get',
      followRedirects: false,
      muteHttpExceptions: true,
    });
    const headers = resp.getHeaders() || {};
    const loc = headers.Location || headers.location;
    if (loc && /^https?:\/\//i.test(loc)) {
      return String(loc).trim();
    }
  } catch (_) {}
  return url;
}

function assertPublicSafeUrl_(url) {
  const m = String(url).match(/^https?:\/\/([^\/?#]+)/i);
  if (!m) {
    throw new Error('仅支持 http/https 公开链接');
  }
  if (m[1].indexOf('@') >= 0) {
    throw new Error('出于隐私与安全保护，拒绝包含认证信息（@）的链接');
  }
  const host = m[1].replace(/:\d+$/, '').toLowerCase();

  const blockedHostPatterns = [
    /^localhost$/,
    /^0\.0\.0\.0$/,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^169\.254\./,
    /^172\.(1[6-9]|2\d|3[0-1])\./,
    /^\[?::1\]?$/,
    /\.(local|internal|lan|corp|intranet)$/,
    /^(docs|drive|mail|calendar)\.google\.com$/,
  ];
  for (let i = 0; i < blockedHostPatterns.length; i++) {
    if (blockedHostPatterns[i].test(host)) {
      throw new Error('出于隐私与安全保护，禁止剪藏内网或私有账号域链接：' + host);
    }
  }

  const queryIdx = url.indexOf('?');
  if (queryIdx >= 0) {
    const query = url.slice(queryIdx + 1);
    if (/(?:^|&)(?:token|access_token|auth|sig|signature|secret|password|api_key)=/i.test(query)) {
      throw new Error('链接包含疑似敏感鉴权参数（token/sig/auth），已拒绝发送给第三方解析服务');
    }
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
  if (CONFIG.SECRET_TOKEN && CONFIG.SECRET_TOKEN !== 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN') {
    return String(CONFIG.SECRET_TOKEN).trim();
  }
  const saved = PropertiesService.getScriptProperties().getProperty(TOKEN_PROP_KEY_);
  return saved ? String(saved).trim() : '';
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
  return m[0].replace(/[.,!?;:)\]}'"，。！？；：）】》]+$/, '');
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

function slugifyAssetDir_(s) {
  const cleaned = String(s || 'clip')
    .replace(/[\\/:*?"<>|#\[\]\s()]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned || 'clip';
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
