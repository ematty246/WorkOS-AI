
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from supabase_auth.errors import AuthApiError

from .database import client, auth_client
from .auth import AuthenticatedUser, load_profile
from .authorization import (
    require_owner,
    require_customer,
)


router = APIRouter(prefix="/api/auth")


# ==============================
# REQUEST MODELS
# ==============================

class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RegisterBase(Input):
    full_name: str = Field(
        min_length=2, max_length=100
    )
    email: str = Field(
        min_length=5,
        max_length=254,
        pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$",
    )
    password: str = Field(
        min_length=8, max_length=128
    )
    phone: str = Field(
        min_length=7, max_length=20
    )


class OwnerRegister(RegisterBase):
    business_name: str = Field(
        min_length=2, max_length=200
    )
    business_type: str = Field(
        default="general_services",
        min_length=2,
        max_length=100,
    )


class CustomerRegister(RegisterBase):
    organization_id: UUID
    address: str = Field(
        min_length=3, max_length=1000
    )
    city: str = Field(
        min_length=2, max_length=100
    )


class LoginInput(Input):
    email: str
    password: str


class RefreshInput(Input):
    refresh_token: str = Field(min_length=1)


# ==============================
# HELPER FUNCTIONS
# ==============================

def get_active_organization(org_id):
    rows = (
        client()
        .table("organizations")
        .select("id,name")
        .eq("id", str(org_id))
        .eq("is_active", True)
        .limit(1)
        .execute()
        .data
    )

    if not rows:
        raise HTTPException(
            404,
            "Business unavailable."
        )

    return rows[0]


def validate_profile(profile, expected_role):

    if not profile:
        raise HTTPException(
            403,
            "Account onboarding incomplete."
        )

    if not profile["is_active"]:
        raise HTTPException(
            403,
            "Account is inactive."
        )

    if profile["role"] != expected_role:
        raise HTTPException(
            403,
            f"This account cannot access the "
            f"{expected_role} portal."
        )

    get_active_organization(
        profile["organization_id"]
    )

    return profile


def token_response(session, profile):

    if session is None:
        raise HTTPException(
            401,
            "Session unavailable."
        )

    return {
        "message": "Authentication successful.",
        "user_id": profile["id"],
        "organization_id": profile["organization_id"],
        "role": profile["role"],
        "full_name": profile["full_name"],
        "email": profile["email"],
        "access_token": session.access_token,
        "refresh_token": session.refresh_token,
        "token_type": "bearer",
        "expires_in": session.expires_in,
    }


def complete_onboarding(user, expected_role):

    profile = load_profile(user.id)

    if profile:
        return validate_profile(
            profile, expected_role
        )

    if not user.email_confirmed_at:
        raise HTTPException(
            403,
            "Verify your email first."
        )

    metadata = user.user_metadata or {}

    if metadata.get("registration_role") != expected_role:
        raise HTTPException(
            403,
            "Use the correct registration portal."
        )

    # Metadata is user-controlled. Revalidate it and
    # never use it to grant an existing business owner role.
    try:
        if expected_role == "owner":

            data = OwnerRegister(
                full_name=metadata.get("full_name"),
                email=user.email,
                password="unused-placeholder",
                phone=metadata.get("phone"),
                business_name=metadata.get(
                    "business_name"
                ),
                business_type=metadata.get(
                    "business_type",
                    "general_services"
                ),
            )

            client().rpc(
                "workos_register_owner",
                {
                    "p_user_id": str(user.id),
                    "p_email": user.email,
                    "p_full_name": data.full_name,
                    "p_phone": data.phone,
                    "p_business_name": data.business_name,
                    "p_business_type": data.business_type,
                },
            ).execute()

        elif expected_role == "customer":

            data = CustomerRegister(
                full_name=metadata.get("full_name"),
                email=user.email,
                password="unused-placeholder",
                phone=metadata.get("phone"),
                organization_id=metadata.get(
                    "organization_id"
                ),
                address=metadata.get("address"),
                city=metadata.get("city"),
            )

            get_active_organization(
                data.organization_id
            )

            client().rpc(
                "workos_register_customer",
                {
                    "p_user_id": str(user.id),
                    "p_org_id": str(
                        data.organization_id
                    ),
                    "p_email": user.email,
                    "p_full_name": data.full_name,
                    "p_phone": data.phone,
                    "p_address": data.address,
                    "p_city": data.city,
                },
            ).execute()

        else:
            raise HTTPException(
                403,
                "Unsupported registration role."
            )

    except HTTPException:
        raise

    except Exception:
        # Handles concurrent onboarding attempts.
        # Existing valid profile can safely be reused.
        profile = load_profile(user.id)

        if profile:
            return validate_profile(
                profile, expected_role
            )

        raise HTTPException(
            409,
            "Account onboarding could not be completed."
        ) from None

    return validate_profile(
        load_profile(user.id),
        expected_role,
    )


