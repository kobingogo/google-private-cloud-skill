import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_GS_PATH = path.resolve(__dirname, '../extras/ios-clipper/Code.gs');
const CODE_GS_SRC = fs.readFileSync(CODE_GS_PATH, 'utf8');

function createMockGasEnv(options = {}) {
  const props = { ...(options.initialProps || {}) };
  const logs = [];
  const fetchCalls = [];
  const fetchAllCalls = [];
  let lockReleased = 0;
  let uuidCounter = 0;
  let fileIdCounter = 0;
  const filesById = new Map();

  function makeIter(arr) {
    let i = 0;
    return {
      hasNext: () => i < arr.length,
      next: () => arr[i++],
    };
  }

  function makeFile(name, content = '', mime = 'text/plain', parent = null) {
    const id = 'file_' + ++fileIdCounter;
    const file = {
      id,
      name,
      content,
      mime,
      parent,
      trashed: false,
      getId: () => id,
      getName: () => file.name,
      getUrl: () => `https://drive.google.com/file/d/${id}/view`,
      getBlob: () => ({
        getDataAsString: () => String(file.content || ''),
      }),
      setContent: (newContent) => {
        file.content = String(newContent || '');
        return file;
      },
      isTrashed: () => file.trashed,
      setTrashed: (v) => {
        file.trashed = Boolean(v);
      },
      moveTo: (folder) => {
        if (file.parent) {
          file.parent.files = file.parent.files.filter((f) => f !== file);
        }
        file.parent = folder;
        folder.files.push(file);
      },
    };
    filesById.set(id, file);
    return file;
  }

  function makeFolder(name) {
    const folder = {
      name,
      files: [],
      folders: [],
      trashed: false,
      getName: () => folder.name,
      isTrashed: () => folder.trashed,
      setTrashed: (v) => {
        folder.trashed = Boolean(v);
      },
      getFoldersByName: (n) => makeIter(folder.folders.filter((f) => !f.trashed && f.name === n)),
      getFilesByName: (n) => makeIter(folder.files.filter((f) => !f.trashed && f.name === n)),
      createFolder: (n) => {
        const sub = makeFolder(n);
        folder.folders.push(sub);
        return sub;
      },
      createFile: (nameOrBlob, content, mime) => {
        if (options.failOnMdCreate && typeof nameOrBlob === 'string' && nameOrBlob.endsWith('.md')) {
          throw new Error('Simulated Drive createFile error');
        }
        if (typeof nameOrBlob === 'string') {
          const f = makeFile(nameOrBlob, content, mime, folder);
          folder.files.push(f);
          return f;
        }
        const f = makeFile(nameOrBlob.name || 'asset.jpg', nameOrBlob.bytes || '', nameOrBlob.contentType || 'image/jpeg', folder);
        folder.files.push(f);
        return f;
      },
    };
    return folder;
  }

  const rootFolder = makeFolder('My Drive');

  function makeBlob(bytesLen, contentType = 'image/jpeg', name = 'img.jpg') {
    const bytes = new Uint8Array(bytesLen);
    const blob = {
      name,
      bytes,
      contentType,
      getContentType: () => blob.contentType,
      getBytes: () => blob.bytes,
      setName: (n) => {
        blob.name = n;
        return blob;
      },
      copyBlob: () => makeBlob(bytesLen, contentType, blob.name),
    };
    return blob;
  }

  function makeResponse(code, body = '', headers = {}, blob = null) {
    return {
      getResponseCode: () => code,
      getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)),
      getHeaders: () => headers,
      getBlob: () => blob || makeBlob(1024, 'image/jpeg'),
    };
  }

  const defaultFetchHandler = options.fetchHandler || ((url) => makeResponse(404, 'Not mocked: ' + url));

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
    Logger: {
      log: (msg) => logs.push(String(msg)),
    },
    MimeType: {
      PLAIN_TEXT: 'text/plain',
    },
    Session: {
      getScriptTimeZone: () => 'Asia/Shanghai',
    },
    Utilities: {
      getUuid: () => {
        uuidCounter++;
        const hex = String(uuidCounter).padStart(12, '0');
        return `11111111-2222-3333-4444-${hex}`;
      },
      formatDate: (date, _tz, fmt) => {
        const d = options.fixedDate ? new Date(options.fixedDate) : date;
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        return fmt === 'yyyy-MM' ? `${y}-${m}` : `${y}-${m}-${day}`;
      },
      sleep: () => {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null),
        setProperty: (k, v) => {
          const strVal = String(v);
          // Enforce real Google Apps Script 9KB per-property hard ceiling!
          if (Buffer.byteLength(strVal, 'utf8') > 9216) {
            throw new Error('Property value exceeds GAS 9KB limit: ' + Buffer.byteLength(strVal, 'utf8'));
          }
          props[k] = strVal;
        },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => (options.lockBusy ? false : true),
        waitLock: () => {
          if (options.lockBusy) throw new Error('Lock timeout');
        },
        releaseLock: () => {
          lockReleased++;
        },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt) => ({
        text: txt,
        setMimeType: () => ({
          getContent: () => txt,
          json: () => JSON.parse(txt),
        }),
      }),
    },
    DriveApp: {
      getRootFolder: () => rootFolder,
      getFolderById: () => rootFolder,
      getFileById: (id) => {
        const f = filesById.get(id);
        if (!f) throw new Error('File not found: ' + id);
        return f;
      },
    },
    DocumentApp: {
      ParagraphHeading: {
        HEADING1: 'H1',
        HEADING2: 'H2',
        HEADING3: 'H3',
        HEADING4: 'H4',
      },
      GlyphType: { BULLET: 'BULLET', NUMBER: 'NUMBER' },
      create: (docName) => {
        const file = makeFile(docName, '', 'application/vnd.google-apps.document', null);
        const bodyItems = [];
        const makeTextApi = () => ({
          setFontSize: () => makeTextApi(),
          setForegroundColor: () => makeTextApi(),
          setItalic: () => makeTextApi(),
          setFontFamily: () => makeTextApi(),
          setBackgroundColor: () => makeTextApi(),
        });
        const body = {
          appendParagraph: (t) => {
            bodyItems.push({ kind: 'p', text: t });
            return {
              setHeading: () => {},
              setIndentStart: () => {},
              editAsText: () => makeTextApi(),
            };
          },
          appendListItem: (t) => {
            bodyItems.push({ kind: 'li', text: t });
            return { setGlyphType: () => {} };
          },
          appendHorizontalRule: () => bodyItems.push({ kind: 'hr' }),
          appendImage: (blob) => {
            bodyItems.push({ kind: 'img', bytes: blob.getBytes().length });
            return { getWidth: () => 800, getHeight: () => 400, setWidth: () => {}, setHeight: () => {} };
          },
        };
        file.bodyItems = bodyItems;
        return {
          getId: () => file.id,
          getUrl: () => `https://docs.google.com/document/d/${file.id}/edit`,
          getBody: () => body,
          saveAndClose: () => {},
        };
      },
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        fetchCalls.push({ url, opts });
        return defaultFetchHandler(url, opts, { makeResponse, makeBlob });
      },
      fetchAll: (reqs) => {
        fetchAllCalls.push(reqs.map((r) => r.url));
        return reqs.map((r) => defaultFetchHandler(r.url, r, { makeResponse, makeBlob }));
      },
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(CODE_GS_SRC, sandbox, { filename: 'Code.gs' });

  return {
    sandbox,
    props,
    logs,
    rootFolder,
    filesById,
    fetchCalls,
    fetchAllCalls,
    getLockReleased: () => lockReleased,
    makeResponse,
    makeBlob,
  };
}

