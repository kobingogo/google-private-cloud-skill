from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import List, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"


def run_py(script_name: str, args: List[str], stdin_text: Optional[str] = None) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPTS_DIR / script_name), *args],
        input=stdin_text,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )


VALID_MANUAL = """最后更新：2026-12-10
长期红线：严禁 AI 主动扫描 01_个人与家庭档案

① 固定画像与禁用词
定位：AI 自媒体创作者 + 工程实践者。
口吻：亲和力、活人感。
禁用词：排比、不是而是、反问。

② 当下 3 件关键事
1. 运营 X 账号从 2300 涨粉到 10000。
2. 迭代开源 google-private-cloud Skill。
3. 跑通日常 AI 视频脚本流水线。

③ 近 7 天核心结论与有效规律
- 【认知修正：纯文字规则足够 → 高频硬门禁必须抽成零依赖确定性脚本】
- 带真实案例与反常识切口的长文收藏率最高。
"""


class TestDoctorScript(unittest.TestCase):
    def test_state_b_privacy_violation_root_and_nested_subdir_exit_2(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            priv_sub = root / "01_个人与家庭档案" / "税务凭证"
            priv_sub.mkdir(parents=True)
            (root / "00_AI_工作台").mkdir()

            r_root = run_py("doctor.py", ["--workspace", str(root), "--skill-dir", str(REPO_ROOT), "--json"])
            self.assertEqual(r_root.returncode, 2)
            self.assertEqual(json.loads(r_root.stdout)["workspace_state"], "STATE_B_PRIVACY_VIOLATION")

            # Deep nested subdirectory inside 01_个人与家庭档案 MUST also exit 2
            r_sub = run_py("doctor.py", ["--workspace", str(priv_sub), "--skill-dir", str(REPO_ROOT), "--json"])
            self.assertEqual(r_sub.returncode, 2)
            self.assertEqual(json.loads(r_sub.stdout)["workspace_state"], "STATE_B_PRIVACY_VIOLATION")

    def test_state_a_heartbeat_tiers_and_persistent_snooze(self):
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp) / "00_AI_工作台"
            (ws / "02_个人知识池").mkdir(parents=True)
            (ws / "03_思考与成品库" / "visuals").mkdir(parents=True)
            (ws / "00_我的个人说明书.md").write_text(VALID_MANUAL, encoding="utf-8")
            (ws / "02_个人知识池" / "_inbox_urls.md").write_text(
                "- [ ] 2026-12-10 | [小红书] 测试 | https://xhslink.com/a\n- [x] done\n",
                encoding="utf-8",
            )

            # 1. FRESH (1 day)
            r1 = run_py("doctor.py", ["--workspace", str(ws), "--skill-dir", str(REPO_ROOT), "--today", "2026-12-11", "--json"])
            self.assertEqual(r1.returncode, 0)
            d1 = json.loads(r1.stdout)
            self.assertEqual(d1["overall_status"], "GREEN_HEALTHY")
            self.assertEqual(d1["vault"]["heartbeat"]["tier"], "FRESH")
            self.assertEqual(d1["vault"]["inbox_pending_count"], 1)

            # 2. HEARTBEAT_90S (10 days)
            r2 = run_py("doctor.py", ["--workspace", str(ws), "--skill-dir", str(REPO_ROOT), "--today", "2026-12-20", "--json"])
            self.assertEqual(json.loads(r2.stdout)["vault"]["heartbeat"]["tier"], "HEARTBEAT_90S")

            # 3. Persist snooze via --snooze-days 7 into .gpc_state.json -> next session remembers SNOOZED!
            r_sn = run_py(
                "doctor.py",
                ["--workspace", str(ws), "--skill-dir", str(REPO_ROOT), "--today", "2026-12-20", "--snooze-days", "7", "--json"],
            )
            self.assertEqual(json.loads(r_sn.stdout)["vault"]["heartbeat"]["tier"], "SNOOZED")
            self.assertTrue((ws / ".gpc_state.json").is_file())

            # Next session (without passing --snooze-until) on 2026-12-24 stays SNOOZED
            r_next = run_py("doctor.py", ["--workspace", str(ws), "--skill-dir", str(REPO_ROOT), "--today", "2026-12-24", "--json"])
            self.assertEqual(json.loads(r_next.stdout)["vault"]["heartbeat"]["tier"], "SNOOZED")

            # After snooze expires (2026-12-28, >14 days) -> RESCUE_30S
            r3 = run_py("doctor.py", ["--workspace", str(ws), "--skill-dir", str(REPO_ROOT), "--today", "2026-12-28", "--json"])
            self.assertEqual(json.loads(r3.stdout)["vault"]["heartbeat"]["tier"], "RESCUE_30S")

    def test_missing_manual_reports_yellow_not_green(self):
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp) / "00_AI_工作台"
            (ws / "02_个人知识池").mkdir(parents=True)
            res = run_py("doctor.py", ["--workspace", str(ws), "--skill-dir", str(REPO_ROOT), "--json"])
            self.assertEqual(res.returncode, 0)
            self.assertEqual(json.loads(res.stdout)["overall_status"], "YELLOW_ACTION_SUGGESTED")

    def test_nested_zip_detection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            nested = root / "google-private-cloud-skill-main"
            nested.mkdir()
            (nested / "SKILL.md").write_text("name: google-private-cloud\n", encoding="utf-8")
            ws = root / "00_AI_工作台"
            (ws / "02_个人知识池").mkdir(parents=True)
            res = run_py("doctor.py", ["--workspace", str(ws), "--skill-dir", str(root), "--json"])
            self.assertEqual(res.returncode, 1)
            self.assertTrue(json.loads(res.stdout)["skill"]["nested_zip_bug"])


