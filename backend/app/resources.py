from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, Field
from .contracts import Input, model, payload
from .database import Store, first, public
from .auth import AuthenticatedUser
from .authorization import require_owner

router = APIRouter(prefix="/api")


def owner_store(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
) -> Store:
    return Store(user.organization_id)


DB = Annotated[Store, Depends(owner_store)]
codes = {
    "customers": ("customer_code", "CUS"),
    "employees": ("employee_code", "EMP"),
    "services": ("service_code", "SVC"),
    "inventory": ("sku", "MAT"),
    "jobs": ("job_code", "JOB"),
}
search_fields = {
    "customers": "full_name company_name phone city customer_code",
    "employees": "full_name phone employee_code role",
    "inventory": "sku name category supplier_name",
    "services": "name service_code",
    "jobs": "job_code title",
    "invoices": "invoice_number",
    "quotations": "quotation_number",
    "appointments": "title",
    "payments": "payment_number",
}
active_tables = {
    "customers",
    "employees",
    "services",
    "inventory",
    "service_categories",
}
refs = {
    "skill_id": "skills",
    "required_skill_id": "skills",
    "category_id": "service_categories",
    "service_id": "services",
    "employee_id": "employees",
    "inventory_id": "inventory",
    "customer_id": "customers",
    "job_id": "jobs",
}


def validate_refs(db, data):
    for key, table in refs.items():
        if data.get(key):
            row = db.one(table, data[key])
            if row.get("is_active") is False:
                raise HTTPException(409, "Related record is inactive.")


open_invoice_statuses = ("issued", "pending", "partially_paid", "overdue")


def business_today(db):
    return (
        datetime.now(ZoneInfo(db.one("organizations", db.org)["timezone"]))
        .date()
        .isoformat()
    )


def view(table, row, today=None):
    row = public(row)
    if table == "organizations":
        row.pop("id", None)
    if table == "invoices" and today:
        row["is_overdue"] = (
            row["status"] in open_invoice_statuses
            and row["due_date"] < today
            and row["balance_due"] > 0
        )
        if row["is_overdue"]:
            row["status"] = "overdue"
    if table == "inventory":
        row["free_stock"] = Decimal(str(row["quantity_available"])) - Decimal(
            str(row["quantity_reserved"])
        )
    return row


