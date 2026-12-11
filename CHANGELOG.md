# Changelog

All notable changes to `google-private-cloud-skill` are documented here.

## [1.3.3] - 2026-12-11

### iOS Clipper High-Availability Failover & Mobile Voice Memo (`extras/ios-clipper/Code.gs` + `README.md`)
- **Dual-source public webpage failover (`defuddle.md → r.jina.ai → _inbox_urls.md`)**: integrated MIT-licensed `https://defuddle.md/<URL>` (with YAML frontmatter parsing, `author` extraction, duplicate H1 stripping, and optional `DEFUDDLE_API_KEY`) as primary parser alongside `https://r.jina.ai/<URL>` (`WEBPAGE_PARSER_ORDER: ['defuddle', 'jina']`). Automatically switches engine on 429 (zero wasted sleep retries), 5xx, network errors, empty content, or HTML error pages, and gracefully degrades to `02_个人知识池/_inbox_urls.md` (`[公开网页·待补抓]`) when both fail so links are never dropped.
- **Dual-source X failover (`api.fxtwitter.com → api.vxtwitter.com → _inbox_urls.md`)**: keeps `fxtwitter` as primary for full X Articles structure/code fences/covers, seamlessly fails over to `vxtwitter` (text, `media_extended`/`mediaURLs`, quoted tweets `qrt`) on 429/5xx/errors/empty responses, and degrades to `_inbox_urls.md` (`[X·待补抓]`) when both fail—preserving all existing SSRF, 9KB UTF-8 dedupe, `LockService`, and `UrlFetchApp.fetchAll()` guardrails. `initClipper()` disables inbox fallback during smoke tests so offline setup never pollutes `_inbox_urls.md`.
- **New `mode: "memo"` voice/text thought capture (flomo replacement)**: when `"mode": "memo"` is explicitly set or plain text without a URL is sent (excluding explicit `mode: "inbox"`), performs **zero outbound HTTP requests**, acquires `LockService`, auto-creates/reuses `00_AI_工作台/03_思考与成品库/`, and appends timestamped (`### YYYY-MM-DD HH:mm`) entries with optional `tags`/`note`, truncation guard (`MAX_MEMO_CHARS`), and same-minute retry idempotency to `YYYY-MM-灵感速记.md`—feeding personal viewpoints directly into Workflow 2 (Delta extraction) and Workflow 5 (weekly distillation).
- **Documentation (`extras/ios-clipper/README.md`)**: documented dual-source failover, added a 2-step iPhone voice memo Shortcuts guide (`听写文本` + `获取 URL 内容`), and added the **"Mobile `ios-clipper` + Desktop `Obsidian Web Clipper`"** complementary setup guide.

### Tests
- Expanded `tests/ios_clipper.test.mjs` from 16 to **21 test suites**, adding full coverage for webpage dual-engine failover (429/502/empty/HTML/both-fail), X `fxtwitter → vxtwitter → _inbox_urls.md` failover with SSRF & `fetchAll` assertions, explicit/implicit `mode: "memo"` capture & same-minute dedupe, lock contention, truncation, and pre-parser SSRF blocking.

## [1.3.2] - 2026-12-11

### Retention Leap: Piggyback Heartbeat & 30-Second Rescue Mode (`SKILL.md` + `references/guardrails.md`)
- Added piggyback freshness heartbeat at the end of Workflow 2 (zero interruption to drafting) with cross-session snooze persistence (`00_AI_工作台/.gpc_state.json` via `doctor.py --snooze-days 7`): gently offers a 90s distillation prompt when `00_我的个人说明书` is 8–14 days stale, and auto-degrades to a **30-second 1-fix rescue mode** when >14 days stale to eliminate broken-window churn.
- Upgraded Morning Brief prompt card in `references/guardrails.md` with a Sunday-special footer that drafts 3 ready-to-paste evolution candidates automatically.
- Added **Workflow 4B** in `SKILL.md` for structured batch consumption of `_inbox_urls.md` (`<=5` per batch, YAML frontmatter standard, `[!]` failure marking, graceful fallback when `Agent-Reach` / `yt-dlp` are absent).