class TestScanVaultScript(unittest.TestCase):
    def test_privacy_block_root_and_subdir_exit_2(self):
        with tempfile.TemporaryDirectory() as tmp:
            priv_sub = Path(tmp) / "01_个人与家庭档案" / "护照"
            priv_sub.mkdir(parents=True)
            self.assertEqual(run_py("scan_vault.py", ["--workspace", str(Path(tmp)), "--json"]).returncode, 2)
            self.assertEqual(run_py("scan_vault.py", ["--workspace", str(priv_sub), "--json"]).returncode, 2)

    def test_scan_dedupe_oversized_pdf_shortcircuit_and_sync_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp) / "00_AI_工作台"
            pool = ws / "02_个人知识池"
            out = ws / "03_思考与成品库"
            (pool / "markdown").mkdir(parents=True)
            (out / "visuals").mkdir(parents=True)

            # Same-source .md and .gdoc -> .gdoc should be deduped
            (pool / "markdown" / "2026-12-X长文-私有云实战.md").write_text(
                "---\ntitle: 独特关键词飞轮复盘\nsaved_date: 2026-12-10\ntags: [clipper, x-article]\n---\n# 独特关键词飞轮复盘\n",
                encoding="utf-8",
            )
            (pool / "2026-12-X长文-私有云实战.gdoc").write_text('{"doc_id":"abc"}', encoding="utf-8")

            # Standalone .gdoc with pre-existing suffix-free index entry -> must preserve summary!
            (pool / "2026-12-独立笔记.gdoc").write_text('{"doc_id":"def"}', encoding="utf-8")
            (pool / "_INDEX.md").write_text(
                "| 日期 | 相对路径 | 类型 / 标签 | 核心摘要 |\n| :--- | :--- | :--- | :--- |\n"
                "| 2026-12-09 | `2026-12-独立笔记` | gdoc | 旧版无后缀手工摘要 |\n",
                encoding="utf-8",
            )

            # Suspected scanned PDF (small <=5MB)
            (pool / "2026-12-扫描研报.pdf").write_bytes(
                b"%PDF-1.4\n1 0 obj << /Type /Page >> /Subtype /Image endobj\n%%EOF"
            )

            # Oversized PDF (>5MB): must short-circuit with probed=False (never open/hydrate on DriveFS!)
            (pool / "2026-12-超大白皮书.pdf").write_bytes(b"%PDF-1.4\n" + b"0" * (5 * 1024 * 1024 + 64))

            # Visual file & archive skipped by default
            (out / "visuals" / "2026-12-10-arch.html").write_text("<html></html>", encoding="utf-8")
            (out / "历史归档_2026_Q4.gdoc").write_text("{}", encoding="utf-8")

            # Sync index + query newly extracted summary on the SAME run
            res = run_py("scan_vault.py", ["--workspace", str(ws), "--sync-index", "--query", "独特关键词飞轮", "--json"])
            self.assertEqual(res.returncode, 0, res.stderr)
            data = json.loads(res.stdout)

            cand_by_rel = {c["rel_path"]: c for c in data["candidates"]}
            # First-run --sync-index + --query must immediately score the newly indexed summary
            self.assertGreater(cand_by_rel["markdown/2026-12-X长文-私有云实战.md"]["score"], 0)
            # Oversized PDF short-circuited without opening
            self.assertFalse(cand_by_rel["2026-12-超大白皮书.pdf"]["pdf_meta"]["probed"])
            self.assertIn("oversized_pdf_gt5mb", cand_by_rel["2026-12-超大白皮书.pdf"]["flags"])
            # Scanned small PDF detected
            self.assertIn("suspected_scanned_pdf", cand_by_rel["2026-12-扫描研报.pdf"]["flags"])
            # Legacy suffix-free .gdoc index summary preserved and canonicalized!
            self.assertEqual(cand_by_rel["2026-12-独立笔记.gdoc"]["summary"], "旧版无后缀手工摘要")
            self.assertIn("`2026-12-独立笔记.gdoc`", (pool / "_INDEX.md").read_text(encoding="utf-8"))