def register(table, *, detail=True, create=True, patch=True, delete=False):
    path = "/" + table.replace("_", "-")

    def listing(
        db: DB,
        search: str = Query("", max_length=100),
        page: int = Query(1, ge=1),
        page_size: int = Query(25, ge=1, le=100),
        status: str | None = None,
        active: bool | None = None,
        category: str | None = None,
        start: AwareDatetime | None = None,
        end: AwareDatetime | None = None,
    ):
        q = db.select(table, count="exact")
        today = business_today(db) if table == "invoices" else None
        if search.strip():
            # Quoted PostgREST filter values protect commas and parentheses.
            term = re.sub(r"[^\w @+.-]", " ", search.strip()).replace("_", r"\_")
            q = q.or_(
                ",".join(
                    f'{k}.ilike."*{term}*"'
                    for k in search_fields.get(table, "name").split()
                )
            )
        if active is not None and table in active_tables:
            q = q.eq("is_active", active)
        if status and table in {
            "employees",
            "jobs",
            "invoices",
            "quotations",
            "appointments",
            "payments",
        }:
            if table == "invoices" and status == "overdue":
                q = (
                    q.in_("status", open_invoice_statuses)
                    .lt("due_date", today)
                    .gt("balance_due", 0)
                )
            elif table == "invoices" and status in open_invoice_statuses:
                q = q.eq("status", status).gte("due_date", today)
            else:
                q = q.eq(
                    {
                        "employees": "availability_status",
                        "payments": "payment_status",
                    }.get(table, "status"),
                    status,
                )
        if category and table in {"inventory", "services"}:
            q = q.eq("category" if table == "inventory" else "category_id", category)
        if table == "appointments":
            if start and end and end <= start:
                raise HTTPException(422, "End must follow start.")
            if start:
                q = q.gt("scheduled_end", start.isoformat())
            if end:
                q = q.lt("scheduled_start", end.isoformat())
        result = (
            q.order("created_at", desc=True)
            .order("id")
            .range((page - 1) * page_size, page * page_size - 1)
            .execute()
        )
        return {
            "items": [view(table, row, today) for row in result.data],
            "total": result.count,
            "page": page,
            "page_size": page_size,
        }

    router.add_api_route(path, listing, methods=["GET"], name="List " + table)
    if detail:

        def retrieve(id: UUID, db: DB):
            row = view(
                table,
                db.one(table, id),
                business_today(db) if table == "invoices" else None,
            )
            for parent, child, fk in [
                ("customers", "jobs", "customer_id"),
                ("employees", "job_assignments", "employee_id"),
                ("quotations", "quotation_items", "quotation_id"),
                ("invoices", "invoice_items", "invoice_id"),
            ]:
                if parent == table:
                    row[child] = public(db.rows(child, **{fk: id}))
            return row

        router.add_api_route(
            path + "/{id}", retrieve, methods=["GET"], name="Get " + table
        )
    if create:
        schema = model(table)

        def insert(body: Input, db: DB):
            data = payload(body)
            validate_refs(db, data)
            if table in codes:
                field, prefix = codes[table]
                data[field] = prefix + "-" + uuid4().hex.upper()
            if table == "jobs":
                return public(db.rpc("create_job", p_data=data))
            if table == "appointments" and data.get("employee_id"):
                available(db, data["employee_id"])
            return view(table, db.add(table, data))

        insert.__annotations__["body"] = schema
        router.add_api_route(
            path, insert, methods=["POST"], status_code=201, name="Create " + table
        )
    if patch:
        schema_patch = model(table, True)

        def change(id: UUID, body: Input, db: DB):
            data = payload(body)
            if not data:
                raise HTTPException(422, "Supply at least one field.")
            validate_refs(db, data)
            if table == "appointments":
                old = db.one(table, id)
                if old["status"] in ("cancelled", "completed"):
                    raise HTTPException(409, "Appointment is closed.")
                employee = data.get("employee_id", old["employee_id"])
                if employee and data.get("status", old["status"]) in occupied:
                    available(db, employee)
                return public(
                    db.update(table, {"id": id, "updated_at": old["updated_at"]}, data)
                )
            return view(table, db.update(table, {"id": id}, data))

        change.__annotations__["body"] = schema_patch
        router.add_api_route(
            path + "/{id}", change, methods=["PATCH"], name="Update " + table
        )
    if delete:

        def deactivate(id: UUID, db: DB):
            return view(table, db.update(table, {"id": id}, {"is_active": False}))

        router.add_api_route(
            path + "/{id}", deactivate, methods=["DELETE"], name="Deactivate " + table
        )


occupied = ("scheduled", "confirmed", "in_progress")


def available(db, employee):
    row = db.one("employees", employee)
    if not row["is_active"] or row["availability_status"] != "available":
        raise HTTPException(409, "Employee is unavailable.")


@router.get("/organization")
def organization(db: DB):
    return view("organizations", db.one("organizations", db.org))


def settings(body: Input, db: DB):
    data = payload(body)
    if not data:
        raise HTTPException(422, "Supply at least one field.")
    if "currency" in data and not re.fullmatch(r"[A-Z]{3}", data["currency"]):
        raise HTTPException(422, "Currency must be a three-letter uppercase code.")
    if "timezone" in data:
        try:
            ZoneInfo(data["timezone"])
        except (ValueError, ZoneInfoNotFoundError):
            raise HTTPException(422, "Unknown timezone.") from None
    return view("organizations", db.update("organizations", {}, data))


settings.__annotations__["body"] = model("organizations", True)
router.add_api_route("/organization", settings, methods=["PATCH"])


@router.get("/inventory/alerts")
def alerts(db: DB):
    rows = [view("inventory", row) for row in db.rows("inventory") if row["is_active"]]
    return [
        dict(row, alert="out_of_stock" if not row["free_stock"] else "low_stock")
        for row in rows
        if row["free_stock"] <= Decimal(str(row["minimum_stock"]))
    ]


class Adjustment(Input):
    delta: Decimal = Field(max_digits=12, decimal_places=3)


