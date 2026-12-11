#!/usr/bin/env python3
"""
google-private-cloud v1.3.2 — Deterministic Vault Metadata Scanner & _INDEX.md Sync (scan_vault.py)

Zero-dependency (Python 3.8+ stdlib only):
  - Hard-blocks with exit 2 if 01_个人与家庭档案 is visible or an ancestor of workspace.
  - Scans 02_个人知识池 (including markdown/) and 03_思考与成品库 (skipping 历史归档* & visuals/ by default).
  - DriveFS-safe PDF check: NEVER opens >5MB PDFs (avoids hydrating uncached cloud placeholders);
    for small <=5MB PDFs, reads at most 256KB from file start (no EOF seek) unless --no-probe-pdf is set.
  - Performs same-source deduplication (.md wins over duplicate same-stem .gdoc).
  - Supports keyword ranking (--query) combined with 02_个人知识池/_INDEX.md summaries (tolerating both
    `<stem>.gdoc` and suffix-free `<stem>` keys).
  - Supports atomic --sync-index (with optional --dry-run) as the single authoritative writer of _INDEX.md.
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
OUTPUT_DIR = "03_思考与成品库"
INDEX_FILENAME = "_INDEX.md"
INBOX_FILENAME = "_inbox_urls.md"
VISUALS_DIRNAME = "visuals"

CLOUD_POINTER_EXTS = {".gdoc", ".gsheet", ".gslides", ".gdraw", ".gform"}
SKIP_DIRS = {"assets", ".git", "__pycache__"}
SKIP_FILES = {INDEX_FILENAME, INBOX_FILENAME, ".gpc_state.json", ".DS_Store", "desktop.ini", "Thumbs.db"}

MAX_PDF_BYTES = 5 * 1024 * 1024
MAX_PDF_PAGES = 50
PDF_HEAD_SAMPLE_BYTES = 262144  # 256KB head-only read (no EOF seek -> DriveFS streaming safe)

INDEX_HEADER = """# 02_个人知识池 · 增量索引（_INDEX.md）

> 由桌面端 `scripts/scan_vault.py --sync-index` 作为单一写手原子维护，突破 200+ 篇大库盲扫与云端单页 100 条分页限制。