function sampleXArticlePayload(title = '测试长文标题', statusId = '2130100156163113416') {
  return {
    tweet: {
      id: statusId,
      author: { name: 'Kobin', screen_name: 'KobinFlow' },
      article: {
        title,
        cover_media: {
          media_info: { original_img_url: 'https://pbs.twimg.com/media/cover123.jpg' },
        },
        media_entities: [
          { media_id: 'm1', media_info: { original_img_url: 'https://pbs.twimg.com/media/inline1.png' } },
          { media_id: 'm2', media_info: { original_img_url: 'http://100.64.0.5/internal.png' } },
          { media_id: 'm3', media_info: { original_img_url: 'https://pbs.twimg.com/media/huge.png' } },
        ],
        content: {
          entityMap: [
            { key: '0', value: { type: 'MEDIA', data: { mediaItems: [{ mediaId: 'm1' }] } } },
            { key: '1', value: { type: 'MARKDOWN', data: { markdown: '```python\nprint("hi")\n```' } } },
            { key: '2', value: { type: 'MEDIA', data: { mediaItems: [{ mediaId: 'm2' }] } } },
            { key: '3', value: { type: 'MEDIA', data: { mediaItems: [{ mediaId: 'm3' }] } } },
          ],
          blocks: [
            { type: 'header-two', text: '第一章' },
            { type: 'unstyled', text: '正文段落内容。' },
            { type: 'atomic', text: ' ', entityRanges: [{ key: 0, offset: 0, length: 1 }] },
            { type: 'atomic', text: ' ', entityRanges: [{ key: 1, offset: 0, length: 1 }] },
            { type: 'atomic', text: ' ', entityRanges: [{ key: 2, offset: 0, length: 1 }] },
            { type: 'atomic', text: ' ', entityRanges: [{ key: 3, offset: 0, length: 1 }] },
          ],
        },
      },
    },
  };
}

