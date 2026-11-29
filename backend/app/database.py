
from functools import lru_cache
from pathlib import Path
import os

import httpx
from dotenv import load_dotenv
from fastapi import HTTPException
from supabase import create_client, ClientOptions


load_dotenv(
    Path(__file__).resolve().parents[1] / ".env"
)


def configuration():
    return tuple(
        os.getenv(key, "").strip()
        for key in (
            "SUPABASE_URL",
            "SUPABASE_KEY",
            "SUPABASE_ANON_KEY",
        )
    )


@lru_cache
def client():
    url, key, _ = configuration()

    if not url or not key:
        raise HTTPException(
            503,
            "Database configuration unavailable."
        )

    # Use HTTP/1.1 to avoid HTTP/2 stream
    # and connection-state protocol errors.
    http_client = httpx.Client(
        http1=True,
        http2=False,
        timeout=httpx.Timeout(30.0),
        limits=httpx.Limits(
            max_connections=20,
            max_keepalive_connections=10,
            keepalive_expiry=15.0,
        ),
    )

    return create_client(
        url,
        key,
        options=ClientOptions(
            httpx_client=http_client,
        ),
    )


def auth_client():
    url, _, anon_key = configuration()

    if not url or not anon_key:
        raise HTTPException(
            503,
            "Authentication configuration unavailable."
        )

    # Separate client for each authentication operation.
    return create_client(url, anon_key)


class Store:

    def __init__(self, org):
        self.org = str(org)
        self.db = client()

    def scope(self, table, query):
        return query.eq(
            "id" if table == "organizations"
            else "organization_id",
            self.org,
        )

    def select(self, table, count=None):
        return self.scope(
            table,
            self.db.table(table).select(
                "*", count=count
            ),
        )

    def rows(self, table, **filters):
        result = []

        while True:
            q = self.select(table)

            for key, val in filters.items():
                q = q.eq(key, str(val))

            key = (
                "employee_id,skill_id"
                if table == "employee_skills"
                else "id"
            )

            for field in key.split(","):
                q = q.order(field)

            batch = (
                q.range(
                    len(result),
                    len(result) + 499
                )
                .execute()
                .data
            )

            result.extend(batch)

            if len(batch) < 500:
                return result

    def one(self, table, id):
        rows = (
            self.select(table)
            .eq("id", str(id))
            .limit(1)
            .execute()
            .data
        )

        return first(rows)

    def add(self, table, data):
        return first(
            self.db.table(table)
            .insert({
                **data,
                "organization_id": self.org
            })
            .execute()
            .data
        )

    def update(self, table, filters, data):
        if "organization_id" in data:
            raise HTTPException(
                400,
                "Organization cannot be changed."
            )

        q = self.scope(
            table,
            self.db.table(table).update(data)
        )

        for key, value in filters.items():
            q = q.eq(key, str(value))

        return first(q.execute().data)

    def rpc(self, name, **params):
        return (
            self.db.rpc(
                "workos_" + name,
                {**params, "p_org": self.org}
            )
            .execute()
            .data
        )


def first(rows):
    if not rows:
        raise HTTPException(
            404,
            "Record unavailable in this workspace."
        )

    return rows[0]


def organization_context():
    raise HTTPException(
        503,
        "Authenticated organization required."
    )


def store():
    # Legacy business routes remain disabled
    # until authenticated dependencies are integrated.
    return Store(organization_context())


def public(value):
    if isinstance(value, list):
        return [public(row) for row in value]

    if isinstance(value, dict):
        return {
            key: public(val)
            for key, val in value.items()
            if key != "organization_id"
        }

    return value
