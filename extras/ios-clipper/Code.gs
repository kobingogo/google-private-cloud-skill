/**
 * Google AI Pro 私有云 · iOS 快捷指令一键剪藏到 Google Docs（原生文档）
 * 支持：
 *   1. X 长文（X Articles）与普通推文：通过免登录 api.fxtwitter.com 提取完整标题、段落、列表、代码块、引用推文，并自动插入封面与正文配图
 *   2. 普通公开博客 / 资讯网页：通过 r.jina.ai 提取去边栏纯净正文，生成原生 Google 文档
 *
 * 安全说明：
 *   - 脚本执行与文档落盘均在你的 Google 账号内完成，但公开内容解析会经由第三方 api.fxtwitter.com / r.jina.ai 抓取。
 *   - 严禁剪藏企业内网链接、私有文档链接或带鉴权参数（?token= / ?sig=）的链接（代码内置私网与敏感参数拦截）。
 *
 * 部署路径：https://script.google.com → 新建项目 → 粘贴本文件 → 修改下方 SECRET_TOKEN → 部署为「Web 应用」
 *   - 执行身份：我（Me）
 *   - 谁可以访问：所有人（Anyone，doPost 入口已强校验 SECRET_TOKEN）
 */

const CONFIG = {
  // 【必填】改成你自己生成的 32 位随机口令（例如终端运行 openssl rand -hex 16），iOS 快捷指令里填同一串
  SECRET_TOKEN: 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN',

  // 【可选】如果你知道 02_个人知识池 的文件夹 ID，可直接填在下面；
  // 留空时会自动在「我的云端硬盘」里查找 00_AI_工作台 / 02_个人知识池
  TARGET_FOLDER_ID: '',
  PARENT_FOLDER_NAME: '00_AI_工作台',
  TARGET_FOLDER_NAME: '02_个人知识池',

  // 命名日期时区（默认北京时间，避免新脚本默认 UTC/美区时区导致月初日期偏移）
  TIMEZONE: 'Asia/Shanghai',

  // 同名文档去重：true = 遇到同名已存在文档直接跳过并返回已有链接；false = 自动追加 _v2 / _v3
  DEDUPE_BY_NAME: true,

  // 【可选】若频繁剪藏普通网页遇 r.jina.ai 匿名 429 限流，可填入免费申请的 Jina API Key
  JINA_API_KEY: '',

  // 是否自动拉取并插入封面与正文配图（单图失败或为不支持的格式时自动降级为链接，绝不导致保存失败）
  INSERT_IMAGES: true,
  // 450px 适配 Google Docs 默认 A4 / Letter 页边距内容区宽度，避免裁切溢出
  MAX_IMAGE_WIDTH_PX: 450,
  MAX_IMAGES_PER_DOC: 20,

  // 单篇网页正文字符上限（防止超长页面触发 Apps Script 6 分钟超时）
  MAX_TEXT_CHARS: 80000,
};

/**
 * 浏览器直接打开 Web App 链接时用于探活（仅返回最小状态，不暴露额外指纹）
 */
function doGet() {
  return jsonResponse({ ok: true, status: 'ready' });
}

/**
 * iOS 快捷指令 POST 入口
 * 请求体 JSON 示例：{ "token": "你的口令", "url": "https://x.com/...", "note": "可选一句备注" }
 */
function doPost(e) {
  try {
    if (!CONFIG.SECRET_TOKEN || CONFIG.SECRET_TOKEN === 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN') {
      return jsonResponse({
        ok: false,
        error: '请先在 Code.gs 顶部修改默认 SECRET_TOKEN，并发布为「新版本」',
      });
    }

    const payload = parseRequestPayload_(e);
    if (!payload.token || payload.token !== CONFIG.SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: '口令校验失败（token mismatch）' });
    }

    const rawUrl = extractFirstUrl_(payload.url);
    if (!rawUrl) {
      return jsonResponse({ ok: false, error: '未识别到有效链接（url 为空）' });
    }

    const resolvedUrl = expandShortUrlIfNeeded_(rawUrl);
    assertPublicSafeUrl_(resolvedUrl);

    const result = clipUrlToGoogleDoc_(resolvedUrl, payload.note || '');
    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * 桌面端一键冒烟测试（在 Apps Script 编辑器顶部选中此函数点「运行」即可先验通，无需先配手机）
 */