test('1. initClipper prints token BEFORE smoke test even when network fails', () => {
  const env = createMockGasEnv({
    fetchHandler: () => {
      throw new Error('Network unreachable');
    },
  });
  const res = env.sandbox.initClipper();
  assert.match(res.token, /^[0-9a-f]{32}$/);
  assert.ok(env.logs.some((l) => l.includes(res.token)), 'Token must appear in Logger output');
  assert.match(res.warning, /远端冒烟测试跳过/);
});

test('2. ScriptProperties token takes precedence over hardcoded CONFIG.SECRET_TOKEN on resetSecretToken', () => {
  const env = createMockGasEnv();
  vm.runInContext('CONFIG.SECRET_TOKEN = "HARDCODED_OLD_SECRET_1234567890";', env.sandbox);
  const rotated = env.sandbox.resetSecretToken();
  assert.equal(env.sandbox.getEffectiveSecretToken_(), rotated);
  assert.notEqual(rotated, 'HARDCODED_OLD_SECRET_1234567890');
});

test('3. doPost enforces LockService busy check and releases lock on completion', () => {
  const busyEnv = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    lockBusy: true,
  });
  const busyOut = busyEnv.sandbox
    .doPost({ postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://example.com/a' }) } })
    .json();
  assert.equal(busyOut.ok, false);
  assert.match(busyOut.error, /正忙/);

  const okEnv = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url.startsWith('https://r.jina.ai/')) {
        return makeResponse(200, 'Title: Demo\nMarkdown Content:\nHello world');
      }
      return makeResponse(404);
    },
  });
  const okOut = okEnv.sandbox
    .doPost({ postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://example.com/a' }) } })
    .json();
  assert.equal(okOut.ok, true);
  assert.equal(okEnv.getLockReleased(), 1);
});

