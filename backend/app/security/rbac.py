from fastapi import HTTPException, status

from app.db.models import User


def require_roles(user: User, allowed: set[str]) -> None:
    if user.role not in allowed and user.role != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role {user.role} not permitted; need one of {sorted(allowed)}",
        )