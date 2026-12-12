import re
from pathlib import Path

_FORBIDDEN_SQL = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE)\b", re.I
)


def assert_sandbox_path(repo_root: Path, rel_path: str) -> Path:
    root = repo_root.resolve()
    target = (root / rel_path).resolve()
    if not str(target).startswith(str(root)):
        raise PermissionError("path traversal blocked")
    return target


def assert_select_only_sql(sql: str) -> None:
    if _FORBIDDEN_SQL.search(sql):
        raise PermissionError("only SELECT queries allowed for sandbox_ro")
    if not sql.strip().lower().startswith("select"):
        raise PermissionError("only SELECT queries allowed for sandbox_ro")