### Deterministic Zero-Dependency Engineering Scripts (`scripts/`)
- All 4 scripts force UTF-8 stdio (`reconfigure(encoding="utf-8", errors="replace")`) for Windows compatibility, strictly target Python 3.8+ stdlib, and enforce deep ancestor privacy checks (`01_个人与家庭档案 in ws.parts` → hard `exit 2`).
- Added `scripts/doctor.py` (Workflow 0 one-click traffic-light health check): verifies Skill installation layout (catches double-nested ZIP folders), enforces 3-state workspace isolation, persists/reads `.gpc_state.json` snooze state, checks `_INDEX.md` / `_inbox_urls.md` / `visuals/`, and outputs absolute sibling script commands.
- Added `scripts/scan_vault.py`: DriveFS-safe Stage-1 metadata scanner (immediately short-circuits `>5MB` PDFs without opening to avoid streaming hydration; head-only 256KB probe for small PDFs plus `--no-probe-pdf`), flags `.gdoc` pointers and suspected scanned PDFs, same-source `.md` vs `.gdoc` dedupe, suffix-tolerant `.gdoc` index lookup, and atomic single-writer `--sync-index` (`os.replace`).
- Added `scripts/lint_manual.py`: pre-write validator for `00_我的个人说明书` enforcing top `最后更新` date, privacy red-line statement, line-anchored `①②③` section order, dynamic `<=max_chars` budget (`+10%` soft limit), `【认知修正】` placement inside section ③, single-line & multi-line banned-word extraction (stripping trailing punctuation), and UTF-16 Emoji surrogate-pair warnings.
- Added `scripts/plan_rename.py`: safe dry-run rename planner for Workflow 4 with `--topic` path-traversal sanitization, redundant date stripping, `--plan-json` user-confirmed mapping execution, POSIX atomic zero-overwrite rename (`os.link` + `os.unlink`), and strict refusal to locally rename `.gdoc` cloud pointers.

### 30–90 Day Scale Infrastructure
- Introduced single-writer incremental index `02_个人知识池/_INDEX.md` (maintained atomically by desktop `scan_vault.py --sync-index` to prevent Drive dual-writer conflict copies) to overcome 200+ doc blind-scanning and Drive API 100-item single-page truncation.
- Routed Workflow 3 visual HTML/PNG artifacts into dedicated `03_思考与成品库/visuals/` directory.
- Split Workflow 5 archive documents by calendar quarter (`历史归档_YYYY_Q[1-4]`, backward-compatible with legacy `历史归档`).

### iOS Clipper v1.3.2 (`extras/ios-clipper/Code.gs` + `README.md`)
- Added **`_inbox_urls.md` cross-platform capture queue** with exact unchecked-line (`- [ ]`) URL boundary dedupe: auto-detects WeChat / Xiaohongshu / Douyin / Bilibili / Zhihu / Weibo (or explicit `"mode":"inbox"`) and extracts clean ASCII URLs even from glued Chinese share copy (`https://v.douyin.com/xxx/复制此链接`).
- Added **YouTube fast `oEmbed` queueing** (`YOUTUBE_INLINE_CAPTIONS: false` default to avoid GAS datacenter BotGuard timeouts, plus opt-in `true` mode with `json3` + XML parsers and strict `youtube.com/api/timedtext` origin guard).
- Hardened `ScriptProperties` dedupe index to stay strictly under Google Apps Script's **9KB single-value limit** (compact `{t, d, m, ts}` schema + `7800`-byte FIFO eviction).
- Hardened SSRF & parsing: trailing-dot / decimal-IP / short-IP / expanded-IPv6 blocking, deferred sensitive-query checks so local `inbox` items are not rejected, `t.co` HTML `meta refresh` expansion, non-overlapping Markdown image regex (eliminating ReDoS), `try/catch` around single-image fallback fetch, `_v2` asset directory isolation, and proper `&amp;`-last HTML entity decoding.
- Single-writer index default (`UPDATE_INDEX: false`, with `.gdoc`-aligned key if manually enabled) and 30-second shareable template instructions in `extras/ios-clipper/README.md`.

### Tests & CI
- Added zero-dependency Python unit test suite (`tests/test_scripts.py`, Python 3.8+ compatible) covering all 4 deterministic scripts, deep privacy blocking, snooze persistence, `>5MB` PDF zero-open guard, multi-line banned words, and `--topic` traversal prevention.
- Expanded `tests/ios_clipper.test.mjs` with enforced 9KB `PropertiesService` cap, glued Chinese URLs, single-image timeout resilience, trailing-dot/short-IP SSRF, `t.co` meta-refresh, inbox boundary dedupe, and YouTube default/opt-in modes.
- Upgraded `.github/workflows/ci.yml` with Linux (Python 3.9 & 3.11) + Windows (Python 3.11) + Node 20 regression matrix.

