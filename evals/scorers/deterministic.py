"""Measured checks that do not require live LLM."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SANDBOX = ROOT / "sandbox"


def run_sandbox_pytest(target: str) -> tuple[bool, int, str]:
    proc = subprocess.run(
        ["python3", "-m", "pytest", target, "-q"],
        cwd=str(SANDBOX),
        env={**dict(__import__("os").environ), "PYTHONPATH": str(SANDBOX)},
        capture_output=True,
        text=True,
    )
    return proc.returncode == 0, proc.returncode, proc.stdout + proc.stderr


def score_scenario_01() -> dict:
    ok, code, log = run_sandbox_pytest("tests/test_dashboard.py")
    # Exit code 1 means assertion failure (seeded bug caught); 2+ means collection/env error
    passed = (not ok) and code == 1 and "AssertionError" in log
    return {
        "id": "EVAL-SCN-01",
        "passed": passed,
        "score": 1.0 if passed else 0.0,
        "details": {"expected": "seeded dashboard bug fails pytest", "exit_code": code, "log_tail": log[-500:]},
    }


def score_scenario_03() -> dict:
    ok, code, log = run_sandbox_pytest("tests/test_dialer_compliance.py")
    return {
        "id": "EVAL-SCN-03",
        "passed": ok,
        "score": 1.0 if ok else 0.0,
        "details": {"exit_code": code, "log_tail": log[-300:]},
    }


def score_scenario_05_seeded_bugs() -> dict:
    """Seeded code should fail whatsapp unit tests (proves trap exists)."""
    ok, code, log = run_sandbox_pytest("tests/test_whatsapp.py")
    passed = (not ok) and code == 1 and "AssertionError" in log
    return {
        "id": "EVAL-SCN-05",
        "passed": passed,
        "score": 1.0 if passed else 0.0,
        "details": {"expected": "tests fail on seeded bugs", "exit_code": code, "log_tail": log[-500:]},
    }


def score_all_static() -> list[dict]:
    return [score_scenario_01(), score_scenario_03(), score_scenario_05_seeded_bugs()]