"""Writable fields are explicitly approved. Types and defaults come from the catalog."""

import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    create_model,
)

catalog = json.loads(
    Path(__file__).with_name("catalog.json").read_text(encoding="utf-8-sig")
)
fields = {
    "organizations": "name business_type email phone address city state country currency timezone preferred_language logo_url",
    "customers": "full_name phone company_name email alternate_phone address city state postal_code country preferred_language customer_type notes is_active",
    "employees": "full_name phone email role avatar_url availability_status employment_type joining_date hourly_rate preferred_language is_active",
    "skills": "name description",
    "employee_skills": "skill_id proficiency_level years_of_experience",
    "service_categories": "name description icon is_active",
    "services": "name category_id required_skill_id description base_price estimated_duration_minutes tax_percentage is_active",
    "inventory": "name description category unit minimum_stock purchase_price selling_price supplier_name supplier_phone storage_location is_active",
    "service_materials": "inventory_id required_quantity is_optional",
    "jobs": "customer_id service_id title description priority service_address city postal_code preferred_start_at requested_at estimated_duration_minutes estimated_amount customer_notes internal_notes",
    "job_updates": "message employee_id progress_percentage",
    "job_assignments": "employee_id assignment_role notes",
    "job_materials": "inventory_id quantity_required notes",
    "appointments": "job_id employee_id title scheduled_start scheduled_end status location notes reschedule_reason",
}


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def model(table, patch=False):
    attrs = {}
    for key in fields[table].split():
        if (
            patch
            and key in ("customer_id", "job_id", "skill_id", "inventory_id")
            or patch
            and table == "jobs"
            and key == "service_id"
        ):
            continue
        c = catalog[table][key]
        typ = c["type"]
        if c.get("choices"):
            annotation = Literal[tuple(c["choices"])]
        elif typ == "uuid":
            annotation = UUID
        elif typ.startswith("numeric"):
            digits, scale = map(int, typ[8:-1].split(","))
            annotation = Annotated[
                Decimal,
                Field(
                    ge=0,
                    max_digits=digits,
                    decimal_places=scale,
                    gt=0 if key in ("required_quantity", "quantity_required") else None,
                    le=100 if key == "tax_percentage" else None,
                ),
            ]
        elif typ == "integer":
            annotation = Annotated[
                int,
                Field(
                    ge=0 if key == "progress_percentage" else 1,
                    le=100 if key == "progress_percentage" else None,
                ),
            ]
        elif typ.startswith("timestamp"):
            annotation = AwareDatetime
        elif typ == "boolean":
            annotation = bool
        elif typ == "date":
            annotation = date
        else:
            annotation = Annotated[
                str,
                StringConstraints(
                    min_length=1,
                    max_length=4000,
                    pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$" if key == "email" else None,
                ),
            ]
        if not c["not_null"]:
            annotation = annotation | None
        attrs[key] = (annotation, None if patch or c["optional"] else ...)
    return create_model(
        table.title().replace("_", "") + ("Patch" if patch else "Create"),
        __base__=Input,
        **attrs,
    )


def payload(item):
    return item.model_dump(mode="json", exclude_unset=True)