def register_account(data, role):

    metadata = data.model_dump(
        mode="json",
        exclude={"email", "password"},
    )

    metadata["registration_role"] = role

    try:
        result = auth_client().auth.sign_up({
            "email": data.email.strip().lower(),
            "password": data.password,
            "options": {
                "data": metadata
            },
        })

    except AuthApiError:
        raise HTTPException(
            400,
            "Registration unsuccessful."
        ) from None

    if result.session and result.user:

        profile = complete_onboarding(
            result.user,
            role,
        )

        return token_response(
            result.session,
            profile,
        )

    return {
        "message": (
            "Registration submitted. "
            "Verify your email and then log in."
        ),
        "email_verification_required": True,
        "session_available": False,
    }


def login_account(data, expected_role):

    try:
        result = (
            auth_client()
            .auth
            .sign_in_with_password({
                "email": data.email.strip().lower(),
                "password": data.password,
            })
        )

    except AuthApiError:
        raise HTTPException(
            401,
            "Invalid credentials or email not verified."
        ) from None

    if not result.session or not result.user:
        raise HTTPException(
            401,
            "Login unsuccessful."
        )

    profile = complete_onboarding(
        result.user,
        expected_role,
    )

    return token_response(
        result.session,
        profile,
    )


def refresh_account(data, expected_role):

    try:
        result = (
            auth_client()
            .auth
            .refresh_session(data.refresh_token)
        )

    except AuthApiError:
        raise HTTPException(
            401,
            "Invalid or expired refresh token."
        ) from None

    if not result.session or not result.user:
        raise HTTPException(
            401,
            "Session unavailable."
        )

    profile = validate_profile(
        load_profile(result.user.id),
        expected_role,
    )

    return token_response(
        result.session,
        profile,
    )


def profile_response(user):
    return {
        "user_id": user.user_id,
        "organization_id": user.organization_id,
        "role": user.role,
        "full_name": user.full_name,
        "email": user.email,
    }


# ==============================
# OWNER AUTHENTICATION
# ==============================

@router.post(
    "/owner/register",
    tags=["Owner Authentication"],
    status_code=201,
)
def owner_register(data: OwnerRegister):
    return register_account(data, "owner")


@router.post(
    "/owner/login",
    tags=["Owner Authentication"],
)
def owner_login(data: LoginInput):
    return login_account(data, "owner")


@router.post(
    "/owner/refresh",
    tags=["Owner Authentication"],
)
def owner_refresh(data: RefreshInput):
    return refresh_account(data, "owner")


@router.get(
    "/owner/me",
    tags=["Owner Authentication"],
)
def owner_me(
    user: Annotated[
        AuthenticatedUser,
        Depends(require_owner),
    ],
):
    return profile_response(user)


# ==============================
# CUSTOMER AUTHENTICATION
# ==============================

@router.post(
    "/customer/register",
    tags=["Customer Authentication"],
    status_code=201,
)
def customer_register(data: CustomerRegister):

    get_active_organization(
        data.organization_id
    )

    return register_account(
        data, "customer"
    )


@router.post(
    "/customer/login",
    tags=["Customer Authentication"],
)
def customer_login(data: LoginInput):
    return login_account(
        data, "customer"
    )


@router.post(
    "/customer/refresh",
    tags=["Customer Authentication"],
)
def customer_refresh(data: RefreshInput):
    return refresh_account(
        data, "customer"
    )


@router.get(
    "/customer/me",
    tags=["Customer Authentication"],
)
def customer_me(
    user: Annotated[
        AuthenticatedUser,
        Depends(require_customer),
    ],
):
    return profile_response(user)