test('4. Primary-key dedupe skips re-clip across months & title changes, and re-clips if trashed', () => {
  let currentMonth = '2026-12-11T00:00:00Z';
  let currentTitle = '原标题';
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse, makeBlob }) => {
      if (url.includes('api.fxtwitter.com')) {
        return makeResponse(200, sampleXArticlePayload(currentTitle, '999888777'));
      }
      if (url.includes('huge.png')) return makeResponse(200, '', {}, makeBlob(6 * 1024 * 1024, 'image/png'));
      return makeResponse(200, '', {}, makeBlob(2048, 'image/jpeg'));
    },
  });
  env.sandbox.Utilities.formatDate = (_d, _tz, fmt) =>
    fmt === 'yyyy-MM' ? currentMonth.slice(0, 7) : currentMonth.slice(0, 10);

  const post = () =>
    env.sandbox
      .doPost({
        postData: {
          contents: JSON.stringify({ token: 'tok123', url: 'https://x.com/KobinFlow/status/999888777' }),
        },
      })
      .json();

  const r1 = post();
  assert.equal(r1.ok, true);
  assert.equal(r1.mode, 'x_article');

  // Next month + edited title -> still deduped via x:999888777!
  currentMonth = '2027-01-05T00:00:00Z';
  currentTitle = '改过后的新标题';
  const r2 = post();
  assert.equal(r2.ok, true);
  assert.equal(r2.mode, 'duplicate_skipped');

  // Trash the saved file -> allows re-clipping cleanly!
  for (const f of env.filesById.values()) f.setTrashed(true);
  const r3 = post();
  assert.equal(r3.ok, true);
  assert.equal(r3.mode, 'x_article');
});

test('5. Supports x.com/i/article/<id> and preserves code fence language', () => {
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url.includes('api.fxtwitter.com/i/status/555666777')) {
        return makeResponse(200, sampleXArticlePayload('Article直链测试', '555666777'));
      }
      return makeResponse(404);
    },
  });
  const res = env.sandbox
    .doPost({
      postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://x.com/i/article/555666777' }) },
    })
    .json();
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'x_article');
  const mdFile = [...env.filesById.values()].find((f) => f.name.endsWith('.md'));
  assert.ok(mdFile.content.includes('```python\nprint("hi")\n```'), 'Should preserve python fence language');
});

test('6. Same-author tweets with identical opening 28 chars do NOT collide', () => {
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      const id = url.split('/').pop();
      return makeResponse(200, {
        tweet: {
          id,
          author: { name: 'Kobin', screen_name: 'KobinFlow' },
          text: '今天分享一个关于 Antigravity 私有云的实战技巧：第 ' + id + ' 条',
        },
      });
    },
  });

  const r1 = env.sandbox
    .doPost({ postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://x.com/KobinFlow/status/100000111' }) } })
    .json();
  const r2 = env.sandbox
    .doPost({ postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://x.com/KobinFlow/status/100000222' }) } })
    .json();

  assert.equal(r1.mode, 'x_tweet');
  assert.equal(r2.mode, 'x_tweet');
  assert.notEqual(r1.title, r2.title);
});

test('7. Concurrent fetchAll prefetch + SSRF/size image guard + unique ASCII asset slug', () => {
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse, makeBlob }) => {
      if (url.includes('api.fxtwitter.com')) {
        return makeResponse(200, sampleXArticlePayload('超长中文标题前缀测试'.repeat(6), '777111222'));
      }
      if (url.includes('huge.png')) {
        return makeResponse(200, '', {}, makeBlob(6 * 1024 * 1024, 'image/png'));
      }
      return makeResponse(200, '', {}, makeBlob(4096, 'image/png'));
    },
  });

  const res = env.sandbox
    .doPost({
      postData: {
        contents: JSON.stringify({
          token: 'tok123',
          url: 'https://x.com/KobinFlow/status/777111222',
          mode: 'both',
          imageMode: 'drive_assets',
        }),
      },
    })
    .json();

  assert.equal(res.ok, true);
  assert.equal(env.fetchAllCalls.length, 1, 'Should batch-fetch safe images via fetchAll once');
  assert.ok(!env.fetchAllCalls[0].some((u) => u.includes('100.64.0.5')), 'Private Tailscale image URL must never be fetched');
  // cover + inline1 succeed (2); internal blocked; huge (>5MB) rejected
  assert.equal(res.assetsSaved, 2);
  assert.equal(res.imagesInserted, 2);

  const mdFile = [...env.filesById.values()].find((f) => f.name.endsWith('.md'));
  assert.match(mdFile.content, /\.\/assets\/[a-z0-9_-]+-[0-9a-f]{6}\/cover\.png/);
});

