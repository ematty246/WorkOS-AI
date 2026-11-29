
from typing import Annotated
from uuid import UUID
from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, Depends, HTTPException

from .auth import AuthenticatedUser
from .authorization import require_customer
from .database import Store
from datetime import datetime, timezone
from uuid import uuid4
from pydantic import BaseModel, ConfigDict, Field


router = APIRouter(
    prefix="/api/customer",
    tags=["Customer Portal"]
)

CustomerUser = Annotated[
    AuthenticatedUser,
    Depends(require_customer)
]


# --------------------------------------------------
# Customer profile helper
# --------------------------------------------------

def get_customer(user: AuthenticatedUser):
    db = Store(user.organization_id)

    result = (
        db.select("customers")
        .eq("user_id", str(user.user_id))
        .eq("is_active", True)
        .limit(1)
        .execute()
    )

    if not result.data:
        raise HTTPException(
            status_code=404,
            detail="Customer profile not found."
        )

    customer = result.data[0]

    fields = [
        "id",
        "customer_code",
        "full_name",
        "email",
        "phone",
        "address",
        "city",
        "preferred_language"
    ]

    return {
        field: customer.get(field)
        for field in fields
    }


# --------------------------------------------------
# Customer profile
# --------------------------------------------------

@router.get("/profile")
def customer_profile(user: CustomerUser):
    return get_customer(user)


# --------------------------------------------------
# Business details
# --------------------------------------------------

@router.get("/business")
def business_details(user: CustomerUser):
    get_customer(user)

    db = Store(user.organization_id)

    organization = db.one(
        "organizations",
        user.organization_id
    )

    fields = [
        "id",
        "name",
        "business_type",
        "email",
        "phone",
        "address",
        "city",
        "state",
        "country",
        "currency",
        "logo_url"
    ]

    return {
        field: organization.get(field)
        for field in fields
    }


# --------------------------------------------------
# Currency calculation
# --------------------------------------------------

def money(value):
    return Decimal(str(value)).quantize(
        Decimal("0.01"),
        rounding=ROUND_HALF_UP
    )


# --------------------------------------------------
# Service details and estimated pricing
# --------------------------------------------------

def service_details(db: Store, service: dict):
    service_id = service["id"]

    mappings = db.rows(
        "service_materials",
        service_id=service_id
    )

    materials = []
    material_total = Decimal("0.00")

    for mapping in mappings:

        inventory = db.one(
            "inventory",
            mapping["inventory_id"]
        )

        quantity = Decimal(
            str(mapping["required_quantity"])
        )

        price = money(inventory["selling_price"])

        total = money(quantity * price)

        is_optional = mapping["is_optional"]

        if not is_optional:
            material_total += total

        materials.append({
            "name": inventory["name"],
            "unit": inventory["unit"],
            "quantity": quantity,
            "unit_price": price,
            "total_price": total,
            "is_optional": is_optional
        })

    base_price = money(service["base_price"])

    tax_percentage = Decimal(
        str(service["tax_percentage"])
    )

    subtotal = money(
        base_price + material_total
    )

    tax_amount = money(
        subtotal * tax_percentage / Decimal("100")
    )

    estimated_total = money(
        subtotal + tax_amount
    )

    return {
        "id": service_id,
        "name": service["name"],
        "description": service.get("description"),
        "base_price": base_price,
        "estimated_duration_minutes":
            service["estimated_duration_minutes"],
        "materials": materials,
        "material_total": money(material_total),
        "subtotal": subtotal,
        "tax_percentage": tax_percentage,
        "tax_amount": tax_amount,
        "estimated_total": estimated_total,
        "price_type": "estimate"
    }


# --------------------------------------------------
# List available services
# --------------------------------------------------

@router.get("/services")
def list_services(user: CustomerUser):
    get_customer(user)

    db = Store(user.organization_id)

    services = db.rows(
        "services",
        is_active=True
    )

    services.sort(
        key=lambda service: service["name"].lower()
    )

    items = [
        service_details(db, service)
        for service in services
    ]

    return {
        "items": items,
        "total": len(items)
    }


# --------------------------------------------------
# Individual service details
# --------------------------------------------------