@router.post("/inventory/{id}/adjust-stock")
def adjust(id: UUID, body: Adjustment, db: DB):
    if not body.delta:
        raise HTTPException(422, "Adjustment must be nonzero.")
    # Compare both stock counters. A concurrent adjustment or reservation must retry.
    row = db.one("inventory", id)
    qty = Decimal(str(row["quantity_available"])) + body.delta
    if qty < Decimal(str(row["quantity_reserved"])):
        raise HTTPException(409, "Insufficient free stock.")
    q = db.scope(
        "inventory", db.db.table("inventory").update({"quantity_available": str(qty)})
    )
    result = (
        q.eq("id", str(id))
        .eq("quantity_available", row["quantity_available"])
        .eq("quantity_reserved", row["quantity_reserved"])
        .execute()
    )
    if not result.data:
        raise HTTPException(409, "Stock changed. Refresh and retry.")
    return view("inventory", result.data[0])


@router.get("/schedule/availability")
def slots(start: AwareDatetime, end: AwareDatetime, db: DB):
    if end <= start:
        raise HTTPException(422, "End must follow start.")
    busy = {
        r["employee_id"]
        for r in db.rows("appointments")
        if r["status"] in occupied
        and datetime.fromisoformat(r["scheduled_start"]) < end
        and datetime.fromisoformat(r["scheduled_end"]) > start
    }
    return [
        public(r)
        for r in db.rows("employees")
        if r["id"] not in busy
        and r["is_active"]
        and r["availability_status"] == "available"
    ]


@router.post("/appointments/{id}/cancel")
def cancel(id: UUID, db: DB):
    row = db.one("appointments", id)
    if row["status"] == "completed":
        raise HTTPException(409, "Appointment is complete.")
    return public(
        db.update(
            "appointments",
            {"id": id, "updated_at": row["updated_at"]},
            {"status": "cancelled"},
        )
    )


for t in (
    "customers",
    "employees",
    "services",
    "inventory",
    "jobs",
    "appointments",
    "skills",
    "service_categories",
    "quotations",
    "invoices",
    "payments",
):
    finance = t in ("quotations", "invoices", "payments")
    register(
        t,
        detail=t not in ("skills", "service_categories", "payments"),
        create=not finance,
        patch=not finance and t != "skills",
        delete=t in ("customers", "employees", "services", "inventory"),
    )


def relation(parent, suffix, table, parent_key, child_key=None):
    path = "/" + parent + "/{id}/" + suffix

    def listing(id: UUID, db: DB):
        db.one(parent, id)
        return public(db.rows(table, **{parent_key: id}))

    router.add_api_route(path, listing, methods=["GET"], name="List " + table)
    if table == "payments":
        return

    def insert(id: UUID, body: Input, db: DB):
        db.one(parent, id)
        data = payload(body)
        validate_refs(db, data)
        if table in ("job_assignments", "job_materials"):
            return public(
                db.rpc(
                    "assign" if table == "job_assignments" else "reserve",
                    p_job=str(id),
                    p_data=data,
                )
            )
        return public(db.add(table, {**data, parent_key: str(id)}))

    insert.__annotations__["body"] = model(table)
    router.add_api_route(
        path, insert, methods=["POST"], status_code=201, name="Add " + table
    )
    if child_key:

        def change(id: UUID, child: UUID, body: Input, db: DB):
            data = payload(body)
            if not data:
                raise HTTPException(422, "Supply at least one field.")
            return public(db.update(table, {parent_key: id, child_key: child}, data))

        def remove(id: UUID, child: UUID, db: DB):
            q = db.scope(table, db.db.table(table).delete())
            return public(
                first(
                    q.eq(parent_key, str(id)).eq(child_key, str(child)).execute().data
                )
            )

        change.__annotations__["body"] = model(table, True)
        router.add_api_route(
            path + "/{child}", change, methods=["PATCH"], name="Edit " + table
        )
        router.add_api_route(
            path + "/{child}", remove, methods=["DELETE"], name="Unlink " + table
        )


relation("employees", "skills", "employee_skills", "employee_id", "skill_id")
relation("services", "materials", "service_materials", "service_id", "inventory_id")
relation("jobs", "materials", "job_materials", "job_id")
relation("jobs", "assignments", "job_assignments", "job_id")
relation("jobs", "updates", "job_updates", "job_id")
relation("invoices", "payments", "payments", "invoice_id")