| 日期 | 相对路径 | 类型 / 标签 | 核心摘要 |
| :--- | :--- | :--- | :--- |
"""


def ensure_utf8_stdio() -> None:
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def inspect_pdf_lightweight(path: Path, size_bytes: int, probe_content: bool = True) -> Dict[str, Any]:
    """
    DriveFS-safe zero-dependency PDF check:
      - If size_bytes > MAX_PDF_BYTES: short-circuit IMMEDIATELY without opening the file!
        (Prevents Google Drive streaming mount from downloading multi-MB placeholders during Stage 1.)
      - If size_bytes <= MAX_PDF_BYTES and probe_content: reads at most 256KB from start (no EOF seek).
    """
    oversized_bytes = size_bytes > MAX_PDF_BYTES
    if oversized_bytes or not probe_content:
        return {
            "oversized_bytes": oversized_bytes,
            "probed": False,
            "est_pages": 0,
            "oversized_pages": False,
            "suspected_scanned": False,
        }

    est_pages = 0
    suspected_scanned = False
    try:
        with path.open("rb") as fh:
            raw = fh.read(min(size_bytes, PDF_HEAD_SAMPLE_BYTES))
        pages = len(re.findall(rb"/Type\s*/Page\b(?!s)", raw))
        # Also inspect /Count N from /Pages object if present
        counts = [int(m) for m in re.findall(rb"/Type\s*/Pages\b[^>]*/Count\s+(\d+)", raw)]
        est_pages = max([pages] + counts)
        has_font = bool(re.search(rb"/Font\b", raw))
        has_image = bool(re.search(rb"/Subtype\s*/Image\b", raw))
        if est_pages > 0 and has_image and not has_font:
            suspected_scanned = True
    except OSError:
        pass

    return {
        "oversized_bytes": False,
        "probed": True,
        "est_pages": est_pages,
        "oversized_pages": est_pages > MAX_PDF_PAGES,
        "suspected_scanned": suspected_scanned,
    }


def extract_md_meta(path: Path) -> Tuple[str, str, str]:
    """Lightweight frontmatter/H1 extractor for _INDEX.md (reads first 4KB only)."""
    date_str = ""
    tags_str = ""
    summary = ""
    try:
        head = path.read_text(encoding="utf-8", errors="ignore")[:4096]
    except OSError:
        return date_str, tags_str, summary

    if head.startswith("---"):
        parts = head.split("---", 2)
        if len(parts) >= 3:
            fm = parts[1]
            m_date = re.search(r"^saved_date\s*:\s*[\"']?(\d{4}-\d{2}-\d{2})[\"']?", fm, re.M)
            if m_date:
                date_str = m_date.group(1)
            m_title = re.search(r"^title\s*:\s*[\"']?(.+?)[\"']?\s*$", fm, re.M)
            if m_title:
                summary = m_title.group(1).strip()
            m_tags = re.search(r"^tags\s*:\s*\[([^\]]*)\]", fm, re.M)
            if m_tags:
                tags_str = ", ".join(t.strip().strip("\"'") for t in m_tags.group(1).split(",") if t.strip())
            body = parts[2]
        else:
            body = head
    else:
        body = head

    if not summary:
        for line in body.splitlines():
            s = line.strip()
            if s.startswith("# "):
                summary = s[2:].strip()
                break
            if s and not s.startswith(">") and not s.startswith("---"):
                summary = s[:80]
                break

    summary = re.sub(r"[|\r\n]+", " ", summary).strip()[:90]
    return date_str, tags_str, summary


def load_existing_index(index_path: Path) -> Dict[str, Dict[str, str]]:
    """Parse existing _INDEX.md markdown table rows keyed by rel_path."""
    rows: Dict[str, Dict[str, str]] = {}
    if not index_path.is_file():
        return rows
    try:
        lines = index_path.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return rows

    for line in lines:
        s = line.strip()
        if not s.startswith("|") or s.startswith("| 日期") or s.startswith("| :---"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if len(cells) >= 4:
            rel_path = cells[1].strip("`")
            if rel_path:
                rows[rel_path] = {
                    "date": cells[0],
                    "rel_path": rel_path,
                    "tags": cells[2],
                    "summary": cells[3],
                }
    return rows


def lookup_index_row(
    rec: Dict[str, Any], index_map: Dict[str, Dict[str, str]]
) -> Optional[Dict[str, str]]:
    """Match rel_path directly, or fallback to suffix-free stem for .gdoc entries."""
    rel = rec["rel_path"]
    if rel in index_map:
        return index_map[rel]
    if rec["ext"] == ".gdoc":
        no_ext = rel[:-5]
        if no_ext in index_map:
            return index_map[no_ext]
    return None


def scan_bucket(
    bucket_root: Path,
    bucket_label: str,
    include_archives: bool = False,
    include_visuals: bool = False,
    probe_pdf: bool = True,
) -> List[Dict[str, Any]]:
    if not bucket_root.is_dir():
        return []

    records: List[Dict[str, Any]] = []
    for root, dirs, files in os.walk(bucket_root):
        rel_dir = Path(root).relative_to(bucket_root)
        kept_dirs = []
        for d in sorted(dirs):
            if d in SKIP_DIRS or d.startswith("."):
                continue
            if not include_visuals and d == VISUALS_DIRNAME:
                continue
            if not include_archives and d.startswith("历史归档"):
                continue
            kept_dirs.append(d)
        dirs[:] = kept_dirs

        for fname in sorted(files):
            if fname in SKIP_FILES or fname.startswith(".") or fname.startswith("~$"):
                continue
            if not include_archives and fname.startswith("历史归档"):
                continue

            fpath = Path(root) / fname
            rel_path = (rel_dir / fname).as_posix() if str(rel_dir) != "." else fname
            ext = fpath.suffix.lower()
            try:
                st = fpath.stat()
                size_bytes = st.st_size
                mtime_iso = dt.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d")
            except OSError:
                continue

            is_cloud_pointer = ext in CLOUD_POINTER_EXTS
            flags: List[str] = []
            pdf_meta: Optional[Dict[str, Any]] = None

            if is_cloud_pointer:
                flags.append("cloud_pointer")
                read_route = "cloud_docs_api"
            elif ext == ".pdf":
                pdf_meta = inspect_pdf_lightweight(fpath, size_bytes, probe_content=probe_pdf)
                if pdf_meta["oversized_bytes"]:
                    flags.append("oversized_pdf_gt5mb")
                if pdf_meta["oversized_pages"]:
                    flags.append("oversized_pdf_gt50p")
                if pdf_meta["suspected_scanned"]:
                    flags.append("suspected_scanned_pdf")
                read_route = "delegate_gemini_notebook" if flags else "local_fast_read"
            else:
                read_route = "local_fast_read"

            records.append(
                {
                    "bucket": bucket_label,
                    "name": fname,
                    "stem": fpath.stem,
                    "ext": ext,
                    "rel_path": rel_path,
                    "size_bytes": size_bytes,
                    "mtime": mtime_iso,
                    "is_cloud_pointer": is_cloud_pointer,
                    "read_route": read_route,
                    "flags": flags,
                    "pdf_meta": pdf_meta,
                    "deduped_by_md": False,
                    "summary": "",
                    "tags": "",
                }
            )
    return records


def apply_same_source_dedupe(records: List[Dict[str, Any]]) -> None:
    """In 02_个人知识池, if both <stem>.md and <stem>.gdoc exist, mark .gdoc as deduped_by_md."""
    md_stems: Set[str] = {
        r["stem"]
        for r in records
        if r["bucket"] == KNOWLEDGE_DIR and r["ext"] == ".md"
    }
    for r in records:
        if r["bucket"] == KNOWLEDGE_DIR and r["ext"] == ".gdoc" and r["stem"] in md_stems:
            r["deduped_by_md"] = True
            if "same_source_deduped" not in r["flags"]:
                r["flags"].append("same_source_deduped")


def attach_index_summaries(records: List[Dict[str, Any]], index_map: Dict[str, Dict[str, str]]) -> None:
    for r in records:
        if r["bucket"] == KNOWLEDGE_DIR:
            row = lookup_index_row(r, index_map)
            if row:
                r["summary"] = row.get("summary", "")
                r["tags"] = row.get("tags", "")


def sort_candidates(records: List[Dict[str, Any]], query: str) -> List[Dict[str, Any]]:
    tokens = [t.lower() for t in re.split(r"[\s,，、/]+", query.strip()) if t]
    for r in records:
        if not tokens:
            r["score"] = 0
            continue
        haystack = " ".join([r["name"], r["rel_path"], r.get("tags", ""), r.get("summary", "")]).lower()
        score = 0
        for tok in tokens:
            if tok in r["name"].lower():
                score += 3
            elif tok in haystack:
                score += 1
        r["score"] = score

    records.sort(key=lambda x: x["rel_path"])
    records.sort(key=lambda x: x["mtime"], reverse=True)
    records.sort(key=lambda x: x["score"], reverse=True)
    records.sort(key=lambda x: 1 if x["deduped_by_md"] else 0)
    return records


def sync_index_file(
    pool_dir: Path,
    pool_records: List[Dict[str, Any]],
    existing_map: Dict[str, Dict[str, str]],
    dry_run: bool = False,
) -> Tuple[Dict[str, Any], Dict[str, Dict[str, str]]]:
    """Incrementally & atomically update 02_个人知识池/_INDEX.md preserving existing summaries."""
    index_path = pool_dir / INDEX_FILENAME
    rows: List[Dict[str, str]] = []
    updated_map: Dict[str, Dict[str, str]] = {}
    added = 0
    preserved = 0

    for r in pool_records:
        if r["deduped_by_md"]:
            continue
        rel = r["rel_path"]
        existing_row = lookup_index_row(r, existing_map)
        if existing_row:
            normalized = {
                "date": existing_row["date"],
                "rel_path": rel,  # Canonicalize to exact rel_path
                "tags": existing_row["tags"],
                "summary": existing_row["summary"],
            }
            rows.append(normalized)
            updated_map[rel] = normalized
            preserved += 1
            continue

        fpath = pool_dir / rel
        date_str = r["mtime"]
        tags_str = r["ext"].lstrip(".") or "doc"
        summary = r["stem"]
        if r["ext"] == ".md":
            md_date, md_tags, md_sum = extract_md_meta(fpath)
            if md_date:
                date_str = md_date
            if md_tags:
                tags_str = md_tags
            if md_sum:
                summary = md_sum
        elif r["is_cloud_pointer"]:
            tags_str = "gdoc"
            summary = f"{r['stem']}（云端原生文档）"
        elif r["ext"] == ".pdf":
            tags_str = "pdf"
            if "suspected_scanned_pdf" in r["flags"]:
                summary = f"{r['stem']} [扫描件→Notebook]"
            elif "oversized_pdf_gt5mb" in r["flags"] or "oversized_pdf_gt50p" in r["flags"]:
                summary = f"{r['stem']} [大PDF→Notebook]"

        new_row = {
            "date": date_str,
            "rel_path": rel,
            "tags": re.sub(r"[|\r\n]+", " ", tags_str),
            "summary": re.sub(r"[|\r\n]+", " ", summary),
        }
        rows.append(new_row)
        updated_map[rel] = new_row
        added += 1

    rows.sort(key=lambda item: (item["date"], item["rel_path"]), reverse=True)
    lines = [INDEX_HEADER.rstrip("\n")]
    for row in rows:
        lines.append(f"| {row['date']} | `{row['rel_path']}` | {row['tags']} | {row['summary']} |")
    content = "\n".join(lines) + "\n"

    wrote = False
    if not dry_run and pool_dir.is_dir():
        tmp_path = pool_dir / f"{INDEX_FILENAME}.tmp"
        tmp_path.write_text(content, encoding="utf-8")
        os.replace(tmp_path, index_path)
        wrote = True

    info = {
        "index_path": str(index_path),
        "total_entries": len(rows),
        "added": added,
        "preserved": preserved,
        "dry_run": dry_run,
        "wrote": wrote,
    }
    return info, updated_map


def format_human(result: Dict[str, Any]) -> str:
    lines = [
        f"## 知识库元数据扫描（阶段一防爆额 · 共 {result['total_scanned']} 份，有效候选 {result['active_count']} 份）"
    ]
    if result["empty_pool"]:
        lines.append("- ⚠️ **空库提示**：`02_个人知识池` 与 `03_思考与成品库` 暂无有效文档，可走冷启动兜底（凭说明书与口述出骨架并标 `[待补外部出处]`）。")
    if result["query"]:
        lines.append(f"- 检索关键词：`{result['query']}`")

    shown = result["candidates"]
    if shown:
        lines.append("")
        lines.append("| 区域 | 文件 | 大小 | 修改日期 | 路由 / 标记 |")
        lines.append("| :--- | :--- | :--- | :--- | :--- |")
        for r in shown:
            kb = f"{r['size_bytes'] / 1024:.1f}KB" if r["size_bytes"] < 1024 * 1024 else f"{r['size_bytes'] / (1024 * 1024):.1f}MB"
            tag = r["read_route"] + (f" ({', '.join(r['flags'])})" if r["flags"] else "")
            lines.append(f"| {r['bucket']} | `{r['rel_path']}` | {kb} | {r['mtime']} | {tag} |")

    if result.get("deduped_skipped"):
        lines.append(f"\n- 同源去重已自动跳过 {len(result['deduped_skipped'])} 份与 `.md` 同名的 `.gdoc`。")
    if result.get("index_sync"):
        sync = result["index_sync"]
        mode = "干跑预览" if sync["dry_run"] else "已原子写入"
        lines.append(
            f"- 索引同步（{mode}）：`{sync['index_path']}` 共 {sync['total_entries']} 条（新增 {sync['added']}，保留 {sync['preserved']}）。"
        )
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="google-private-cloud v1.3.2 Deterministic Vault Scanner")
    p.add_argument("--workspace", default=".", help="Path to 00_AI_工作台")
    p.add_argument("--query", default="", help="Optional space-separated keywords for candidate ranking")
    p.add_argument("--limit", type=int, default=15, help="Max candidate items to return")
    p.add_argument("--include-archives", action="store_true", help="Include 历史归档* files")
    p.add_argument("--include-visuals", action="store_true", help="Include 03_思考与成品库/visuals/")
    p.add_argument("--no-probe-pdf", action="store_true", help="Skip reading even <=5MB PDF headers (zero file open on streaming mounts)")
    p.add_argument("--sync-index", action="store_true", help="Incrementally & atomically update 02_个人知识池/_INDEX.md")
    p.add_argument("--dry-run", action="store_true", help="Preview --sync-index without writing")
    p.add_argument("--json", action="store_true", help="Output structured JSON")
    return p


def main(argv: Optional[List[str]] = None) -> int:
    ensure_utf8_stdio()
    args = build_parser().parse_args(argv)
    ws = Path(args.workspace).resolve()

    if PRIVACY_DIR in ws.parts or (ws.is_dir() and (ws / PRIVACY_DIR).exists()):
        msg = {
            "error": f"PRIVACY_VIOLATION: `{PRIVACY_DIR}` is visible or ancestor of `{ws}`. Refusing to scan.",
            "exit_code": 2,
        }
        print(json.dumps(msg, ensure_ascii=False) if args.json else msg["error"], file=sys.stderr)
        return 2

    if not ws.exists() or not ws.is_dir():
        msg = {"error": f"Workspace not found: {ws}", "exit_code": 1}
        print(json.dumps(msg, ensure_ascii=False) if args.json else msg["error"], file=sys.stderr)
        return 1

    pool_dir = ws / KNOWLEDGE_DIR
    output_dir = ws / OUTPUT_DIR
    probe_pdf = not args.no_probe_pdf

    pool_records = scan_bucket(pool_dir, KNOWLEDGE_DIR, args.include_archives, args.include_visuals, probe_pdf=probe_pdf)
    out_records = scan_bucket(output_dir, OUTPUT_DIR, args.include_archives, args.include_visuals, probe_pdf=probe_pdf)
    all_records = pool_records + out_records

    apply_same_source_dedupe(all_records)
    existing_index = load_existing_index(pool_dir / INDEX_FILENAME)

    index_sync_info = None
    effective_index = existing_index
    if args.sync_index:
        index_sync_info, effective_index = sync_index_file(
            pool_dir, pool_records, existing_index, dry_run=args.dry_run
        )

    # Attach summaries AFTER sync so `--sync-index --query` hits newly extracted summaries on first run
    attach_index_summaries(all_records, effective_index)

    sort_candidates(all_records, args.query)
    active = [r for r in all_records if not r["deduped_by_md"]]
    deduped = [r for r in all_records if r["deduped_by_md"]]

    result = {
        "schema_version": "1.3.2",
        "workspace": str(ws),
        "query": args.query,
        "total_scanned": len(all_records),
        "active_count": len(active),
        "empty_pool": len(active) == 0,
        "index_loaded_entries": len(effective_index),
        "candidates": active[: max(1, args.limit)],
        "deduped_skipped": [r["rel_path"] for r in deduped],
        "index_sync": index_sync_info,
    }

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(format_human(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