test('8. SSRF blocks Tailscale, IPv6 ULA/link-local, script.google.com, @, #fragment and x-amz-signature', () => {
  const env = createMockGasEnv();
  const badUrls = [
    'http://127.0.0.1/admin',
    'http://100.64.12.34/tailscale',
    'http://[fc00::1]/secret',
    'http://[fe80::1]/linklocal',
    'http://[::ffff:127.0.0.1]/mapped',
    'https://script.google.com/macros/s/abc/exec',
    'https://user:pass@example.com/a',
    'https://example.com/file?X-Amz-Signature=deadbeef',
    'https://example.com/api?apikey=secret123',
    'https://example.com/cb#access_token=xyz',
  ];
  for (const u of badUrls) {
    assert.throws(() => env.sandbox.assertPublicSafeUrl_(u), `Expected SSRF rejection for: ${u}`);
  }
  assert.doesNotThrow(() => env.sandbox.assertPublicSafeUrl_('https://x.com/KobinFlow/status/2130100156163113416'));
});

test('9. Multi-hop shortener expands safely and extractFirstUrl preserves balanced Wikipedia parentheses', () => {
  const env = createMockGasEnv({
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url === 'https://t.co/abc') return makeResponse(302, '', { Location: 'https://bit.ly/xyz' });
      if (url === 'https://bit.ly/xyz') return makeResponse(302, '', { Location: 'https://example.com/final' });
      return makeResponse(200);
    },
  });
  assert.equal(env.sandbox.expandShortUrlIfNeeded_('https://t.co/abc'), 'https://example.com/final');
  assert.equal(
    env.sandbox.extractFirstUrl_('看这篇 https://en.wikipedia.org/wiki/AI_(disambiguation))！'),
    'https://en.wikipedia.org/wiki/AI_(disambiguation)'
  );
});

test('10. Markdown parser handles single-line code fence, language tags, and linked images without swallowing text', () => {
  const env = createMockGasEnv();
  const md = [
    '```inline code```',
    'Normal paragraph after single-line fence.',
    '```bash',
    'echo "hello"',
    '```',
    '[![My [Alt]](https://cdn.example.com/pic.png "Title")](https://example.com)',
  ].join('\n');

  const blocks = env.sandbox.parseSimpleMarkdownToBlocks_(md);
  assert.equal(blocks[0].type, 'code');
  assert.equal(blocks[0].text, 'inline code');
  assert.equal(blocks[1].type, 'p');
  assert.equal(blocks[1].text, 'Normal paragraph after single-line fence.');
  assert.equal(blocks[2].type, 'code');
  assert.equal(blocks[2].lang, 'bash');
  assert.equal(blocks[3].type, 'img');
  assert.equal(blocks[3].url, 'https://cdn.example.com/pic.png');
  assert.equal(env.sandbox.escapeMdAlt_(blocks[3].alt), 'My \\[Alt\\]');
});