class TestLintManualScript(unittest.TestCase):
    def test_valid_manual_and_trailing_period_banned_word_detection(self):
        # Clean valid manual passes
        res = run_py("lint_manual.py", ["--stdin", "--today", "2026-12-11", "--json"], stdin_text=VALID_MANUAL)
        self.assertEqual(res.returncode, 0)
        data = json.loads(res.stdout)
        self.assertTrue(data["ok"])
        self.assertIn("反问", data["banned_words_checked"])  # trailing '。' stripped!

        # Using trailing-period declared banned word "反问" in body MUST fail!
        used_banned = VALID_MANUAL + "\n这里不小心用了一个反问句式。\n"
        res_bad = run_py("lint_manual.py", ["--stdin", "--json"], stdin_text=used_banned)
        self.assertEqual(res_bad.returncode, 1)
        self.assertTrue(any(h["word"] == "反问" for h in json.loads(res_bad.stdout)["banned_hits"]))

    def test_multiline_banned_list_does_not_self_trigger(self):
        multiline = """最后更新：2026-12-10
长期红线：严禁 AI 主动扫描 01_个人与家庭档案

① 固定画像与禁用词
定位：AI 创作者。
- 禁用词：
  - 颠覆认知
  - 全网首发
  - 干货满满

② 当下 3 件关键事
1. 做好内容沉淀。

③ 近 7 天核心结论与有效规律
- 少即是多。
"""
        res = run_py("lint_manual.py", ["--stdin", "--json"], stdin_text=multiline)
        self.assertEqual(res.returncode, 0, res.stdout)
        data = json.loads(res.stdout)
        self.assertTrue(data["ok"])
        self.assertIn("干货满满", data["banned_words_checked"])

    def test_dynamic_max_chars_and_invalid_today(self):
        medium = VALID_MANUAL + ("\n" + "测试字数预算动态联动" * 170)  # ~1850 chars
        # Fails at default 1500
        self.assertEqual(run_py("lint_manual.py", ["--stdin", "--json"], stdin_text=medium).returncode, 1)
        # Passes when --max-chars 2000 (soft_limit dynamically becomes 2200)
        res_2000 = run_py("lint_manual.py", ["--stdin", "--max-chars", "2000", "--json"], stdin_text=medium)
        self.assertEqual(res_2000.returncode, 0, res_2000.stdout)

        # Invalid --today returns clean exit 1 instead of traceback
        res_bad_date = run_py("lint_manual.py", ["--stdin", "--today", "2026-99-99", "--json"], stdin_text=VALID_MANUAL)
        self.assertEqual(res_bad_date.returncode, 1)
        self.assertIn("Invalid --today", res_bad_date.stderr)

    def test_misplaced_correction_and_emoji_warning(self):
        bad_manual = (
            "【认知修正：放错首行 → 必须报错】\n"
            + VALID_MANUAL
            + "\n这一段不小心用了 99%的人不知道 的词，还带了个 🚀 Emoji。\n"
        )
        res = run_py("lint_manual.py", ["--stdin", "--json"], stdin_text=bad_manual)
        self.assertEqual(res.returncode, 1)
        data = json.loads(res.stdout)
        self.assertIn("第 ③ 段之前", "\n".join(data["errors"]))
        self.assertGreater(data["surrogate_pair_count"], 0)


