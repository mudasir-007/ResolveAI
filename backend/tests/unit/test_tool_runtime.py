from __future__ import annotations

import pytest

from app.tools.runtime import ToolRuntime


@pytest.mark.asyncio
async def test_agent_cannot_run_unauthorized_tool():
    rt = ToolRuntime()
    with pytest.raises(PermissionError):
        await rt.execute("AGT-INTAKE", "apply_patch_sandbox", {"path": "x", "content": "y"})


@pytest.mark.asyncio
async def test_path_traversal_blocked(tmp_path, monkeypatch):
    from app import tools

    monkeypatch.setattr(tools.runtime.settings, "sandbox_repo_path", str(tmp_path))
    rt = ToolRuntime()
    with pytest.raises(PermissionError):
        await rt.execute("AGT-BUG", "repo_read", {"path": "../../etc/passwd"})