test('11. Orphan assets subfolder is trashed on .md createFile failure and fetchWithRetry recovers on 503', () => {
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    failOnMdCreate: true,
    fetchHandler: (url, _o, { makeResponse, makeBlob }) => {
      if (url.includes('api.fxtwitter.com')) {
        return makeResponse(200, sampleXArticlePayload('回滚测试', '444333222'));
      }
      return makeResponse(200, '', {}, makeBlob(2048, 'image/jpeg'));
    },
  });

  const out = env.sandbox
    .doPost({
      postData: {
        contents: JSON.stringify({
          token: 'tok123',
          url: 'https://x.com/KobinFlow/status/444333222',
          mode: 'markdown',
          imageMode: 'drive_assets',
        }),
      },
    })
    .json();
  assert.equal(out.ok, false);
  const workbench = env.rootFolder.folders.find((f) => f.name === '00_AI_工作台');
  const pool = workbench.folders.find((f) => f.name === '02_个人知识池');
  const assetsRoot = pool.folders.find((f) => f.name === 'assets');
  assert.ok(assetsRoot.folders.every((sub) => sub.trashed), 'Failed write must trash orphan assets subfolder');

  // Retry test
  let attempts = 0;
  const retryEnv = createMockGasEnv({
    fetchHandler: (_url, _o, { makeResponse }) => {
      attempts++;
      return attempts === 1 ? makeResponse(503, 'temp') : makeResponse(200, 'ok');
    },
  });
  const resp = retryEnv.sandbox.fetchWithRetry_('https://example.com/retry', { muteHttpExceptions: true });
  assert.equal(resp.getResponseCode(), 200);
  assert.equal(attempts, 2);
});

test('12. YouTube defaults to fast oEmbed inbox queue; opt-in YOUTUBE_INLINE_CAPTIONS extracts json3 + yt:<id> dedupe + optional _INDEX.md', () => {
  // 1) Default YOUTUBE_INLINE_CAPTIONS=false -> 1s oEmbed into _inbox_urls.md (never touches watch?v=)
  const fastEnv = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url.includes('watch?v=')) throw new Error('Default mode must not crawl watch?v=');
      if (url.includes('youtube.com/oembed')) {
        return makeResponse(200, { title: 'Fast Queued YouTube Talk', author_name: 'Host' });
      }
      return makeResponse(404);
    },
  });
  const fastRes = fastEnv.sandbox
    .doPost({ postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://youtu.be/FastVid1234' }) } })
    .json();
  assert.equal(fastRes.ok, true);
  assert.equal(fastRes.mode, 'inbox_queued');

  // 2) Opt-in YOUTUBE_INLINE_CAPTIONS=true + UPDATE_INDEX=true -> extracts json3 & updates _INDEX.md
  const playerResp = {
    videoDetails: {
      title: 'How to Build a Personal AI Engine',
      author: 'TechChannel',
      shortDescription: 'Deep dive into open file streams.',
    },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { languageCode: 'en', kind: 'asr', baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&signature=abc' },
          { languageCode: 'zh-Hans', baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=zh-Hans&signature=xyz' },
        ],
      },
    },
  };
  const ytHtml = '<html><script>var ytInitialPlayerResponse = ' + JSON.stringify(playerResp) + ';</script></html>';
  const json3Body = JSON.stringify({
    events: [
      { tStartMs: 0, segs: [{ utf8: '大家好，今天聊聊开放文件流。' }] },
      { tStartMs: 50000, segs: [{ utf8: '第二段核心原则是模型可替换。' }] },
    ],
  });

  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url.startsWith('https://www.youtube.com/watch?v=dQw4w9WgXcQ')) return makeResponse(200, ytHtml);
      if (url.startsWith('https://www.youtube.com/api/timedtext') && url.includes('lang=zh-Hans')) {
        return makeResponse(200, json3Body);
      }
      return makeResponse(404);
    },
  });
  vm.runInContext('CONFIG.YOUTUBE_INLINE_CAPTIONS = true; CONFIG.UPDATE_INDEX = true;', env.sandbox);

  const r1 = env.sandbox
    .doPost({
      postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://youtu.be/dQw4w9WgXcQ?t=12' }) },
    })
    .json();
  assert.equal(r1.ok, true);
  assert.equal(r1.mode, 'youtube_transcript');

  const mdFile = [...env.filesById.values()].find((f) => f.name.endsWith('.md') && !f.name.startsWith('_'));
  assert.ok(mdFile.content.includes('[00:00] 大家好，今天聊聊开放文件流。'));
  assert.ok(mdFile.content.includes('[00:50] 第二段核心原则是模型可替换。'));

  const idxFile = [...env.filesById.values()].find((f) => f.name === '_INDEX.md');
  assert.ok(idxFile && idxFile.content.includes(mdFile.name));

  // Re-clip via full watch URL -> deduped via yt:dQw4w9WgXcQ
  const r2 = env.sandbox
    .doPost({
      postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }) },
    })
    .json();
  assert.equal(r2.ok, true);
  assert.equal(r2.mode, 'duplicate_skipped');
});