function testWithSampleXArticle() {
  const sampleUrl = 'https://x.com/KobinFlow/status/2130100156163113416';
  const res = clipUrlToGoogleDoc_(sampleUrl, '来自 Apps Script 桌面冒烟测试');
  Logger.log(JSON.stringify(res, null, 2));
}

/* ==================== 核心剪藏路由 ==================== */

function clipUrlToGoogleDoc_(url, userNote) {
  const targetFolder = resolveTargetFolder_();
  const xMatch = url.match(
    /^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i\/web|([^\/?#]+))\/status\/(\d+)/i
  );

  if (xMatch) {
    const user = xMatch[1] || 'i';
    const statusId = xMatch[2];
    return clipXStatus_(user, statusId, url, userNote, targetFolder);
  }

  if (/^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\//i.test(url)) {
    throw new Error('暂仅支持包含 /status/数字ID 的公开推文或 X 长文链接，请点帖子「分享链接」后再试');
  }

  return clipGeneralWebpage_(url, userNote, targetFolder);
}

/* ==================== 路线 A：X 长文 / 推文 ==================== */

function clipXStatus_(user, statusId, originalUrl, userNote, targetFolder) {
  const apiUrl = 'https://api.fxtwitter.com/' + encodeURIComponent(user) + '/status/' + statusId;
  const resp = UrlFetchApp.fetch(apiUrl, {
    method: 'get',
    muteHttpExceptions: true,
    headers: { 'User-Agent': 'GoogleAppsScript-PrivateCloudClipper/1.1' },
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
    const cleanTitle = sanitizeTitle_(art.title || ('X长文-' + authorHandle));
    const baseName = ym + '-X长文-' + cleanTitle;

    const dedupe = resolveDocNameOrExisting_(targetFolder, baseName);
    if (dedupe.existing) {
      return {
        ok: true,
        mode: 'duplicate_skipped',
        title: dedupe.name + '（已存在，跳过重复创建）',
        folder: targetFolder.getName(),
        docUrl: dedupe.existing.getUrl(),
      };
    }

    let imgCount = 0;
    const saved = createDocWithCleanup_(dedupe.name, targetFolder, function (body) {
      body.appendParagraph(art.title || cleanTitle).setHeading(DocumentApp.ParagraphHeading.HEADING1);
      appendMetaBlock_(body, {
        author: authorName + ' (@' + authorHandle + ')',
        sourceUrl: originalUrl,
        savedDate: today,
        note: userNote,
      });

      // 封面图（失败降级为链接，不静默丢图）
      const coverUrl = art.cover_media && art.cover_media.media_info && art.cover_media.media_info.original_img_url;
      if (coverUrl) {
        if (CONFIG.INSERT_IMAGES && imgCount < CONFIG.MAX_IMAGES_PER_DOC && insertImageSafe_(body, coverUrl)) {
          imgCount++;
        } else {
          body.appendParagraph('[封面图链接] ' + coverUrl);
        }
      }

      // 建立 mediaId → URL 与 entityKey → entity 映射表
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

      // 逐块还原排版（标题 / 列表 / 引用 / 代码块 / 插图 / 嵌入推文 / 分割线 / 链接）
      art.content.blocks.forEach(function (block) {
        const type = block.type || 'unstyled';
        const text = (block.text || '').trim();

        if (type === 'atomic') {
          const ranges = block.entityRanges || [];
          ranges.forEach(function (r) {
            const ent = entityByKey[String(r.key)];
            if (!ent) return;
            const eType = ent.type;
            const eData = ent.data || {};

            if (eType === 'MEDIA') {
              (eData.mediaItems || []).forEach(function (mi) {
                const imgUrl = mediaUrlById[String(mi.mediaId)];
                if (!imgUrl) return;
                if (CONFIG.INSERT_IMAGES && imgCount < CONFIG.MAX_IMAGES_PER_DOC && insertImageSafe_(body, imgUrl)) {
                  imgCount++;
                } else {
                  body.appendParagraph('[配图链接] ' + imgUrl);
                }
              });
            } else if (eType === 'MARKDOWN' && eData.markdown) {
              appendCodeBlock_(body, eData.markdown);
            } else if (eType === 'TWEET' && eData.tweetId) {
              const p = body.appendParagraph('[引用推文] https://x.com/i/status/' + eData.tweetId);
              p.setIndentStart(18);
            } else if (eType === 'DIVIDER') {
              body.appendHorizontalRule();
            }
          });
          return;
        }

        if (!text) return;

        // 收集段内附带外链（若有），追加在段落末尾防信息丢失
        const inlineLinks = [];
        (block.entityRanges || []).forEach(function (r) {
          const ent = entityByKey[String(r.key)];
          if (ent && ent.type === 'LINK' && ent.data && ent.data.url) {
            inlineLinks.push(ent.data.url);
          }
        });
        const fullText = inlineLinks.length > 0 ? text + ' (' + inlineLinks.join(', ') + ')' : text;

        if (type === 'header-one') {
          body.appendParagraph(fullText).setHeading(DocumentApp.ParagraphHeading.HEADING1);
        } else if (type === 'header-two') {
          body.appendParagraph(fullText).setHeading(DocumentApp.ParagraphHeading.HEADING2);
        } else if (type === 'header-three') {
          body.appendParagraph(fullText).setHeading(DocumentApp.ParagraphHeading.HEADING3);
        } else if (type === 'unordered-list-item') {
          body.appendListItem(fullText).setGlyphType(DocumentApp.GlyphType.BULLET);
        } else if (type === 'ordered-list-item') {
          body.appendListItem(fullText).setGlyphType(DocumentApp.GlyphType.NUMBER);
        } else if (type === 'blockquote') {
          appendQuoteParagraph_(body, fullText);
        } else if (type === 'code-block') {
          appendCodeBlock_(body, text);
        } else {
          body.appendParagraph(fullText);
        }
      });
    });

    return {
      ok: true,
      mode: 'x_article',
      title: saved.name,
      imagesInserted: imgCount,
      folder: targetFolder.getName(),
      docUrl: saved.docUrl,
    };
  }

  // 情况 2：普通推文 / 长推文（Note Tweet）
  const rawText = (tweet.text || '').trim();
  const snippet = sanitizeTitle_(rawText.split('\n')[0].slice(0, 28) || ('推文-' + statusId));
  const baseName = ym + '-X推文-' + authorHandle + '-' + snippet;

  const dedupe = resolveDocNameOrExisting_(targetFolder, baseName);
  if (dedupe.existing) {
    return {
      ok: true,
      mode: 'duplicate_skipped',
      title: dedupe.name + '（已存在，跳过重复创建）',
      folder: targetFolder.getName(),
      docUrl: dedupe.existing.getUrl(),
    };
  }

  let imgCount = 0;
  const saved = createDocWithCleanup_(dedupe.name, targetFolder, function (body) {
    body.appendParagraph(authorName + ' (@' + authorHandle + ')').setHeading(DocumentApp.ParagraphHeading.HEADING2);
    appendMetaBlock_(body, {
      author: authorName + ' (@' + authorHandle + ')',
      sourceUrl: originalUrl,
      savedDate: today,
      note: userNote,
    });

    rawText.split(/\n{2,}/).forEach(function (para) {
      const clean = para.trim();
      if (clean) body.appendParagraph(clean);
    });

    const photos = (tweet.media && tweet.media.photos) || [];
    photos.forEach(function (ph) {
      if (!ph || !ph.url) return;
      if (CONFIG.INSERT_IMAGES && imgCount < CONFIG.MAX_IMAGES_PER_DOC && insertImageSafe_(body, ph.url)) {
        imgCount++;
      } else {
        body.appendParagraph('[配图链接] ' + ph.url);
      }
    });

    const videos = (tweet.media && tweet.media.videos) || [];
    videos.forEach(function (vd) {
      if (vd && vd.thumbnail_url && CONFIG.INSERT_IMAGES && imgCount < CONFIG.MAX_IMAGES_PER_DOC) {
        if (insertImageSafe_(body, vd.thumbnail_url)) imgCount++;
      }
      if (vd && vd.url) {
        body.appendParagraph('[附视频链接] ' + vd.url);
      }
    });

    if (tweet.quote && tweet.quote.text) {
      appendQuoteParagraph_(
        body,
        '引用 @' + ((tweet.quote.author && tweet.quote.author.screen_name) || 'unknown') + '：\n' + tweet.quote.text
      );
    }
  });

  return {
    ok: true,
    mode: 'x_tweet',
    title: saved.name,
    imagesInserted: imgCount,
    folder: targetFolder.getName(),
    docUrl: saved.docUrl,
  };
}

/* ==================== 路线 B：普通公开博客 / 网页 ==================== */

function clipGeneralWebpage_(url, userNote, targetFolder) {
  const jinaUrl = 'https://r.jina.ai/' + url;
  const headers = {
    'Accept': 'text/plain',
    'User-Agent': 'GoogleAppsScript-PrivateCloudClipper/1.1',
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

  const dedupe = resolveDocNameOrExisting_(targetFolder, baseName);
  if (dedupe.existing) {
    return {
      ok: true,
      mode: 'duplicate_skipped',
      title: dedupe.name + '（已存在，跳过重复创建）',
      folder: targetFolder.getName(),
      docUrl: dedupe.existing.getUrl(),
    };
  }

  // 去掉 Jina 头部元信息，只保留 Markdown 正文并施加长度上限保护
  const marker = 'Markdown Content:';
  const idx = md.indexOf(marker);
  let contentBody = idx >= 0 ? md.slice(idx + marker.length).trim() : md.trim();
  let truncated = false;
  if (contentBody.length > CONFIG.MAX_TEXT_CHARS) {
    contentBody = contentBody.slice(0, CONFIG.MAX_TEXT_CHARS);
    truncated = true;
  }

  let imgCount = 0;
  const saved = createDocWithCleanup_(dedupe.name, targetFolder, function (body) {
    body.appendParagraph(rawTitle).setHeading(DocumentApp.ParagraphHeading.HEADING1);
    appendMetaBlock_(body, {
      author: extractDomain_(url),
      sourceUrl: url,
      savedDate: today,
      note: userNote,
    });

    imgCount = renderSimpleMarkdown_(body, contentBody);
    if (truncated) {
      body.appendParagraph('[提示] 原网页超过 ' + CONFIG.MAX_TEXT_CHARS + ' 字符上限已截断，完整内容请查阅顶部原始链接。');
    }
  });

  return {
    ok: true,
    mode: 'webpage',
    title: saved.name,
    imagesInserted: imgCount,
    folder: targetFolder.getName(),
    docUrl: saved.docUrl,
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

function resolveDocNameOrExisting_(targetFolder, baseName) {
  const existingIter = targetFolder.getFilesByName(baseName);
  if (existingIter.hasNext()) {
    if (CONFIG.DEDUPE_BY_NAME) {
      return { name: baseName, existing: existingIter.next() };
    }
    let idx = 2;
    while (targetFolder.getFilesByName(baseName + '_v' + idx).hasNext()) {
      idx++;
    }
    return { name: baseName + '_v' + idx, existing: null };
  }
  return { name: baseName, existing: null };
}

function renderSimpleMarkdown_(body, md) {
  const lines = md.split('\n');
  let inCode = false;
  let codeBuf = [];
  let imgCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      if (inCode) {
        appendCodeBlock_(body, codeBuf.join('\n'));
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
      body.appendHorizontalRule();
      continue;
    }

    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/);
    if (imgMatch) {
      const alt = imgMatch[1];
      const imgUrl = imgMatch[2];
      if (CONFIG.INSERT_IMAGES && imgCount < CONFIG.MAX_IMAGES_PER_DOC && insertImageSafe_(body, imgUrl)) {
        imgCount++;
      } else {
        body.appendParagraph('[配图链接' + (alt ? '：' + alt : '') + '] ' + imgUrl);
      }
      continue;
    }

    if (trimmed.startsWith('#### ')) {
      body.appendParagraph(trimmed.slice(5)).setHeading(DocumentApp.ParagraphHeading.HEADING4);
    } else if (trimmed.startsWith('### ')) {
      body.appendParagraph(trimmed.slice(4)).setHeading(DocumentApp.ParagraphHeading.HEADING3);
    } else if (trimmed.startsWith('## ')) {
      body.appendParagraph(trimmed.slice(3)).setHeading(DocumentApp.ParagraphHeading.HEADING2);
    } else if (trimmed.startsWith('# ')) {
      body.appendParagraph(trimmed.slice(2)).setHeading(DocumentApp.ParagraphHeading.HEADING1);
    } else if (/^[-*+]\s+/.test(trimmed)) {
      body.appendListItem(trimmed.replace(/^[-*+]\s+/, '')).setGlyphType(DocumentApp.GlyphType.BULLET);
    } else if (/^\d+\.\s+/.test(trimmed)) {
      body.appendListItem(trimmed.replace(/^\d+\.\s+/, '')).setGlyphType(DocumentApp.GlyphType.NUMBER);
    } else if (trimmed.startsWith('> ')) {
      appendQuoteParagraph_(body, trimmed.slice(2));
    } else {
      body.appendParagraph(trimmed);
    }
  }

  if (codeBuf.length > 0) {
    appendCodeBlock_(body, codeBuf.join('\n'));
  }
  return imgCount;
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

function appendCodeBlock_(body, rawMarkdown) {
  const cleaned = String(rawMarkdown)
    .replace(/^```[^\n]*\n?/, '')
    .replace(/\n?```$/, '')
    .trim();
  if (!cleaned) return;
  const p = body.appendParagraph(cleaned);
  p.setIndentStart(16);
  p.editAsText().setFontFamily('Courier New').setFontSize(9).setBackgroundColor('#F1F3F4');
}

function normalizeImageUrlForDocs_(imgUrl) {
  let u = String(imgUrl || '').trim();
  // Google Docs appendImage 不支持 WebP：遇到 pbs.twimg.com 优先改为 jpg
  if (/pbs\.twimg\.com/i.test(u)) {
    if (/[?&]format=webp/i.test(u)) {
      u = u.replace(/([?&])format=webp/i, '$1format=jpg');
    } else if (/\.webp(\?|$)/i.test(u)) {
      u = u.replace(/\.webp(\?|$)/i, '.jpg$1');
    }
  }
  return u;
}

function insertImageSafe_(body, imgUrl) {
  try {
    const fetchUrl = normalizeImageUrlForDocs_(imgUrl);
    const resp = UrlFetchApp.fetch(fetchUrl, { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return false;
    const blob = resp.getBlob();
    const ct = String(blob.getContentType() || '').toLowerCase();
    // DocumentApp.appendImage 仅支持 PNG / JPEG / GIF
    if (ct && !/^image\/(png|jpeg|jpg|gif)\b/.test(ct)) {
      return false;
    }
    const img = body.appendImage(blob);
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

  // 拦截私网 / 本机 / 常见私有办公域，防敏感 URL 外泄第三方解析器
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

  // 拦截明显携带私密鉴权参数的链接（避免把 token/sig 发给第三方解析服务）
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
  const parents = DriveApp.getRootFolder().getFoldersByName(CONFIG.PARENT_FOLDER_NAME);
  if (!parents.hasNext()) {
    throw new Error(
      '云盘根目录找不到文件夹：' + CONFIG.PARENT_FOLDER_NAME + '，请先运行初始化或在 CONFIG.TARGET_FOLDER_ID 填入目标文件夹 ID'
    );
  }
  const workbench = parents.next();
  const targets = workbench.getFoldersByName(CONFIG.TARGET_FOLDER_NAME);
  if (!targets.hasNext()) {
    throw new Error('在 ' + CONFIG.PARENT_FOLDER_NAME + ' 下找不到子目录：' + CONFIG.TARGET_FOLDER_NAME);
  }
  return targets.next();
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

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
