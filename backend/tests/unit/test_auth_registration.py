"""Unit tests for Reporter self-registration and Admin-only staff creation."""

import uuid

import pytest
from fastapi import HTTPException

from app.api.extra_routes import CreateStaffUserRequest, create_staff_user, list_users
from app.api.routes import RegisterReporterRequest, register_reporter
from app.db.models import User


class _FakeDB:
    def __init__(self, existing_user: User | None = None) -> None:
        self.existing_user = existing_user
        self.added: list[object] = []
        self.committed = False

    async def scalar(self, _stmt):
        return self.existing_user

    def add(self, obj: object) -> None:
        if getattr(obj, "id", None) is None and isinstance(obj, User):
            obj.id = uuid.uuid4()
        self.added.append(obj)

    async def flush(self) -> None:
        return None

    async def commit(self) -> None:
        self.committed = True


def _make_user(role: str, email: str = "u@resolveai.local") -> User:
    return User(id=uuid.uuid4(), email=email, full_name=role, password_hash="hash", role=role, is_active=True)


@pytest.mark.asyncio
async def test_register_reporter_forces_reporter_role() -> None:
    db = _FakeDB()
    res = await register_reporter(
        RegisterReporterRequest(email="Alice@Example.com", password="secret123", full_name="Alice"),
        db=db,
    )
    assert "access_token" in res
    created_users = [obj for obj in db.added if isinstance(obj, User)]
    assert len(created_users) == 1
    assert created_users[0].email == "alice@example.com"
    assert created_users[0].role == "REPORTER"
    assert db.committed is True


@pytest.mark.asyncio
async def test_register_reporter_rejects_duplicate_email() -> None:
    existing = _make_user("REPORTER", "alice@example.com")
    db = _FakeDB(existing_user=existing)
    with pytest.raises(HTTPException) as exc:
        await register_reporter(
            RegisterReporterRequest(email="alice@example.com", password="secret123", full_name="Alice"),
            db=db,
        )
    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_admin_can_create_pm_and_engineer_but_not_second_admin() -> None:
    admin = _make_user("ADMIN", "admin@resolveai.local")
    db = _FakeDB()
    created = await create_staff_user(
        CreateStaffUserRequest(
            email="eng2@resolveai.local",
            full_name="Second Engineer",
            password="password123",
            role="ENGINEER",
        ),
        user=admin,
        db=db,
    )
    assert created["role"] == "ENGINEER"
    assert created["email"] == "eng2@resolveai.local"

    with pytest.raises(HTTPException) as exc_admin:
        await create_staff_user(
            CreateStaffUserRequest(
                email="admin2@resolveai.local",
                full_name="Second Admin",
                password="password123",
                role="ADMIN",
            ),
            user=admin,
            db=db,
        )
    assert exc_admin.value.status_code == 403


@pytest.mark.asyncio
async def test_non_admin_cannot_create_or_list_staff_users() -> None:
    for role in ("REPORTER", "ENGINEER", "PRODUCT_MANAGER"):
        actor = _make_user(role)
        db = _FakeDB()
        with pytest.raises(HTTPException) as exc_create:
            await create_staff_user(
                CreateStaffUserRequest(
                    email="pm2@resolveai.local",
                    full_name="PM Two",
                    password="password123",
                    role="PRODUCT_MANAGER",
                ),
                user=actor,
                db=db,
            )
        assert exc_create.value.status_code == 403

        with pytest.raises(HTTPException) as exc_list:
            await list_users(user=actor, db=db)
        assert exc_list.value.status_code == 403