## [1.3.1] - 2026-12-11

### Video Script Mode Upgrade (`SKILL.md` + `references/video-script-guide.md`)
- Extracted dedicated progressive-disclosure video script blueprint (`references/video-script-guide.md`) without bloating core `SKILL.md`.
- Added automatic duration & pacing word-count control (240–270 Chinese chars/min: default 90s vertical short ~360 chars with 5–8s visual beats, or 3–6 min landscape deep-dive with 45–60s re-hooks).
- Upgraded output to 3 production-ready blocks: dual 0–3s visual+spoken hooks, clean teleprompter-ready spoken script (`<=18` chars/sentence, timecoded, zero bracket clutter), and A-Roll / B-Roll / on-screen typography shot table with source citations (`[file · quote]`) ready for ChatCut / Editroom.
- Added 4th pre-delivery self-audit gate verifying spoken fluency, zero-fluff first 3 seconds, and exact word-count-to-duration pacing.

### Security & Reliability (`extras/ios-clipper/Code.gs`)
- Added `LockService.getScriptLock()` in `doPost` to eliminate concurrent duplicate folder/file creation on iOS Shortcuts retries.
- Added primary-key deduplication (`x:<statusId>` and normalized URL hash persisted in `ScriptProperties`, with live non-trashed Drive verification) so re-clipping across months or after title edits never creates duplicates.
- Added short `statusId` suffix for regular tweets and ASCII + 6-char hash asset directory naming (`assets/<slug>-<hash>/`) with failure cleanup, eliminating same-author series collisions and 48-char truncation overwrites.
- Upgraded image prefetching to concurrent `UrlFetchApp.fetchAll()` with per-URL `assertPublicSafeUrl_` validation, 5 MB per-image guard, 240s execution-budget watchdog, and `429/5xx` retry backoff.
- Hardened SSRF protection: blocked CGNAT/Tailscale (`100.64.0.0/10`), IPv6 ULA/link-local (`fc00::/7`, `fe80::/10`, `::ffff:`), multi-hop shortener redirects, `#fragment` secrets, and `x-amz-signature`/`apikey` query parameters.
- Fixed `initClipper()` to print the generated 32-char token **before** running the optional `try/catch` smoke test (never swallows token on network errors), and gave `ScriptProperties` precedence over `CONFIG.SECRET_TOKEN` so `resetSecretToken()` always takes effect immediately.
- Improved parsing: added support for `x.com/i/article/<id>` URLs, preserved code fence language tags, prevented single-line ```` ```code``` ```` from swallowing subsequent text, supported linked images `[![alt](img)](link)` and balanced parentheses in Wikipedia URLs.

### Skill Guardrails (`SKILL.md`)
- Added same-source deduplication in Workflow 2 (`both` mode): prioritizes `.md` over duplicate same-name `.gdoc` in `02_个人知识池`.
- Added per-run deep-read cap (`<= 8` docs) in Workflow 5 (Sunday distillation) to protect 5-hour quota budgets during heavy clipping weeks.
- Synced empty-pool cold-start fallback and cloud-root walk-note lookup across `SKILL.md` and `references/guardrails.md`.

### Tests & CI
- Added zero-dependency Node `vm` regression suite (`tests/ios_clipper.test.mjs`) covering 11 test groups across concurrency locking, primary-key dedupe, SSRF protection, and Markdown/X parsing edge cases.
- Added `.github/workflows/ci.yml` running automated unit tests, `SKILL.md` structural checks, and PII leak prevention on every push and PR.

## [1.3.0] - 2026-12-10
- Calibrated iOS 26 Simplified Chinese Shortcuts UI steps (`获取字典值`, `输入快捷指令的信息`, 4 linear blocks) and defaulted `OUTPUT_MODE` to `'markdown'`.
- Added zero-code `initClipper()` auto-token generation, `AUTO_CREATE_FOLDER`, and `drive_assets` offline image backup with `imgCache` single-fetch dedupe.

## [1.0.0] - 2026-12-10
- Initial public MIT release of `google-private-cloud` Skill and `extras/ios-clipper`.
