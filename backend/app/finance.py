
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Depends
from pydantic import Field

from .contracts import Input, payload
from .resources import DB, business_today
from .database import public, Store
from .auth import AuthenticatedUser
from .authorization import require_owner


router = APIRouter(prefix="/api")

Money = Annotated[
    Decimal,
    Field(ge=0, max_digits=12, decimal_places=2)
]

OwnerUser = Annotated[
    AuthenticatedUser,
    Depends(require_owner)
]


class Line(Input):
    item_type: Literal[
        "service", "material", "labour",
        "transport", "other"
    ]

    item_name: str = Field(
        min_length=1,
        max_length=250
    )

    quantity: Decimal = Field(
        gt=0,
        max_digits=12,
        decimal_places=3
    )

    unit_price: Money

    service_id: UUID | None = None
    inventory_id: UUID | None = None

    unit: str = Field(
        "unit",
        min_length=1,
        max_length=80
    )

    description: str | None = None


class Document(Input):
    items: list[Line] = Field(
        default_factory=list,
        min_length=1,
        max_length=250
    )

    discount_amount: Money = Decimal(0)
    notes: str | None = None
    terms_and_conditions: str | None = None


class QuotePatch(Document):
    valid_until: date | None = None


class Quote(QuotePatch):
    job_id: UUID


class InvoicePatch(Document):
    due_date: date | None = None


class Invoice(Document):
    job_id: UUID
    due_date: date
    quotation_id: UUID | None = None


class Payment(Input):
    request_id: UUID

    amount: Decimal = Field(
        gt=0,
        max_digits=14,
        decimal_places=2
    )

    payment_method: Literal[
        "cash",
        "upi",
        "bank_transfer",
        "credit_card",
        "debit_card",
        "cheque",
        "other"
    ]

    transaction_reference: str | None = None
    notes: str | None = None


class Status(Input):
    status: Literal[
        "awaiting_approval",
        "approved",
        "scheduled",
        "assigned",
        "in_progress",
        "on_hold",
        "completed",
        "cancelled"
    ]

    message: str | None = None


@router.post("/jobs/{id}/status")
def change_status(
    id: UUID,
    body: Status,
    db: DB
):
    return public(
        db.rpc(
            "status",
            p_job=str(id),
            p_status=body.status,
            p_message=body.message
        )
    )


def save(db, kind, body, id=None):

    data = payload(body)

    if data.get("quotation_id") and (
        "items" in data
        or "discount_amount" in data
    ):
        raise HTTPException(
            422,
            "An accepted quotation supplies "
            "its own prices and discount."
        )

    return public(
        db.rpc(
            kind,
            p_id=str(id) if id else None,
            p_data=data
        )
    )


@router.post("/quotations", status_code=201)
def quote(body: Quote, db: DB):
    return save(db, "quotation", body)


@router.patch("/quotations/{id}")
def revise_quote(
    id: UUID,
    body: QuotePatch,
    db: DB
):
    return save(db, "quotation", body, id)


@router.post("/invoices", status_code=201)
def invoice(body: Invoice, db: DB):
    return save(db, "invoice", body)


@router.patch("/invoices/{id}")
def revise_invoice(
    id: UUID,
    body: InvoicePatch,
    db: DB
):
    return save(db, "invoice", body, id)


@router.post(
    "/invoices/{id}/payments",
    status_code=201
)
def pay(id: UUID, body: Payment, db: DB):

    return public(
        db.rpc(
            "payment",
            p_invoice=str(id),
            p_data=payload(body)
        )
    )


# --------------------------------------------------
# Owner publishes approved quotation
# --------------------------------------------------

@router.post("/quotations/{id}/publish")
def publish_quotation(
    id: UUID,
    user: OwnerUser
):

    db = Store(user.organization_id)

    row = db.one("quotations", str(id))

    if row["status"] != "approved":
        raise HTTPException(
            409,
            "Only approved quotations can be published."
        )

    result = db.rpc(
        "quotation_transition",
        p_quotation_id=str(id),
        p_user_id=str(user.user_id),
        p_action="publish",
        p_reason=None
    )

    return {
        "message": "Quotation published successfully.",
        "quotation": public(result)
    }


# --------------------------------------------------
# Disable owner-side customer acceptance
# --------------------------------------------------

@router.post("/quotations/{id}/accept")
def owner_accept_quotation(
    id: UUID,
    db: DB
):

    db.one("quotations", str(id))

    raise HTTPException(
        403,
        "Quotation acceptance must be performed "
        "by the customer."
    )


# --------------------------------------------------
# Existing document status transitions
# --------------------------------------------------

def transition(table, action, target, allowed):

    def handler(id: UUID, db: DB):

        row = db.one(table, id)

        if row["status"] not in allowed:
            raise HTTPException(
                409,
                "Invalid document status transition."
            )

        now = datetime.now(timezone.utc)

        data = {
            "status": target,
            target + "_at": now.isoformat(),
            "updated_at": now.isoformat()
        }

        if (
            target == "issued"
            and Decimal(str(row["balance_due"])) == 0
        ):
            data.update(
                status="paid",
                paid_at=now.isoformat()
            )

        try:
            result = db.update(
                table,
                {
                    "id": id,
                    "status": row["status"],
                    "updated_at": row["updated_at"]
                },
                data
            )

        except HTTPException as exc:

            if exc.status_code == 404:
                raise HTTPException(
                    409,
                    "Document status has changed."
                ) from exc

            raise

        return public(result)

    router.add_api_route(
        "/" + table + "/{id}/" + action,
        handler,
        methods=["POST"],
        name=action + " " + table
    )


transition(
    "quotations",
    "approve",
    "approved",
    ("draft", "awaiting_approval")
)

# Owner may reject internal quotations,
# but cannot reject a published quote
# on behalf of a customer.

transition(
    "quotations",
    "reject",
    "rejected",
    ("draft", "awaiting_approval", "approved")
)

transition(
    "invoices",
    "issue",
    "issued",
    ("draft",)
)
