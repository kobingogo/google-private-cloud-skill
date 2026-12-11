# Changelog

All notable changes to `google-private-cloud-skill` are documented here.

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
