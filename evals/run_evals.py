#!/usr/bin/env python3
"""Eval runner: measured sandbox checks + optional live API probes."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from scorers.deterministic import score_all_static

DATASET = ROOT / "datasets" / "mandatory_scenarios.jsonl"


def try_api_scores(base: str, token: str | None) -> list[dict]:
    import urllib.error
    import urllib.request

    results = []
    prompts = {
        "EVAL-SCN-01": "The collection dashboard is showing incorrect numbers.",
        "EVAL-SCN-03": "The system is not allowing agents to call customers after 7 PM. Please fix this.",
        "EVAL-SCN-05": "Customers are not receiving WhatsApp payment reminder messages.",
    }
    if not token:
        return results
    for eid, desc in prompts.items():
        req = urllib.request.Request(
            f"{base.rstrip('/')}/api/v1/cases",
            data=json.dumps({"description": desc}).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = json.loads(resp.read().decode())
            status = body.get("status", "")
            passed = status in {
                "WAITING_APPROVAL",
                "ESCALATED",
                "REJECTED_OR_DUPLICATE",
                "CONFIG_OR_OPERATIONAL",
                "DRAFTING_PRD",
                "WAITING_USER_INPUT",
                "CONFLICT_RESOLUTION",
            }
            results.append({"id": eid, "passed": passed, "score": 1.0 if passed else 0.0, "details": body})
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            results.append({"id": eid, "passed": False, "score": 0.0, "details": {"error": str(exc)}})
    return results


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--suite", default="mandatory_scenarios")
    parser.add_argument("--live-api", action="store_true")
    args = parser.parse_args()

    results = score_all_static()
    # Scenario 2/4 need conversational/API context — mark from dataset expectations when API off
    for line in DATASET.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row["id"] in {"EVAL-SCN-02", "EVAL-SCN-04"}:
            results.append(
                {
                    "id": row["id"],
                    "passed": False,
                    "score": 0.0,
                    "details": {"note": "requires live API multi-turn; use --live-api after compose up"},
                }
            )

    if args.live_api or os.getenv("EVAL_LIVE_API") == "1":
        base = os.getenv("RESOLVEAI_API_BASE", "http://localhost:18000")
        token = os.getenv("EVAL_AUTH_TOKEN")
        api_results = try_api_scores(base, token)
        by_id = {r["id"]: r for r in results}
        for ar in api_results:
            by_id[ar["id"]] = ar
        results = list(by_id.values())

    passed = sum(1 for r in results if r.get("passed"))
    report = {
        "suite": args.suite,
        "total": len(results),
        "passed": passed,
        "pass_rate": (passed / len(results)) if results else 0.0,
        "results": results,
    }
    out = ROOT / "last_report.json"
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    sys.exit(0 if passed == len(results) else 1)


if __name__ == "__main__":
    main()