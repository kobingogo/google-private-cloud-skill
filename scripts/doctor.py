#!/usr/bin/env python3
"""
google-private-cloud v1.3.2 — Workflow 0: One-Click Vault Doctor (doctor.py)

Zero-dependency (Python 3.8+ stdlib only) health & safety checker:
  1. Verifies skill installation layout (catches double-nested ZIP extraction).
  2. Enforces 3-state workspace isolation (hard exit 2 if 01_个人与家庭档案 is visible or ancestor).
  3. Inspects core 00_AI_工作台 skeleton, _INDEX.md coverage, _inbox_urls.md queue, and visuals/.
  4. Persists/reads heartbeat snooze state in 00_AI_工作台/.gpc_state.json (--snooze-days N).
  5. Checks 00_我的个人说明书 freshness and computes piggyback heartbeat tier:
     - 0..7 days  -> FRESH
     - 8..14 days -> HEARTBEAT_90S (gentle 90s prompt after outline delivery)
     - >14 days   -> RESCUE_30S (30s 1-fix rescue mode to kill broken-window churn)
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

PRIVACY_DIR = "01_个人与家庭档案"
WORKBENCH_DIR = "00_AI_工作台"
KNOWLEDGE_DIR = "02_个人知识池"
OUTPUT_DIR = "03_思考与成品库"
MANUAL_STEM = "00_我的个人说明书"
INDEX_FILENAME = "_INDEX.md"
INBOX_FILENAME = "_inbox_urls.md"
STATE_FILENAME = ".gpc_state.json"
VISUALS_DIRNAME = "visuals"

CLOUD_POINTER_EXTS = {".gdoc", ".gsheet", ".gslides", ".gdraw", ".gform"}
DATE_RE = re.compile(r"最后更新\s*[：:]\s*(\d{4}-\d{2}-\d{2})")
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def ensure_utf8_stdio() -> None:
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def parse_iso_date(raw: Optional[str]) -> Optional[dt.date]:
    if not raw:
        return None
    s = raw.strip()
    if not ISO_DATE_RE.match(s):
        return None
    try:
        return dt.date.fromisoformat(s)
    except ValueError:
        return None


def inspect_skill_layout(skill_dir: Optional[Path]) -> Dict[str, Any]:
    root = skill_dir.resolve() if skill_dir else Path(__file__).resolve().parent.parent
    skill_md = root / "SKILL.md"
    nested_candidates = list(root.glob("*/SKILL.md"))

    if skill_md.is_file():
        status = "GREEN"
        detail = f"Skill 入口结构正常：{skill_md}"
        nested_bug = False
    elif nested_candidates:
        status = "RED"
        detail = (
            f"检测到双层套壳目录（常见于 ZIP 直接解压）：{nested_candidates[0]}。"
            f"请把包含 SKILL.md 的内层目录提升为 google-private-cloud/。"
        )
        nested_bug = True
    else:
        status = "YELLOW"
        detail = f"未在 {root} 找到 SKILL.md（如在独立目录调用脚本可忽略）。"
        nested_bug = False

    return {
        "status": status,
        "skill_dir": str(root),
        "skill_md_exists": skill_md.is_file(),
        "nested_zip_bug": nested_bug,
        "detail": detail,
    }


def detect_workspace_state(workspace: Path) -> Tuple[str, Dict[str, Any]]:
    """
    Returns (state_code, info) where state_code is:
      - STATE_B_PRIVACY_VIOLATION (exit 2 hard stop)
      - STATE_A_STANDARD
      - STATE_C_UNMOUNTED_OR_OTHER
    """
    ws = workspace.resolve()

    # Check ancestor path parts first (catches 01_个人与家庭档案/子目录 even before iterdir)
    if PRIVACY_DIR in ws.parts:
        return (
            "STATE_B_PRIVACY_VIOLATION",
            {
                "status": "RED",
                "workspace": str(ws),
                "detail": (
                    f"【高危拦截】当前路径位于隐私冷归档目录 `{PRIVACY_DIR}` 内部！"
                    f"已硬拦截本地扫盘，请改用「打开文件夹」仅选中 `{WORKBENCH_DIR}`。"
                ),
                "privacy_exposed": True,
            },
        )

    if not ws.exists() or not ws.is_dir():
        return (
            "STATE_C_UNMOUNTED_OR_OTHER",
            {
                "status": "YELLOW",
                "workspace": str(ws),
                "detail": f"工作区路径不存在或不是目录：{ws}。可先确认桌面盘挂载或改走纯云端 API 模式。",
                "privacy_exposed": False,
            },
        )

    try:
        entries = {p.name for p in ws.iterdir()}
    except PermissionError as exc:
        return (
            "STATE_C_UNMOUNTED_OR_OTHER",
            {
                "status": "YELLOW",
                "workspace": str(ws),
                "detail": f"无法读取目录列表（权限不足）：{exc}",
                "privacy_exposed": False,
            },
        )

    if PRIVACY_DIR in entries:
        return (
            "STATE_B_PRIVACY_VIOLATION",
            {
                "status": "RED",
                "workspace": str(ws),
                "detail": (
                    f"【高危拦截】当前工作区暴露了隐私冷归档目录 `{PRIVACY_DIR}`"
                    f"（疑似误挂整个 My Drive 根目录）！已硬拦截本地扫盘，"
                    f"请改用「打开文件夹」仅选中 `{WORKBENCH_DIR}`。"
                ),
                "privacy_exposed": True,
            },
        )

    has_knowledge = (ws / KNOWLEDGE_DIR).is_dir()
    has_output = (ws / OUTPUT_DIR).is_dir()
    if has_knowledge or has_output:
        return (
            "STATE_A_STANDARD",
            {
                "status": "GREEN",
                "workspace": str(ws),
                "detail": f"工作区处于标准隔离态 A（仅挂载 `{ws.name}`，不可见 `{PRIVACY_DIR}`）。",
                "privacy_exposed": False,
            },
        )

    return (
        "STATE_C_UNMOUNTED_OR_OTHER",
        {
            "status": "YELLOW",
            "workspace": str(ws),
            "detail": (
                f"当前目录（{ws.name}）未发现 `{KNOWLEDGE_DIR}` 或 `{OUTPUT_DIR}`。"
                f"建议在桌面端打开 Google Drive 流式盘里的 `{WORKBENCH_DIR}`，"
                f"或在用户确认后降级为纯云端 Drive API 模式。"
            ),
            "privacy_exposed": False,
        },
    )


def load_vault_state(ws: Path) -> Dict[str, Any]:
    state_path = ws / STATE_FILENAME
    if not state_path.is_file():
        return {}
    try:
        data = json.loads(state_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def save_vault_state(ws: Path, state: Dict[str, Any]) -> None:
    state_path = ws / STATE_FILENAME
    tmp_path = ws / f"{STATE_FILENAME}.tmp"
    tmp_path.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp_path, state_path)


def find_manual_file(ws: Path) -> Tuple[Optional[Path], Optional[str]]:
    """Locate 00_我的个人说明书 (.md / .txt / .gdoc pointer) inside workspace."""
    candidates = [
        ws / f"{MANUAL_STEM}.md",
        ws / f"{MANUAL_STEM}.txt",
        ws / f"{MANUAL_STEM}.gdoc",
        ws / MANUAL_STEM,
    ]
    for c in candidates:
        if c.is_file():
            kind = "cloud_pointer" if c.suffix.lower() in CLOUD_POINTER_EXTS else "local_text"
            return c, kind
    return None, None


def extract_manual_date(manual_path: Optional[Path], kind: Optional[str]) -> Optional[dt.date]:
    if not manual_path or kind != "local_text":
        return None
    try:
        head = manual_path.read_text(encoding="utf-8", errors="ignore")[:2000]
    except OSError:
        return None
    m = DATE_RE.search(head)
    if not m:
        return None
    return parse_iso_date(m.group(1))


def compute_heartbeat(
    manual_date: Optional[dt.date],
    today: dt.date,
    snooze_until: Optional[dt.date] = None,
) -> Dict[str, Any]:
    if manual_date is None:
        return {
            "status": "YELLOW",
            "tier": "UNKNOWN",
            "stale_days": None,
            "manual_date": None,
            "snoozed": False,
            "snooze_until": snooze_until.isoformat() if snooze_until else None,
            "message": "未能从本地解析《个人说明书》更新日期（若为 .gdoc 云端指针，请先用 Docs 插件读取顶部 `最后更新` 并传 `--manual-date`）。",
        }

    stale_days = max(0, (today - manual_date).days)
    if snooze_until and today <= snooze_until:
        return {
            "status": "GREEN",
            "tier": "SNOOZED",
            "stale_days": stale_days,
            "manual_date": manual_date.isoformat(),
            "snoozed": True,
            "snooze_until": snooze_until.isoformat(),
            "message": f"顺风车蒸馏提醒静默中（至 {snooze_until.isoformat()}，说明书已 {stale_days} 天未更新）。",
        }

    if stale_days <= 7:
        return {
            "status": "GREEN",
            "tier": "FRESH",
            "stale_days": stale_days,
            "manual_date": manual_date.isoformat(),
            "snoozed": False,
            "message": f"说明书新鲜度正常（更新于 {manual_date.isoformat()}，距今 {stale_days} 天）。",
        }
    if stale_days <= 14:
        return {
            "status": "YELLOW",
            "tier": "HEARTBEAT_90S",
            "stale_days": stale_days,
            "manual_date": manual_date.isoformat(),
            "snoozed": False,
            "message": (
                f"顺风车心跳触发（说明书已 {stale_days} 天未更新）："
                f"在交付完本次大纲/脚本后轻声提示——「要不要顺手 90 秒做一下本周蒸馏？（回『跳过』则静默 7 天）」。"
            ),
        }
    return {
        "status": "ORANGE",
        "tier": "RESCUE_30S",
        "stale_days": stale_days,
        "manual_date": manual_date.isoformat(),
        "snoozed": False,
        "message": (
            f"超两周未复盘（已 {stale_days} 天）：自动降级为「30 秒极速救火版」——"
            f"只让用户回 1 句最近最痛的认知修正，立刻写入第 ③ 段并刷新日期，打破破窗弃坑。"
        ),
    }


def count_pending_inbox(inbox_path: Path) -> int:
    if not inbox_path.is_file():
        return 0
    try:
        text = inbox_path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return 0
    return sum(1 for line in text.splitlines() if re.match(r"^\s*-\s*\[\s\]\s+", line))


def count_pool_docs(pool_dir: Path) -> int:
    if not pool_dir.is_dir():
        return 0
    total = 0
    skip_dirs = {"assets", ".git", "__pycache__"}
    skip_files = {INDEX_FILENAME, INBOX_FILENAME, STATE_FILENAME, ".DS_Store", "desktop.ini", "Thumbs.db"}
    for root, dirs, files in os.walk(pool_dir):
        dirs[:] = [d for d in dirs if d not in skip_dirs and not d.startswith(".")]
        for name in files:
            if name in skip_files or name.startswith(".") or name.startswith("~$"):
                continue
            total += 1
    return total


def inspect_vault_health(
    ws: Path,
    state_code: str,
    manual_date_override: Optional[dt.date],
    today: dt.date,
    snooze_until: Optional[dt.date],
) -> Dict[str, Any]:
    if state_code != "STATE_A_STANDARD":
        hb = compute_heartbeat(manual_date_override, today, snooze_until)
        return {
            "manual_found": False,
            "manual_kind": None,
            "knowledge_pool_docs": 0,
            "index_exists": False,
            "index_recommended": False,
            "inbox_pending_count": 0,
            "visuals_dir_exists": False,
            "heartbeat": hb,
        }

    manual_path, manual_kind = find_manual_file(ws)
    detected_date = manual_date_override or extract_manual_date(manual_path, manual_kind)
    hb = compute_heartbeat(detected_date, today, snooze_until)

    pool_dir = ws / KNOWLEDGE_DIR
    out_dir = ws / OUTPUT_DIR
    pool_count = count_pool_docs(pool_dir)
    index_exists = (pool_dir / INDEX_FILENAME).is_file()
    inbox_pending = count_pending_inbox(pool_dir / INBOX_FILENAME)
    visuals_exists = (out_dir / VISUALS_DIRNAME).is_dir()

    return {
        "manual_found": manual_path is not None,
        "manual_path": str(manual_path) if manual_path else None,
        "manual_kind": manual_kind,
        "knowledge_pool_exists": pool_dir.is_dir(),
        "output_dir_exists": out_dir.is_dir(),
        "knowledge_pool_docs": pool_count,
        "index_exists": index_exists,
        "index_recommended": pool_count >= 25 and not index_exists,
        "inbox_pending_count": inbox_pending,
        "visuals_dir_exists": visuals_exists,
        "heartbeat": hb,
    }


def format_report(result: Dict[str, Any]) -> str:
    icons = {"GREEN": "🟢", "YELLOW": "🟡", "ORANGE": "🟠", "RED": "🔴"}
    ws_info = result["workspace"]
    sk_info = result["skill"]
    vh = result["vault"]
    hb = vh["heartbeat"]
    scan_script_abs = Path(__file__).resolve().parent / "scan_vault.py"

    lines = [
        f"## 私有云一键体检报告（{result['overall_status']}）",
        f"- {icons.get(sk_info['status'], '⚪')} **Skill 目录**：{sk_info['detail']}",
        f"- {icons.get(ws_info['status'], '⚪')} **工作区隔离（{result['workspace_state']}）**：{ws_info['detail']}",
    ]

    if result["workspace_state"] == "STATE_A_STANDARD":
        manual_badge = "🟢" if vh["manual_found"] else "🟡"
        manual_desc = (
            f"已就绪（{vh['manual_kind']}）" if vh["manual_found"] else "未检测到 00_我的个人说明书（请跑工作流 1 初始化）"
        )
        lines.append(f"- {manual_badge} **个人说明书**：{manual_desc}")
        lines.append(f"- {icons.get(hb['status'], '⚪')} **记忆新鲜度 / 心跳**：{hb['message']}")

        idx_badge = "🟢" if vh["index_exists"] else ("🟡" if vh["index_recommended"] else "⚪")
        idx_desc = (
            f"已启用 `{INDEX_FILENAME}`（当前知识池 {vh['knowledge_pool_docs']} 份文档）"
            if vh["index_exists"]
            else (
                f"当前知识池已有 {vh['knowledge_pool_docs']} 份文档，建议运行 `python3 \"{scan_script_abs}\" --workspace . --sync-index` 建立增量索引"
                if vh["index_recommended"]
                else f"当前知识池 {vh['knowledge_pool_docs']} 份文档（尚未建 `{INDEX_FILENAME}`，可按需运行 `--sync-index`）"
            )
        )
        lines.append(f"- {idx_badge} **大库索引**：{idx_desc}")

        if vh["inbox_pending_count"] > 0:
            lines.append(
                f"- 🟡 **待抓队列**：`{INBOX_FILENAME}` 有 **{vh['inbox_pending_count']}** 条待抓链接，可触发工作流 4B 批抓进池。"
            )
        else:
            lines.append(f"- 🟢 **待抓队列**：`{INBOX_FILENAME}` 无积压。")

        vis_desc = "已建立 `03_思考与成品库/visuals/` 视觉专属目录" if vh["visuals_dir_exists"] else "尚未建立 `03_思考与成品库/visuals/`（下次跑工作流 3 自动落盘）"
        lines.append(f"- {'🟢' if vh['visuals_dir_exists'] else '⚪'} **视觉目录**：{vis_desc}")

    return "\n".join(lines)


def run_doctor(args: argparse.Namespace) -> Tuple[int, Dict[str, Any]]:
    today = parse_iso_date(args.today) or dt.date.today()
    manual_date_override = parse_iso_date(args.manual_date)

    workspace = Path(args.workspace).resolve()
    skill_dir = Path(args.skill_dir) if args.skill_dir else None

    skill_info = inspect_skill_layout(skill_dir)
    state_code, ws_info = detect_workspace_state(workspace)

    # Persistent snooze state in 00_AI_工作台/.gpc_state.json (only in STATE_A_STANDARD)
    persisted_snooze: Optional[dt.date] = None
    if state_code == "STATE_A_STANDARD":
        state_obj = load_vault_state(workspace)
        if args.snooze_days and args.snooze_days > 0:
            new_until = today + dt.timedelta(days=args.snooze_days)
            state_obj["snooze_until"] = new_until.isoformat()
            state_obj["updated_at"] = today.isoformat()
            save_vault_state(workspace, state_obj)
            persisted_snooze = new_until
        elif args.clear_snooze:
            if "snooze_until" in state_obj:
                del state_obj["snooze_until"]
                state_obj["updated_at"] = today.isoformat()
                save_vault_state(workspace, state_obj)
        else:
            persisted_snooze = parse_iso_date(state_obj.get("snooze_until"))

    snooze_until = parse_iso_date(args.snooze_until) or persisted_snooze
    vault_info = inspect_vault_health(workspace, state_code, manual_date_override, today, snooze_until)

    if state_code == "STATE_B_PRIVACY_VIOLATION":
        overall = "RED_BLOCKED"
        exit_code = 2
    elif skill_info["nested_zip_bug"]:
        overall = "RED_INSTALL_ERROR"
        exit_code = 1
    elif (
        state_code == "STATE_C_UNMOUNTED_OR_OTHER"
        or not vault_info["manual_found"]
        or vault_info["heartbeat"]["tier"] in {"HEARTBEAT_90S", "RESCUE_30S", "UNKNOWN"}
        or vault_info["index_recommended"]
    ):
        overall = "YELLOW_ACTION_SUGGESTED"
        exit_code = 0
    else:
        overall = "GREEN_HEALTHY"
        exit_code = 0

    result = {
        "schema_version": "1.3.2",
        "overall_status": overall,
        "exit_code": exit_code,
        "workspace_state": state_code,
        "skill": skill_info,
        "workspace": ws_info,
        "vault": vault_info,
    }
    return exit_code, result


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="google-private-cloud v1.3.2 One-Click Doctor")
    p.add_argument("--workspace", default=".", help="Path to current workspace (should be 00_AI_工作台)")
    p.add_argument("--skill-dir", default="", help="Optional path to installed skill directory")
    p.add_argument("--manual-date", default="", help="Override manual last-updated date (YYYY-MM-DD, e.g. from cloud Docs)")
    p.add_argument("--snooze-until", default="", help="Override heartbeat snooze date (YYYY-MM-DD)")
    p.add_argument("--snooze-days", type=int, default=0, help="Persist heartbeat snooze for N days into .gpc_state.json")
    p.add_argument("--clear-snooze", action="store_true", help="Clear persisted heartbeat snooze in .gpc_state.json")
    p.add_argument("--today", default="", help="Override current date for deterministic testing (YYYY-MM-DD)")
    p.add_argument("--json", action="store_true", help="Output structured JSON")
    return p


def main(argv: Optional[List[str]] = None) -> int:
    ensure_utf8_stdio()
    args = build_parser().parse_args(argv)
    exit_code, result = run_doctor(args)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(format_report(result))
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
