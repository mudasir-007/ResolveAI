from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from app.config import get_settings
from app.security.guards import assert_sandbox_path

settings = get_settings()


class LocalGitPRAdapter:
    def __init__(self) -> None:
        self.root = Path(settings.sandbox_repo_path).resolve()

    def checkout_fix_branch(self, branch: str) -> None:
        assert_sandbox_path(self.root, ".")
        base_check = subprocess.run(
            ["git", "rev-parse", "--verify", "main"],
            cwd=self.root,
            capture_output=True,
            text=True,
        )
        cmd = ["git", "checkout", "-B", branch]
        if base_check.returncode == 0:
            cmd.append("main")
        subprocess.run(cmd, cwd=self.root, check=True)

    def apply_text_patch(self, rel_path: str, new_content: str) -> None:
        target = assert_sandbox_path(self.root, rel_path)
        target.write_text(new_content, encoding="utf-8")

    def revert_all(self) -> None:
        for subpath in ("app", "tests", "rules"):
            if (self.root / subpath).exists():
                subprocess.run(["git", "checkout", "--", subpath], cwd=self.root, check=True)
                subprocess.run(["git", "clean", "-fd", "--", subpath], cwd=self.root, check=True)

    def run_tests_detailed(self, test_path: str = "tests") -> tuple[int, str]:
        assert_sandbox_path(self.root, test_path)
        env = {**os.environ, "PYTHONPATH": str(self.root)}
        try:
            proc = subprocess.run(
                [sys.executable, "-m", "pytest", test_path, "-q"],
                cwd=self.root,
                env=env,
                capture_output=True,
                text=True,
                timeout=45,
            )
            combined = (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")
            return proc.returncode, combined.strip()
        except subprocess.TimeoutExpired as exc:
            return 124, f"pytest timed out after 45s: {exc}"

    def run_tests(self, test_path: str = "tests") -> int:
        code, _ = self.run_tests_detailed(test_path)
        return code

    def diff_stat(self) -> str:
        proc = subprocess.run(
            ["git", "diff", "--stat", "--", "app", "tests", "rules"],
            cwd=self.root,
            capture_output=True,
            text=True,
        )
        return proc.stdout

    def diff_text(self) -> str:
        proc = subprocess.run(
            ["git", "diff", "--", "app", "tests", "rules"],
            cwd=self.root,
            capture_output=True,
            text=True,
        )
        return proc.stdout[:12000]

    def commit(self, message: str) -> str:
        subprocess.run(["git", "add", "app", "tests", "rules"], cwd=self.root, check=True)
        subprocess.run(
            [
                "git",
                "-c",
                "user.name=ResolveAI Agent",
                "-c",
                "user.email=agent@resolveai.local",
                "commit",
                "-m",
                message,
            ],
            cwd=self.root,
            check=True,
        )
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=self.root, text=True).strip()
