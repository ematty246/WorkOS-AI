
from typing import Annotated, Literal
from uuid import UUID
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .auth import AuthenticatedUser
from .authorization import require_owner
from .database import Store, public


router = APIRouter(
    prefix="/api/service-requests",
    tags=["Owner Service Requests"]
)

OwnerUser = Annotated[
    AuthenticatedUser,
    Depends(require_owner)
]


# --------------------------------------------------
# Request rejection schema
# --------------------------------------------------

class RejectRequestInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rejection_reason: str = Field(
        min_length=5,
        max_length=1000
    )


# --------------------------------------------------
# Owner request response
# --------------------------------------------------

def request_view(db: Store, record: dict):

    customer = db.one(
        "customers",
        record["customer_id"]
    )

    service = db.one(
        "services",
        record["service_id"]
    )

    response = public(record)

    response["customer"] = {
        "id": customer["id"],
        "full_name": customer["full_name"],
        "phone": customer["phone"],
        "email": customer.get("email")
    }

    response["service"] = {
        "id": service["id"],
        "name": service["name"],
        "base_price": service["base_price"],
        "estimated_duration_minutes":
            service["estimated_duration_minutes"]
    }

    return response


# --------------------------------------------------
# List organization service requests
# --------------------------------------------------

@router.get("")
def list_service_requests(
    user: OwnerUser,
    status: Literal[
        "pending",
        "approved",
        "rejected",
        "cancelled"
    ] | None = None
):

    db = Store(user.organization_id)

    filters = {}

    if status is not None:
        filters["status"] = status

    records = db.rows(
        "service_requests",
        **filters
    )

    records.sort(
        key=lambda row: row["created_at"],
        reverse=True
    )

    return {
        "items": [
            request_view(db, record)
            for record in records
        ],
        "total": len(records)
    }


# --------------------------------------------------
# Get individual service request
# --------------------------------------------------

@router.get("/{id}")
def get_service_request(
    id: UUID,
    user: OwnerUser
):

    db = Store(user.organization_id)

    record = db.one(
        "service_requests",
        str(id)
    )

    return request_view(db, record)


# --------------------------------------------------
# Approve request and create job atomically
# --------------------------------------------------

@router.post("/{id}/approve")
def approve_service_request(
    id: UUID,
    user: OwnerUser
):

    db = Store(user.organization_id)

    record = db.one(
        "service_requests",
        str(id)
    )

    if record["status"] != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending requests can be approved."
        )

    result = db.rpc(
        "approve_service_request",
        p_request_id=str(id),
        p_owner_id=str(user.user_id)
    )

    return {
        "message": (
            "Service request approved successfully."
        ),
        "request": request_view(
            db,
            result["request"]
        ),
        "job": public(result["job"])
    }


# --------------------------------------------------
# Reject pending service request
# --------------------------------------------------

@router.post("/{id}/reject")
def reject_service_request(
    id: UUID,
    body: RejectRequestInput,
    user: OwnerUser
):

    db = Store(user.organization_id)

    record = db.one(
        "service_requests",
        str(id)
    )

    if record["status"] != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending requests can be rejected."
        )

    now = datetime.now(
        timezone.utc
    ).isoformat()

    try:

        updated = db.update(
            "service_requests",
            {
                "id": str(id),
                "status": "pending"
            },
            {
                "status": "rejected",
                "rejection_reason":
                    body.rejection_reason,
                "reviewed_by": str(user.user_id),
                "reviewed_at": now,
                "updated_at": now
            }
        )

    except HTTPException as exc:

        if exc.status_code == 404:
            raise HTTPException(
                status_code=409,
                detail="Request status has changed."
            ) from exc

        raise

    return {
        "message": "Service request rejected.",
        "request": request_view(db, updated)
    }
