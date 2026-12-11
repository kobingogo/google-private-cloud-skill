#!/usr/bin/env python3
"""
google-private-cloud v1.3.2 — Safe Knowledge Pool Rename Planner (plan_rename.py)

Zero-dependency dry-run planner for Workflow 4:
  - Hard-blocks with exit 2 if 01_个人与家庭档案 is visible or an ancestor of workspace.
  - Scans ONLY root files of 02_个人知识池 not yet starting with `YYYY-MM-` (batch cap 20).
  - Skips subdirectories, hidden files (.*), system files (desktop.ini/Thumbs.db),
    Office lock files (~$*), and internal files (_INDEX.md / _inbox_urls.md).
  - Sanitizes --topic (prevents path traversal) and strips redundant embedded dates from stem.
  - Hard-locks original file extension for local real files (.pdf/.md/.txt) and appends
    _v2/_v3 BEFORE the extension on collision (zero overwrite, zero delete; POSIX uses atomic link+unlink).
  - Supports --plan-json <file> to execute user-confirmed semantic rename mappings cleanly.
  - NEVER locally renames cloud pointer files (.gdoc/.gsheet/.gslides/.gdraw/.gform);
    outputs clean suffix-free cloud rename suggestions for Drive API execution.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

PRIVACY_DIR = "01_个人与家庭档案"
KNOWLEDGE_DIR = "02_个人知识池"
CLOUD_POINTER_EXTS = {".gdoc", ".gsheet", ".gslides", ".gdraw", ".gform"}
SKIP_FILES = {"_INDEX.md", "_inbox_urls.md", ".gpc_state.json", ".DS_Store", "desktop.ini", "Thumbs.db"}

YM_PREFIX_RE = re.compile(r"^\d{4}-\d{2}-")
EMBEDDED_DATE_RE = re.compile(r"(?<!\d)(20\d{2})[-_.]?(0[1-9]|1[0-2])(?:[-_.]?(?:0[1-9]|[12]\d|3[01]))?(?!\d)")
ILLEGAL_CHARS_RE = re.compile(r'[\\/:*?"<>|]+')


def ensure_utf8_stdio() -> None:
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def infer_ym_and_strip_date(stem: str, mtime_ts: float) -> Tuple[str, str]:
    """Extract YYYY-MM from stem if present and strip redundant date token from stem."""
    m = EMBEDDED_DATE_RE.search(stem)
    if m:
        ym = f"{m.group(1)}-{m.group(2)}"
        stripped = (stem[: m.start()] + " " + stem[m.end() :]).strip()
        return ym, stripped if stripped else stem
    return dt.datetime.fromtimestamp(mtime_ts).strftime("%Y-%m"), stem


def sanitize_stem(raw: str, max_len: int = 48) -> str:
    # Block path traversal segments like ".."
    cleaned = str(raw or "").replace("..", "-")
    cleaned = ILLEGAL_CHARS_RE.sub("-", cleaned)
    cleaned = re.sub(r"\s+", "-", cleaned)
    cleaned = re.sub(r"-{2,}", "-", cleaned).strip("-._ ")
    return cleaned[:max_len]


def unique_name(stem: str, ext: str, occupied: Set[str]) -> str:
    candidate = f"{stem}{ext}"
    if candidate.lower() not in occupied:
        occupied.add(candidate.lower())
        return candidate
    idx = 2
    while True:
        cand = f"{stem}_v{idx}{ext}"
        if cand.lower() not in occupied:
            occupied.add(cand.lower())
            return cand
        idx += 1


def safe_rename_no_overwrite(src: Path, dst: Path) -> None:
    """Zero-overwrite rename: uses POSIX atomic os.link + os.unlink when available."""
    if dst.exists():
        raise FileExistsError(f"target_exists:{dst.name}")
    if os.name == "posix" and hasattr(os, "link"):
        try:
            os.link(src, dst)
            os.unlink(src)
            return
        except OSError as exc:
            if isinstance(exc, FileExistsError):
                raise
            # Some virtual FS (e.g. DriveFS FUSE) reject hard links -> fall back to guarded rename
    if dst.exists():
        raise FileExistsError(f"target_exists:{dst.name}")
    src.rename(dst)


def plan_renames(
    pool_dir: Path,
    limit: int = 20,
    default_topic: str = "资料",
) -> Dict[str, Any]:
    if not pool_dir.is_dir():
        return {"ok": False, "error": f"Directory not found: {pool_dir}", "plans": [], "skipped": []}

    safe_topic = sanitize_stem(default_topic, max_len=24) or "资料"
    entries = sorted(pool_dir.iterdir(), key=lambda p: p.name)
    occupied: Set[str] = {p.name.lower() for p in entries}
    plans: List[Dict[str, Any]] = []
    skipped: List[Dict[str, str]] = []

    for entry in entries:
        name = entry.name
        if entry.is_dir():
            skipped.append({"name": name, "reason": "subdirectory"})
            continue
        if name in SKIP_FILES or name.startswith(".") or name.startswith("~$"):
            skipped.append({"name": name, "reason": "system_or_internal"})
            continue
        if YM_PREFIX_RE.match(name):
            skipped.append({"name": name, "reason": "already_formatted"})
            continue
        if len(plans) >= limit:
            skipped.append({"name": name, "reason": f"batch_limit_{limit}"})
            continue

        try:
            st = entry.stat()
        except OSError as exc:
            skipped.append({"name": name, "reason": f"stat_error: {exc}"})
            continue

        ext = entry.suffix
        ext_lower = ext.lower()
        is_cloud_pointer = ext_lower in CLOUD_POINTER_EXTS
        ym, stripped_stem = infer_ym_and_strip_date(entry.stem, st.st_mtime)
        clean = sanitize_stem(stripped_stem)

        needs_manual_confirm = not clean or len(clean) < 2 or clean.isdigit()
        base_stem = f"{ym}-{safe_topic}-{clean}" if clean else f"{ym}-{safe_topic}-待确认"

        if is_cloud_pointer:
            cloud_occupied = {n[: -len(ext_lower)] if n.endswith(ext_lower) else n for n in occupied}
            cloud_target = unique_name(base_stem, "", cloud_occupied)
            occupied.add(f"{cloud_target}{ext_lower}".lower())
            plans.append(
                {
                    "kind": "cloud_pointer",
                    "original": name,
                    "suggested": cloud_target,
                    "action": "cloud_api_rename_only",
                    "needs_manual_confirm": needs_manual_confirm,
                    "note": f"云端原生文档严禁本地 mv，请按 02_个人知识池 父目录 ID 拿 fileId 改名为 `{cloud_target}`（绝不加 {ext_lower} 后缀）",
                }
            )
        else:
            target_name = unique_name(base_stem, ext, occupied)
            plans.append(
                {
                    "kind": "local_file",
                    "original": name,
                    "suggested": target_name,
                    "action": "local_rename",
                    "needs_manual_confirm": needs_manual_confirm,
                    "note": "强锁原扩展名，零覆盖",
                }
            )

    return {
        "schema_version": "1.3.2",
        "ok": True,
        "pool_dir": str(pool_dir),
        "plan_count": len(plans),
        "plans": plans,
        "skipped": skipped,
    }


def apply_local_renames(pool_dir: Path, plans: List[Dict[str, Any]]) -> Dict[str, Any]:
    pool_resolved = pool_dir.resolve()
    renamed: List[Dict[str, str]] = []
    skipped_cloud: List[Dict[str, str]] = []
    errors: List[Dict[str, str]] = []

    for item in plans:
        orig_name = str(item.get("original", "")).strip()
        target_raw = str(item.get("suggested", "")).strip()
        if not orig_name or not target_raw:
            errors.append({"original": orig_name, "error": "empty_name"})
            continue

        # Never allow path separators or traversal in original/target
        if Path(orig_name).name != orig_name or Path(target_raw).name != target_raw or ".." in target_raw:
            errors.append({"original": orig_name, "error": "invalid_path_segment"})
            continue

        orig_ext = Path(orig_name).suffix
        is_cloud = item.get("kind") == "cloud_pointer" or orig_ext.lower() in CLOUD_POINTER_EXTS
        if is_cloud:
            skipped_cloud.append({"original": orig_name, "suggested_cloud_title": target_raw})
            continue

        if item.get("needs_manual_confirm"):
            errors.append({"original": orig_name, "error": "needs_manual_confirm_skipped"})
            continue

        # Enforce original extension preservation on local real files
        if orig_ext and Path(target_raw).suffix.lower() != orig_ext.lower():
            errors.append({"original": orig_name, "error": f"extension_mismatch:{orig_ext}"})
            continue

        src = (pool_resolved / orig_name).resolve()
        dst = (pool_resolved / target_raw).resolve()
        if src.parent != pool_resolved or dst.parent != pool_resolved:
            errors.append({"original": orig_name, "error": "path_escape_blocked"})
            continue
        if not src.exists():
            errors.append({"original": orig_name, "error": "source_missing"})
            continue

        try:
            safe_rename_no_overwrite(src, dst)
            renamed.append({"from": orig_name, "to": target_raw})
        except OSError as exc:
            errors.append({"original": orig_name, "error": str(exc)})

    return {"renamed": renamed, "skipped_cloud": skipped_cloud, "errors": errors}


def format_human(result: Dict[str, Any], apply_report: Optional[Dict[str, Any]] = None) -> str:
    lines = [f"## 知识池保洁规划（共 {result['plan_count']} 项，默认干跑不动文件）"]
    if result["plan_count"] == 0:
        lines.append("- 🟢 根目录暂无需要改名的文件。")
    else:
        lines.append("")
        lines.append("| 类型 | 原文件名 | 建议新名称 | 执行方式 / 备注 |")
        lines.append("| :--- | :--- | :--- | :--- |")
        for item in result["plans"]:
            flag = " ⚠️待人工确认" if item.get("needs_manual_confirm") else ""
            lines.append(
                f"| {item.get('kind', 'local_file')} | `{item['original']}` | `{item['suggested']}` | {item.get('action', 'local_rename')}{flag} |"
            )

    if apply_report is not None:
        lines.append("")
        lines.append(
            f"- 已本地改名：{len(apply_report['renamed'])} 份；"
            f"云端指针跳过（交 Drive API）：{len(apply_report['skipped_cloud'])} 份；"
            f"异常跳过：{len(apply_report['errors'])} 份。"
        )
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="google-private-cloud v1.3.2 Safe Rename Planner")
    p.add_argument("--workspace", default=".", help="Path to 00_AI_工作台")
    p.add_argument("--limit", type=int, default=20, help="Max files per batch (default 20)")
    p.add_argument("--topic", default="资料", help="Default topic tag placeholder (sanitized)")
    p.add_argument(
        "--plan-json",
        default="",
        help="Optional JSON file containing user-confirmed [{original, suggested, kind?}] mapping to apply",
    )
    p.add_argument("--apply", action="store_true", help="Actually rename local real files (NEVER touches .gdoc pointers)")
    p.add_argument("--json", action="store_true", help="Output structured JSON")
    return p


def main(argv: Optional[List[str]] = None) -> int:
    ensure_utf8_stdio()
    args = build_parser().parse_args(argv)
    ws = Path(args.workspace).resolve()
    if PRIVACY_DIR in ws.parts or (ws.is_dir() and (ws / PRIVACY_DIR).exists()):
        msg = f"PRIVACY_VIOLATION: `{PRIVACY_DIR}` is visible or ancestor of `{ws}`. Refusing to run."
        print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False) if args.json else msg, file=sys.stderr)
        return 2

    pool_dir = ws / KNOWLEDGE_DIR
    if not pool_dir.is_dir():
        msg = f"Directory not found: {pool_dir}"
        print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False) if args.json else msg, file=sys.stderr)
        return 1

    if args.plan_json:
        pfile = Path(args.plan_json)
        if not pfile.is_file():
            msg = f"Plan JSON not found: {pfile}"
            print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False) if args.json else msg, file=sys.stderr)
            return 1
        try:
            loaded = json.loads(pfile.read_text(encoding="utf-8"))
            plans = loaded["plans"] if isinstance(loaded, dict) and "plans" in loaded else loaded
            if not isinstance(plans, list):
                raise ValueError("plan-json must be a list or {plans: [...]}")
        except (OSError, ValueError) as exc:
            msg = f"Invalid plan-json: {exc}"
            print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False) if args.json else msg, file=sys.stderr)
            return 1
        result: Dict[str, Any] = {
            "schema_version": "1.3.2",
            "ok": True,
            "pool_dir": str(pool_dir),
            "plan_count": len(plans),
            "plans": plans,
            "skipped": [],
        }
    else:
        result = plan_renames(pool_dir, limit=max(1, min(args.limit, 20)), default_topic=args.topic)
        if not result["ok"]:
            print(json.dumps(result, ensure_ascii=False) if args.json else result["error"], file=sys.stderr)
            return 1

    apply_report = apply_local_renames(pool_dir, result["plans"]) if args.apply else None
    if apply_report is not None:
        result["apply_report"] = apply_report

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(format_human(result, apply_report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
