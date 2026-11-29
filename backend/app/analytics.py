from collections import Counter
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo
from fastapi import APIRouter
from .resources import DB, alerts
from .database import public

router = APIRouter(prefix="/api")


def money(value):
    return Decimal(str(value))


def local_date(row, key, zone):
    return datetime.fromisoformat(row[key]).astimezone(zone).date()


def zone_for(db):
    return ZoneInfo(db.one("organizations", db.org)["timezone"])


@router.get("/analytics/revenue")
def revenue(db: DB):
    zone = zone_for(db)
    today = datetime.now(zone).date()
    series = Counter()
    for row in db.rows("payments", payment_status="completed"):
        series[local_date(row, "payment_date", zone).isoformat()] += money(
            row["amount"]
        )
    invoices = db.rows("invoices")
    return {
        "daily": dict(sorted(series.items())),
        "monthly_revenue": sum(
            v for k, v in series.items() if k[:7] == today.isoformat()[:7]
        ),
        "outstanding": sum(
            money(r["balance_due"])
            for r in invoices
            if r["status"] not in ("cancelled", "draft", "paid")
        ),
    }


@router.get("/analytics/jobs")
def jobs(db: DB):
    rows = db.rows("jobs")
    zone = zone_for(db)
    return {
        "by_status": Counter(r["status"] for r in rows),
        "daily_completed": Counter(
            local_date(r, "completed_at", zone).isoformat()
            for r in rows
            if r["completed_at"] and r["status"] == "completed"
        ),
    }


@router.get("/analytics/employees")
def employees(db: DB):
    counts = Counter(
        r["employee_id"]
        for r in db.rows("job_assignments")
        if r["status"] in ("assigned", "accepted", "in_progress")
    )
    return [
        {"id": r["id"], "name": r["full_name"], "active_assignments": counts[r["id"]]}
        for r in db.rows("employees")
    ]


@router.get("/analytics/inventory")
def inventory(db: DB):
    usage = Counter()
    for row in db.rows("job_materials"):
        if row["quantity_used"]:
            usage[row["inventory_id"]] += money(row["quantity_used"])
    return {
        "alerts": alerts(db),
        "usage": [
            {"inventory_id": key, "quantity_used": qty} for key, qty in usage.items()
        ],
    }


@router.get("/dashboard/recent-jobs")
def recent_jobs(db: DB):
    return public(
        db.select("jobs").order("created_at", desc=True).limit(8).execute().data
    )


@router.get("/dashboard/recent-activity")
def activity(db: DB):
    events = []
    for table, key in (
        ("job_updates", "message"),
        ("appointments", "title"),
        ("invoices", "invoice_number"),
        ("payments", "payment_number"),
        ("quotations", "quotation_number"),
    ):
        for r in (
            db.select(table).order("created_at", desc=True).limit(10).execute().data
        ):
            events.append({"type": table, "label": r[key], "at": r["created_at"]})
    return sorted(events, key=lambda r: r["at"], reverse=True)[:10]


@router.get("/dashboard/summary")
def summary(db: DB):
    stats = jobs(db)["by_status"]
    team = db.rows("employees")
    amounts = revenue(db)
    return {
        "customers": len(db.rows("customers")),
        "employees": len(team),
        "available_employees": sum(
            r["is_active"] and r["availability_status"] == "available" for r in team
        ),
        "active_jobs": sum(
            v for k, v in stats.items() if k not in ("cancelled", "completed")
        ),
        "completed_jobs": stats["completed"],
        "pending_jobs": stats["pending"],
        "scheduled_appointments": sum(
            r["status"] in ("scheduled", "confirmed", "in_progress")
            for r in db.rows("appointments")
        ),
        "monthly_revenue": amounts["monthly_revenue"],
        "outstanding": amounts["outstanding"],
        "low_stock": len(alerts(db)),
    }