test('13. Opt-in YouTube XML caption fallback decodes entities safely and blocks spoofed timedtext origin', () => {
  const xmlTracks = {
    videoDetails: { title: 'XML Subtitle Test', author: 'Creator' },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { languageCode: 'en', baseUrl: 'https://www.youtube.com/api/timedtext?v=AbCdEfGhIjK&lang=en&fmt=srv1' },
        ],
      },
    },
  };
  const xmlBody = '<transcript><text start="2.5">Hello &amp;amp; &lt;tag&gt;</text><text start="60.0">Second minute</text></transcript>';
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url.includes('watch?v=AbCdEfGhIjK')) {
        return makeResponse(200, 'var ytInitialPlayerResponse = ' + JSON.stringify(xmlTracks) + ';');
      }
      if (url.includes('timedtext')) return makeResponse(200, xmlBody);
      return makeResponse(404);
    },
  });
  vm.runInContext('CONFIG.YOUTUBE_INLINE_CAPTIONS = true;', env.sandbox);
  const res = env.sandbox
    .doPost({
      postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://www.youtube.com/shorts/AbCdEfGhIjK' }) },
    })
    .json();
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'youtube_transcript');
  const mdFile = [...env.filesById.values()].find((f) => f.name.endsWith('.md') && !f.name.startsWith('_'));
  // &amp; decoded LAST -> "&amp;amp;" becomes "&amp;" (no double-unescape)
  assert.ok(mdFile.content.includes('[00:02] Hello &amp; <tag>'));

  // Spoofed non-youtube timedtext host -> must NOT fetch evil host, falls back to inbox
  const evilFetched = [];
  const spoofEnv = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url.includes('evil.example')) evilFetched.push(url);
      if (url.includes('watch?v=ZzYyXxWwVvU')) {
        return makeResponse(
          200,
          'var ytInitialPlayerResponse = ' +
            JSON.stringify({
              videoDetails: { title: 'Spoofed Video' },
              captions: {
                playerCaptionsTracklistRenderer: {
                  captionTracks: [{ languageCode: 'en', baseUrl: 'https://evil.example/api/timedtext?v=1' }],
                },
              },
            }) +
            ';'
        );
      }
      return makeResponse(404);
    },
  });
  vm.runInContext('CONFIG.YOUTUBE_INLINE_CAPTIONS = true;', spoofEnv.sandbox);
  const spoofRes = spoofEnv.sandbox
    .doPost({
      postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://youtu.be/ZzYyXxWwVvU' }) },
    })
    .json();
  assert.equal(evilFetched.length, 0, 'Must never fetch non-YouTube timedtext host');
  assert.equal(spoofRes.ok, true);
  assert.equal(spoofRes.mode, 'inbox_queued');
});

