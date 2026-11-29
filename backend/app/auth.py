
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException
from fastapi.security import (
    HTTPAuthorizationCredentials,
    HTTPBearer,
)
from supabase_auth.errors import AuthApiError

from .database import client, auth_client


bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class Identity:
    user_id: str
    email: str | None


@dataclass(frozen=True)
class AuthenticatedUser:
    user_id: str
    organization_id: str
    role: str
    full_name: str
    email: str | None


def verify_identity(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer_scheme),
    ],
) -> Identity:

    if credentials is None:
        raise HTTPException(
            401,
            "Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        result = auth_client().auth.get_user(
            credentials.credentials
        )

        user = result.user

        if user is None:
            raise ValueError

        user_id = str(UUID(str(user.id)))

    except (AuthApiError, ValueError):
        raise HTTPException(
            401,
            "Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            503,
            "Authentication service unavailable."
        ) from None

    return Identity(
        user_id=user_id,
        email=user.email,
    )


def load_profile(user_id):
    rows = (
        client()
        .table("profiles")
        .select(
            "id,organization_id,role,"
            "full_name,email,is_active"
        )
        .eq("id", str(user_id))
        .limit(1)
        .execute()
        .data
    )

    return rows[0] if rows else None


def current_user(
    identity: Annotated[
        Identity,
        Depends(verify_identity),
    ],
) -> AuthenticatedUser:

    profile = load_profile(identity.user_id)

    if not profile:
        raise HTTPException(
            403,
            "Complete account onboarding first."
        )

    if not profile["is_active"]:
        raise HTTPException(
            403,
            "Account is inactive."
        )

    organizations = (
        client()
        .table("organizations")
        .select("id")
        .eq("id", profile["organization_id"])
        .eq("is_active", True)
        .limit(1)
        .execute()
        .data
    )

    if not organizations:
        raise HTTPException(
            403,
            "Business workspace is unavailable."
        )

    return AuthenticatedUser(
        user_id=identity.user_id,
        organization_id=profile["organization_id"],
        role=profile["role"],
        full_name=profile["full_name"],
        email=identity.email,
    )