@router.get("/services/{id}")
def get_service(id: UUID, user: CustomerUser):
    get_customer(user)

    db = Store(user.organization_id)

    service = db.one(
        "services",
        str(id)
    )

    if not service["is_active"]:
        raise HTTPException(
            status_code=404,
            detail="Service not found."
        )

    return service_details(db, service)


# --------------------------------------------------
# Service request input schema
# --------------------------------------------------

class ServiceRequestInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    service_id: UUID

    description: str = Field(
        min_length=5,
        max_length=2000
    )

    service_address: str = Field(
        min_length=5,
        max_length=1000
    )

    city: str | None = Field(
        default=None,
        max_length=100
    )

    postal_code: str | None = Field(
        default=None,
        max_length=20
    )

    preferred_start_at: datetime | None = None

    customer_notes: str | None = Field(
        default=None,
        max_length=2000
    )


# --------------------------------------------------
# Safe customer-facing request response
# --------------------------------------------------

def request_view(db: Store, record: dict):

    service = db.one(
        "services",
        record["service_id"]
    )

    fields = [
        "id",
        "request_code",
        "service_id",
        "job_id",
        "description",
        "service_address",
        "city",
        "postal_code",
        "preferred_start_at",
        "customer_notes",
        "status",
        "rejection_reason",
        "reviewed_at",
        "created_at",
        "updated_at"
    ]

    response = {
        field: record.get(field)
        for field in fields
    }

    response["service_name"] = service["name"]

    return response


# --------------------------------------------------
# Retrieve request owned by current customer
# --------------------------------------------------

def own_request(
    db: Store,
    customer_id: str,
    request_id: UUID
):

    result = (
        db.select("service_requests")
        .eq("id", str(request_id))
        .eq("customer_id", customer_id)
        .limit(1)
        .execute()
    )

    if not result.data:
        raise HTTPException(
            status_code=404,
            detail="Service request not found."
        )

    return result.data[0]


# --------------------------------------------------
# Submit service request
# --------------------------------------------------

@router.post("/service-requests", status_code=201)
def create_service_request(
    body: ServiceRequestInput,
    user: CustomerUser
):

    customer = get_customer(user)

    db = Store(user.organization_id)

    service = db.one(
        "services",
        str(body.service_id)
    )

    if not service["is_active"]:
        raise HTTPException(
            status_code=400,
            detail="Service is unavailable."
        )

    if body.preferred_start_at is not None:

        if body.preferred_start_at.utcoffset() is None:
            raise HTTPException(
                status_code=422,
                detail="Preferred start must include timezone."
            )

        if body.preferred_start_at <= datetime.now(
            timezone.utc
        ):
            raise HTTPException(
                status_code=422,
                detail="Preferred start must be in the future."
            )

    data = body.model_dump(mode="json")

    data.update({
        "customer_id": customer["id"],
        "request_code": (
            "REQ-" + uuid4().hex.upper()
        ),
        "status": "pending"
    })

    record = db.add(
        "service_requests",
        data
    )

    return request_view(db, record)


# --------------------------------------------------
# List customer's own service requests
# --------------------------------------------------

