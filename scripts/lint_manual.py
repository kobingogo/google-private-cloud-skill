#!/usr/bin/env python3
"""
google-private-cloud v1.3.2 — Deterministic Manual Linter (lint_manual.py)

Zero-dependency pre-write validator for 《00_我的个人说明书》:
  1. Checks top `最后更新：YYYY-MM-DD` header & freshness tier.
  2. Verifies privacy red-line statement (`01_个人与家庭档案`).
  3. Verifies 3-section budget structure (① 画像与禁用词 / ② 当下 3 件关键事 / ③ 近 7 天核心结论与有效规律).
  4. Hard-enforces <=max_chars effective-char budget (WARN up to +10%, ERROR above).
  5. Verifies `【认知修正：...】` (if present) sits inside section ③, NOT above the header.
  6. Scans body (excluding single-line AND multi-line banned-word declarations) for default & user banned words.
  7. Detects non-BMP UTF-16 surrogate-pair characters (e.g. Emoji) to warn Docs index-edit risks.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

DEFAULT_BANNED = ["99%的人不知道", "颠覆认知", "全网首发"]
DATE_RE = re.compile(r"最后更新\s*[：:]\s*(\d{4}-\d{2}-\d{2})")
BANNED_DECL_RE = re.compile(r"(?:禁用词|反感(?:词|的\s*AI\s*禁用词)?)\s*[：:]\s*(.*)")
BULLET_LINE_RE = re.compile(r"^\s*(?:[-*+•]|\d+[.)、])\s+(.+)$")

SEC1_RE = re.compile(r"^\s*(?:#+\s*|[-*]\s*)?(?:①|一[、.]|1\.)[^\n]*(?:画像|禁用词|口吻)", re.M)
SEC2_RE = re.compile(r"^\s*(?:#+\s*|[-*]\s*)?(?:②|二[、.]|2\.)[^\n]*(?:关键事|目标|30\s*天)", re.M)
SEC3_RE = re.compile(r"^\s*(?:#+\s*|[-*]\s*)?(?:③|三[、.]|3\.)[^\n]*(?:近\s*7\s*天|核心结论|有效规律|进化)", re.M)
CORRECTION_RE = re.compile(r"【认知修正[：:]")


def ensure_utf8_stdio() -> None:
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def count_effective_chars(text: str) -> int:
    """Count non-whitespace characters (matching Chinese editorial character budget)."""
    return len(re.sub(r"\s+", "", text))


def _tokenize_banned_chunk(raw: str) -> List[str]:
    cleaned = re.sub(r"[（(][^）)]*[）)]", "", raw)
    tokens: List[str] = []
    for token in re.split(r"[、,，/；;|。.]+", cleaned):
        t = token.strip().strip("「」『』\"'“”`。.!！?？:：")
        if len(t) >= 2 and t not in tokens:
            tokens.append(t)
    return tokens


def extract_declared_banned(lines: List[str]) -> Tuple[List[str], Set[int]]:
    """
    Supports both single-line declarations:
      禁用词：排比、不是而是、反问。
    and multi-line bullet lists directly beneath a declaration line:
      - 禁用词：
        - 颠覆认知
        - 全网首发
    Returns (declared_words, exempted_line_indices).
    """
    declared: List[str] = []
    decl_line_indices: Set[int] = set()
    i = 0
    while i < len(lines):
        m = BANNED_DECL_RE.search(lines[i])
        if not m:
            i += 1
            continue
        decl_line_indices.add(i)
        tail = m.group(1).strip()
        for tok in _tokenize_banned_chunk(tail):
            if tok not in declared:
                declared.append(tok)

        # If inline tail was empty (or ends with colon), also consume following indented/bulleted lines
        j = i + 1
        while j < len(lines):
            nxt = lines[j]
            if not nxt.strip():
                break
            if SEC1_RE.match(nxt) or SEC2_RE.match(nxt) or SEC3_RE.match(nxt):
                break
            bm = BULLET_LINE_RE.match(nxt)
            if bm and (not tail or nxt.startswith((" ", "\t"))):
                decl_line_indices.add(j)
                for tok in _tokenize_banned_chunk(bm.group(1)):
                    if tok not in declared:
                        declared.append(tok)
                j += 1
            else:
                break
        i = j if j > i + 1 else i + 1
    return declared, decl_line_indices


def lint_manual_text(
    text: str,
    extra_banned: Optional[List[str]] = None,
    max_chars: int = 1500,
    soft_limit: Optional[int] = None,
    today: Optional[dt.date] = None,
) -> Dict[str, Any]:
    ref_today = today or dt.date.today()
    effective_soft_limit = soft_limit if soft_limit is not None else max(max_chars, int(max_chars * 1.1))
    errors: List[str] = []
    warnings: List[str] = []
    lines = text.splitlines()

    # 1. Top date header
    head_chunk = "\n".join(lines[:10])
    m_date = DATE_RE.search(head_chunk)
    manual_date: Optional[dt.date] = None
    stale_days: Optional[int] = None
    if not m_date:
        errors.append("顶部前 10 行缺少 `最后更新：YYYY-MM-DD` 日期头。")
    else:
        try:
            manual_date = dt.date.fromisoformat(m_date.group(1))
            stale_days = max(0, (ref_today - manual_date).days)
        except ValueError:
            errors.append(f"顶部日期格式非法：{m_date.group(1)}")

    # 2. Privacy red-line check
    if "01_个人与家庭档案" not in text:
        errors.append("缺少长期隐私红线声明（必须写明严禁 AI 主动扫描 `01_个人与家庭档案`）。")

    # 3. Three-section skeleton check (line-anchored)
    m1 = SEC1_RE.search(text)
    m2 = SEC2_RE.search(text)
    m3 = SEC3_RE.search(text)
    if not m1:
        errors.append("缺少第 ① 段（固定画像与禁用词）。")
    if not m2:
        errors.append("缺少第 ② 段（当下 3 件关键事）。")
    if not m3:
        errors.append("缺少第 ③ 段（近 7 天核心结论与有效规律）。")
    if m1 and m2 and m3 and not (m1.start() < m2.start() < m3.start()):
        errors.append("三段顺序错乱，必须按 ① → ② → ③ 排列。")

    # 4. Character budget check (soft_limit scales dynamically with max_chars)
    char_count = count_effective_chars(text)
    if char_count > effective_soft_limit:
        errors.append(
            f"有效字数 {char_count} 严重超出热缓存红线（上限 {max_chars}，硬拦截 {effective_soft_limit}），请先归档旧条目再写入。"
        )
    elif char_count > max_chars:
        warnings.append(f"有效字数 {char_count} 略超 {max_chars} 建议上限，建议顺手精简冗余旧句。")

    # 5. 【认知修正：...】 placement check
    corr_match = CORRECTION_RE.search(text)
    if corr_match:
        if m3 and corr_match.start() < m3.start():
            errors.append("`【认知修正：...】` 被误放到第 ③ 段之前（严禁顶到全文第一行破坏日期与红线头），请移入第 ③ 段第一条。")
        elif not m3:
            warnings.append("检测到 `【认知修正】`，但未找到第 ③ 段标题。")

    # 6. Banned words scan (skip single-line & multi-line declaration lines)
    declared_banned, decl_indices = extract_declared_banned(lines)
    all_banned: List[str] = []
    for w in DEFAULT_BANNED + declared_banned + (extra_banned or []):
        w_clean = w.strip()
        if w_clean and w_clean not in all_banned:
            all_banned.append(w_clean)

    banned_hits: List[Dict[str, Any]] = []
    for idx, line in enumerate(lines):
        if idx in decl_indices:
            continue
        for word in all_banned:
            if word in line:
                banned_hits.append({"line": idx + 1, "word": word, "snippet": line.strip()[:60]})
    if banned_hits:
        words_summary = ", ".join(sorted({h["word"] for h in banned_hits}))
        errors.append(f"正文命中禁用词（{words_summary}），共 {len(banned_hits)} 处，请改写后再落盘。")

    # 7. UTF-16 surrogate pair detection (ord > 0xFFFF, e.g., Emoji)
    surrogate_chars = [ch for ch in text if ord(ch) > 0xFFFF]
    if surrogate_chars:
        warnings.append(
            f"正文含 {len(surrogate_chars)} 个 UTF-16 代理对字符（如 Emoji），"
            f"Google Docs 底层字符索引插入可能偏移；务必使用整篇安全替换或在回读异常时吐出全文粘贴。"
        )

    passed = len(errors) == 0
    return {
        "schema_version": "1.3.2",
        "ok": passed,
        "char_count": char_count,
        "max_chars": max_chars,
        "soft_limit": effective_soft_limit,
        "manual_date": manual_date.isoformat() if manual_date else None,
        "stale_days": stale_days,
        "surrogate_pair_count": len(surrogate_chars),
        "banned_words_checked": all_banned,
        "banned_hits": banned_hits,
        "errors": errors,
        "warnings": warnings,
    }


def format_human(res: Dict[str, Any]) -> str:
    badge = "✅ PASS" if res["ok"] else "❌ FAIL"
    lines = [
        f"## 说明书写入前体检：{badge}（有效字数 {res['char_count']}/{res['max_chars']}）"
    ]
    if res["manual_date"]:
        lines.append(f"- 最后更新：`{res['manual_date']}`（距今 {res['stale_days']} 天）")
    for e in res["errors"]:
        lines.append(f"- ❌ [ERROR] {e}")
    for w in res["warnings"]:
        lines.append(f"- ⚠️ [WARN] {w}")
    if res["ok"] and not res["warnings"]:
        lines.append("- 结构、隐私红线、字数预算、禁用词与编码均通过，可安全归档并写入。")
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="google-private-cloud v1.3.2 Manual Linter")
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--file", help="Path to manual markdown/text file")
    src.add_argument("--stdin", action="store_true", help="Read manual content from stdin")
    p.add_argument("--banned", default="", help="Comma-separated extra banned words")
    p.add_argument("--max-chars", type=int, default=1500, help="Target character budget (default 1500)")
    p.add_argument("--today", default="", help="Override current date (YYYY-MM-DD)")
    p.add_argument("--json", action="store_true", help="Output structured JSON")
    return p


def main(argv: Optional[List[str]] = None) -> int:
    ensure_utf8_stdio()
    args = build_parser().parse_args(argv)
    if args.stdin:
        text = sys.stdin.read()
    else:
        path = Path(args.file)
        if not path.is_file():
            err = f"File not found: {path}"
            print(json.dumps({"ok": False, "error": err}, ensure_ascii=False) if args.json else err, file=sys.stderr)
            return 1
        text = path.read_text(encoding="utf-8")

    today: Optional[dt.date] = None
    if args.today:
        try:
            today = dt.date.fromisoformat(args.today.strip())
        except ValueError:
            err = f"Invalid --today date (expected YYYY-MM-DD): {args.today}"
            print(json.dumps({"ok": False, "error": err}, ensure_ascii=False) if args.json else err, file=sys.stderr)
            return 1

    extra = [w.strip() for w in re.split(r"[,，、]+", args.banned) if w.strip()]
    res = lint_manual_text(text, extra_banned=extra, max_chars=max(100, args.max_chars), today=today)

    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(format_human(res))
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
