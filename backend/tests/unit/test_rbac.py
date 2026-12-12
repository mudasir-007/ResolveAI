import pytest
from fastapi import HTTPException

from types import SimpleNamespace

from app.security.rbac import require_roles


def test_rbac_denies_reporter():
    user = SimpleNamespace(role="REPORTER")
    with pytest.raises(HTTPException) as exc:
        require_roles(user, {"ENGINEER"})
    assert exc.value.status_code == 403