@router.get("/service-requests")
def list_service_requests(user: CustomerUser):

    customer = get_customer(user)

    db = Store(user.organization_id)

    records = db.rows(
        "service_requests",
        customer_id=customer["id"]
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

@router.get("/service-requests/{id}")
def get_service_request(
    id: UUID,
    user: CustomerUser
):

    customer = get_customer(user)

    db = Store(user.organization_id)

    record = own_request(
        db,
        customer["id"],
        id
    )

    return request_view(db, record)


# --------------------------------------------------
# Cancel pending service request
# --------------------------------------------------

@router.post("/service-requests/{id}/cancel")
def cancel_service_request(
    id: UUID,
    user: CustomerUser
):

    customer = get_customer(user)

    db = Store(user.organization_id)

    record = own_request(
        db,
        customer["id"],
        id
    )

    if record["status"] != "pending":
        raise HTTPException(
            status_code=409,
            detail="Only pending requests can be cancelled."
        )

    try:
        updated = db.update(
            "service_requests",
            {
                "id": str(id),
                "customer_id": customer["id"],
                "status": "pending"
            },
            {
                "status": "cancelled",
                "updated_at": datetime.now(
                    timezone.utc
                ).isoformat()
            }
        )

    except HTTPException as exc:
        if exc.status_code == 404:
            raise HTTPException(
                status_code=409,
                detail="Request status has changed."
            ) from exc

        raise

    return request_view(db, updated)


# --------------------------------------------------
# Customer quotation management
# --------------------------------------------------

VISIBLE_QUOTATION_STATUSES = {
    "sent",
    "accepted",
    "rejected",
    "expired",
    "cancelled"
}


class QuotationRejectInput(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True
    )

    rejection_reason: str = Field(
        min_length=5,
        max_length=1000
    )


def quotation_view(db: Store, record: dict):

    fields = [
        "id",
        "job_id",
        "quotation_number",
        "status",
        "quotation_date",
        "valid_until",
        "currency",
        "subtotal",
        "discount_amount",
        "tax_amount",
        "total_amount",
        "notes",
        "terms_and_conditions",
        "sent_at",
        "accepted_at",
        "rejected_at",
        "rejection_reason"
    ]

    response = {
        field: record.get(field)
        for field in fields
    }

    job = db.one("jobs", record["job_id"])

    response["job_title"] = job["title"]

    items = db.rows(
        "quotation_items",
        quotation_id=record["id"]
    )

    items.sort(
        key=lambda item: item["sort_order"]
    )

    response["items"] = [
        {
            "id": item["id"],
            "item_type": item["item_type"],
            "item_name": item["item_name"],
            "description": item.get("description"),
            "quantity": item["quantity"],
            "unit": item["unit"],
            "unit_price": item["unit_price"],
            "amount": money(
                Decimal(str(item["quantity"]))
                * Decimal(str(item["unit_price"]))
            )
        }
        for item in items
    ]

    return response


def own_quotation(
    db: Store,
    customer_id: str,
    quotation_id: UUID
):

    result = (
        db.select("quotations")
        .eq("id", str(quotation_id))
        .eq("customer_id", customer_id)
        .in_(
            "status",
            list(VISIBLE_QUOTATION_STATUSES)
        )
        .not_.is_("sent_at", "null")
        .limit(1)
        .execute()
    )

    if not result.data:
        raise HTTPException(
            404,
            "Quotation not found."
        )

    return result.data[0]


# --------------------------------------------------
# List customer quotations
# --------------------------------------------------

@router.get("/quotations")
def list_customer_quotations(
    user: CustomerUser
):

    customer = get_customer(user)

    db = Store(user.organization_id)

    records = db.rows(
        "quotations",
        customer_id=customer["id"]
    )

    records = [
        row for row in records
        if row["status"]
        in VISIBLE_QUOTATION_STATUSES
        and row.get("sent_at") is not None
    ]

    records.sort(
        key=lambda row: row["created_at"],
        reverse=True
    )

    return {
        "items": [
            quotation_view(db, row)
            for row in records
        ],
        "total": len(records)
    }


# --------------------------------------------------
# Get individual customer quotation
# --------------------------------------------------

@router.get("/quotations/{id}")
def get_customer_quotation(
    id: UUID,
    user: CustomerUser
):

    customer = get_customer(user)

    db = Store(user.organization_id)

    record = own_quotation(
        db,
        customer["id"],
        id
    )

    return quotation_view(db, record)


# --------------------------------------------------
# Customer accepts quotation
# --------------------------------------------------

@router.post("/quotations/{id}/accept")
def accept_customer_quotation(
    id: UUID,
    user: CustomerUser
):

    customer = get_customer(user)

    db = Store(user.organization_id)

    record = own_quotation(
        db,
        customer["id"],
        id
    )

    if record["status"] != "sent":
        raise HTTPException(
            409,
            "Only published quotations can be accepted."
        )

    result = db.rpc(
        "quotation_transition",
        p_quotation_id=str(id),
        p_user_id=str(user.user_id),
        p_action="accept",
        p_reason=None
    )

    return {
        "message": "Quotation accepted successfully.",
        "quotation": quotation_view(db, result)
    }


# --------------------------------------------------
# Customer rejects quotation
# --------------------------------------------------

@router.post("/quotations/{id}/reject")
def reject_customer_quotation(
    id: UUID,
    body: QuotationRejectInput,
    user: CustomerUser
):

    customer = get_customer(user)

    db = Store(user.organization_id)

    record = own_quotation(
        db,
        customer["id"],
        id
    )

    if record["status"] != "sent":
        raise HTTPException(
            409,
            "Only published quotations can be rejected."
        )

    result = db.rpc(
        "quotation_transition",
        p_quotation_id=str(id),
        p_user_id=str(user.user_id),
        p_action="reject",
        p_reason=body.rejection_reason
    )

    return {
        "message": "Quotation rejected successfully.",
        "quotation": quotation_view(db, result)
    }


# --------------------------------------------------
# Customer job tracking (read-only)
# --------------------------------------------------

def own_job(db: Store, customer_id: str, job_id: UUID):
    result = (
        db.select("jobs")
        .eq("id", str(job_id))
        .eq("customer_id", customer_id)
        .limit(1)
        .execute()
    )
    if not result.data:
        raise HTTPException(404, "Job not found.")
    return result.data[0]


def customer_job_view(record: dict):
    fields = (
        "id", "job_code", "service_id", "title", "description",
        "status", "service_address", "city", "postal_code",
        "preferred_start_at", "estimated_duration_minutes",
        "requested_at", "started_at", "completed_at", "created_at",
        "updated_at"
    )
    return {field: record.get(field) for field in fields}


def customer_job_context(user: AuthenticatedUser, job_id: UUID):
    customer = get_customer(user)
    db = Store(user.organization_id)
    job = own_job(db, customer["id"], job_id)
    return db, job


@router.get("/jobs")
def list_customer_jobs(user: CustomerUser):
    customer = get_customer(user)
    db = Store(user.organization_id)
    records = db.rows("jobs", customer_id=customer["id"])
    records.sort(key=lambda row: row["created_at"], reverse=True)
    return {"items": [customer_job_view(row) for row in records],
            "total": len(records)}


@router.get("/jobs/{id}")
def get_customer_job(id: UUID, user: CustomerUser):
    db, job = customer_job_context(user, id)
    response = customer_job_view(job)
    quotes = db.rows("quotations", job_id=job["id"],
                     customer_id=job["customer_id"], status="accepted")
    quotes = [q for q in quotes if q.get("sent_at") is not None]
    quotes.sort(key=lambda q: q.get("accepted_at") or "", reverse=True)
    response["accepted_quotations"] = [
        {field: q.get(field) for field in (
            "id", "quotation_number", "currency", "total_amount", "accepted_at"
        )} for q in quotes
    ]
    return response


CUSTOMER_JOB_STATUS_LABELS = {
    "pending": "Job created",
    "awaiting_approval": "Awaiting approval",
    "approved": "Job approved",
    "assigned": "Technician assigned",
    "scheduled": "Appointment scheduled",
    "in_progress": "Service started",
    "on_hold": "Service on hold",
    "completed": "Service completed",
    "cancelled": "Service cancelled",
}


@router.get("/jobs/{id}/timeline")
def customer_job_timeline(id: UUID, user: CustomerUser):
    db, job = customer_job_context(user, id)
    records = db.rows("job_updates", job_id=job["id"])
    records.sort(key=lambda row: row["created_at"])
    items = []
    for row in records:
        status = row.get("new_status")
        if row.get("update_type") != "status_change" and not (
            row.get("previous_status") is None and status == "pending"
        ):
            continue
        if status not in CUSTOMER_JOB_STATUS_LABELS:
            continue
        items.append({
            "id": row["id"],
            "previous_status": row.get("previous_status"),
            "new_status": status,
            "message": CUSTOMER_JOB_STATUS_LABELS[status],
            "created_at": row["created_at"],
        })
    return {"items": items, "total": len(items)}


@router.get("/jobs/{id}/appointments")
def customer_job_appointments(id: UUID, user: CustomerUser):
    db, job = customer_job_context(user, id)
    records = db.rows("appointments", job_id=job["id"])
    records = [row for row in records if row["status"] != "proposed"]
    records.sort(key=lambda row: row["scheduled_start"])
    items = []
    for row in records:
        item = {field: row.get(field) for field in (
            "id", "title", "status", "scheduled_start", "scheduled_end",
            "actual_start", "actual_end", "location"
        )}
        item["technician_name"] = (
            db.one("employees", row["employee_id"])["full_name"]
            if row.get("employee_id") else None
        )
        items.append(item)
    return {"items": items, "total": len(items)}


@router.get("/jobs/{id}/technicians")
def customer_job_technicians(id: UUID, user: CustomerUser):
    db, job = customer_job_context(user, id)
    records = db.rows("job_assignments", job_id=job["id"])
    items = []
    for row in records:
        if row["status"] not in {"assigned", "accepted", "in_progress", "completed"}:
            continue
        employee = db.one("employees", row["employee_id"])
        items.append({
            "id": row["id"],
            "technician_name": employee["full_name"],
            "assignment_role": row["assignment_role"],
            "status": row["status"],
            "assigned_at": row.get("assigned_at"),
            "completed_at": row.get("completed_at"),
        })
    return {"items": items, "total": len(items)}


# --------------------------------------------------
# Customer invoices and payment history (read-only)
# --------------------------------------------------

VISIBLE_INVOICE_STATUSES = {
    "issued", "pending", "partially_paid", "paid", "overdue", "cancelled"
}


def customer_invoice_context(user: AuthenticatedUser, invoice_id: UUID):
    customer = get_customer(user)
    db = Store(user.organization_id)
    result = (
        db.select("invoices")
        .eq("id", str(invoice_id))
        .eq("customer_id", customer["id"])
        .in_("status", sorted(VISIBLE_INVOICE_STATUSES))
        .not_.is_("issued_at", "null")
        .limit(1)
        .execute()
    )
    if not result.data:
        raise HTTPException(404, "Invoice not found.")
    return db, result.data[0]


def customer_invoice_view(record: dict):
    fields = (
        "id", "job_id", "quotation_id", "invoice_number", "invoice_date",
        "due_date", "status", "currency", "subtotal", "discount_amount",
        "tax_amount", "total_amount", "amount_paid", "balance_due",
        "billing_address", "terms_and_conditions", "issued_at", "paid_at"
    )
    return {field: record.get(field) for field in fields}


@router.get("/invoices")
def list_customer_invoices(user: CustomerUser):
    customer = get_customer(user)
    db = Store(user.organization_id)
    records = db.rows("invoices", customer_id=customer["id"])
    records = [row for row in records
               if row["status"] in VISIBLE_INVOICE_STATUSES
               and row.get("issued_at") is not None]
    records.sort(key=lambda row: row["issued_at"], reverse=True)
    return {"items": [customer_invoice_view(row) for row in records],
            "total": len(records)}


@router.get("/invoices/{id}")
def get_customer_invoice(id: UUID, user: CustomerUser):
    db, invoice = customer_invoice_context(user, id)
    response = customer_invoice_view(invoice)
    records = db.rows("invoice_items", invoice_id=invoice["id"])
    records.sort(key=lambda row: (row["sort_order"], row["id"]))
    response["items"] = [
        {field: row.get(field) for field in (
            "id", "item_type", "item_name", "description", "quantity",
            "unit", "unit_price", "line_total"
        )} for row in records
    ]
    return response


@router.get("/invoices/{id}/payments")
def customer_invoice_payments(id: UUID, user: CustomerUser):
    db, invoice = customer_invoice_context(user, id)
    records = db.rows("payments", invoice_id=invoice["id"])
    records = [row for row in records
               if row["payment_status"] in {"completed", "refunded"}]
    records.sort(key=lambda row: row["payment_date"], reverse=True)
    items = [
        {field: row.get(field) for field in (
            "id", "payment_number", "amount", "currency", "payment_method",
            "payment_status", "payment_date"
        )} for row in records
    ]
    return {"items": items, "total": len(items)}
