import pytest

from app.security.guards import assert_sandbox_path, assert_select_only_sql


def test_select_only_guard():
    assert_select_only_sql("SELECT 1")
    with pytest.raises(PermissionError):
        assert_select_only_sql("DELETE FROM x")


def test_path_guard(tmp_path):
    root = tmp_path / "sandbox"
    root.mkdir()
    (root / "app").mkdir()
    p = assert_sandbox_path(root, "app/x.py")
    assert p.name == "x.py"
    with pytest.raises(PermissionError):
        assert_sandbox_path(root, "../etc/passwd")