test('14. Glued Chinese Douyin/XHS share copy extracts clean ASCII URL + exact inbox dedupe (no prefix collision & re-queue after [x])', () => {
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url) => {
      throw new Error('Should NOT crawl walled-garden URL: ' + url);
    },
  });

  // Glued Chinese text with NO space after URL + query token (must NOT be rejected for local inbox)
  const r1 = env.sandbox
    .doPost({
      postData: {
        contents: JSON.stringify({
          token: 'tok123',
          url: '9.45 复制打开抖音 https://v.douyin.com/demo12345/复制此链接打开抖音',
        }),
      },
    })
    .json();
  assert.equal(r1.ok, true);
  assert.equal(r1.mode, 'inbox_queued');

  // Shorter prefix URL demo123 MUST NOT collide with demo12345!
  const r2 = env.sandbox
    .doPost({
      postData: {
        contents: JSON.stringify({
          token: 'tok123',
          url: 'https://v.douyin.com/demo123/?token=local_only_ok',
        }),
      },
    })
    .json();
  assert.equal(r2.ok, true);
  assert.equal(r2.mode, 'inbox_queued');

  const inbox = [...env.filesById.values()].find((f) => f.name === '_inbox_urls.md');
  assert.ok(inbox.content.includes('https://v.douyin.com/demo12345/'));
  assert.ok(!inbox.content.includes('复制此链接'));

  // Exact duplicate while unchecked [ ] -> skipped
  const rDup = env.sandbox
    .doPost({
      postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://v.douyin.com/demo12345/' }) },
    })
    .json();
  assert.equal(rDup.mode, 'inbox_duplicate_skipped');

  // Mark line [x] consumed -> re-queuing is now permitted!
  inbox.setContent(inbox.content.replace('- [ ] ', '- [x] '));
  const rRequeue = env.sandbox
    .doPost({
      postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://v.douyin.com/demo12345/' }) },
    })
    .json();
  assert.equal(rRequeue.mode, 'inbox_queued');
});

test('15. ScriptProperties stays strictly under 9KB across 90+ clips & single-image network exception degrades safely', () => {
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
  });
  for (let i = 0; i < 95; i++) {
    env.sandbox.recordSeenEntry_('x:' + (100000000 + i), {
      title: '超长测试标题用于检验九千字节硬上限淘汰机制-' + i,
      docId: 'doc_' + i,
      mdId: 'md_' + i,
    });
  }
  const stored = env.props.CLIPPER_SEEN_INDEX_V1;
  assert.ok(stored, 'Seen index must be persisted without exceeding 9KB');
  assert.ok(Buffer.byteLength(stored, 'utf8') <= 7800, 'Serialized index must stay under 7800 bytes');

  // Single-image fetch exception must NOT crash entire clip
  const errImgEnv = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url.includes('api.fxtwitter.com')) return makeResponse(200, sampleXArticlePayload('图片超时容错测试', '888777666'));
      throw new Error('Simulated DNS/TLS timeout');
    },
  });
  const res = errImgEnv.sandbox
    .doPost({
      postData: {
        contents: JSON.stringify({
          token: 'tok123',
          url: 'https://x.com/KobinFlow/status/888777666',
          mode: 'markdown',
          imageMode: 'drive_assets',
        }),
      },
    })
    .json();
  assert.equal(res.ok, true);
  assert.equal(res.assetsSaved, 0);
});

test('16. Hardened SSRF (trailing dot, decimal/short IP, expanded IPv6) + t.co HTML meta-refresh + Zhihu/Weibo inbox', () => {
  const env = createMockGasEnv({
    initialProps: { CLIPPER_SECRET_TOKEN: 'tok123' },
    fetchHandler: (url, _o, { makeResponse }) => {
      if (url === 'https://t.co/meta123') {
        return makeResponse(200, '<html><meta http-equiv="refresh" content="0;URL=https://zhuanlan.zhihu.com/p/12345"></html>');
      }
      return makeResponse(404);
    },
  });

  for (const bad of [
    'http://localhost./secret',
    'https://docs.google.com./document/d/1',
    'http://2130706433/admin',
    'http://127.1/admin',
    'http://[0:0:0:0:0:0:0:1]/admin',
  ]) {
    assert.throws(() => env.sandbox.assertPublicSafeUrl_(bad), `Expected SSRF block for ${bad}`);
  }

  // t.co 200 meta-refresh expands to Zhihu -> routed directly into _inbox_urls.md!
  const r = env.sandbox
    .doPost({ postData: { contents: JSON.stringify({ token: 'tok123', url: 'https://t.co/meta123' }) } })
    .json();
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'inbox_queued');
  const inbox = [...env.filesById.values()].find((f) => f.name === '_inbox_urls.md');
  assert.ok(inbox.content.includes('[知乎]'));
});