class TestPlanRenameScript(unittest.TestCase):
    def test_strips_duplicate_date_sanitizes_malicious_topic_and_applies_plan_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp) / "00_AI_工作台"
            pool = ws / "02_个人知识池"
            pool.mkdir(parents=True)

            (pool / "2026-12-已规范.md").write_text("ok", encoding="utf-8")
            (pool / "_INDEX.md").write_text("idx", encoding="utf-8")
            (pool / "_inbox_urls.md").write_text("inbox", encoding="utf-8")
            (pool / "20260301_AI_Agent_报告.pdf").write_bytes(b"%PDF")
            (pool / "我的云端草稿.gdoc").write_text('{"doc_id":"1"}', encoding="utf-8")

            # Malicious --topic with path traversal MUST be sanitized safely inside pool
            res_dry = run_py("plan_rename.py", ["--workspace", str(ws), "--topic", "../../evil", "--json"])
            self.assertEqual(res_dry.returncode, 0, res_dry.stderr)
            d_dry = json.loads(res_dry.stdout)
            by_orig = {p["original"]: p for p in d_dry["plans"]}
            suggested_pdf = by_orig["20260301_AI_Agent_报告.pdf"]["suggested"]
            self.assertNotIn("..", suggested_pdf)
            self.assertNotIn("/", suggested_pdf)
            # Redundant 20260301 stripped cleanly
            self.assertTrue(suggested_pdf.startswith("2026-03-"))
            self.assertNotIn("20260301", suggested_pdf)
            # Cloud pointer has no .gdoc suffix
            self.assertFalse(by_orig["我的云端草稿.gdoc"]["suggested"].endswith(".gdoc"))

            # Execute custom semantic mapping via --plan-json
            plan_file = Path(tmp) / "custom_plan.json"
            plan_file.write_text(
                json.dumps(
                    [
                        {"original": "20260301_AI_Agent_报告.pdf", "suggested": "2026-03-AI-Agent深度报告.pdf", "kind": "local_file"},
                        {"original": "我的云端草稿.gdoc", "suggested": "2026-03-AI-我的云端草稿", "kind": "cloud_pointer"},
                    ],
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            res_apply = run_py(
                "plan_rename.py",
                ["--workspace", str(ws), "--plan-json", str(plan_file), "--apply", "--json"],
            )
            self.assertEqual(res_apply.returncode, 0, res_apply.stderr)
            self.assertTrue((pool / "2026-03-AI-Agent深度报告.pdf").is_file())
            self.assertTrue((pool / "我的云端草稿.gdoc").is_file())  # NEVER locally moved!


if __name__ == "__main__":
    unittest.main()
