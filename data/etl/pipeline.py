"""Copies changed rows from the application's database and builds the marts. Runs in Airflow and from a terminal.

    python -m etl.pipeline run            rows changed since the last run
    python -m etl.pipeline run --since 2026-10-01T00:00:00Z
    python -m etl.pipeline run --full     empties raw and copies everything
"""

import argparse
import json
import os
import tempfile
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg2
from psycopg2 import sql

ROOT = Path(__file__).resolve().parent.parent
TABLES = json.loads((ROOT / "etl" / "extract.json").read_text(encoding="utf-8"))
# A transaction can be saved minutes after the time that it wrote into updated_at. Reading a little of the past again finds it.
OVERLAP = timedelta(minutes=10)


class CheckFailed(Exception):
    """The data breaks a rule. Trying again does not help."""


@contextmanager
def connect(variable):
    connection = psycopg2.connect(os.environ[variable], connect_timeout=10, options="-c timezone=UTC")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def record(run_id, step, started, succeeded, detail):
    """Outside the transaction of the step, so that a failure is written down too."""
    with connect("WAREHOUSE_DATABASE_URL") as warehouse, warehouse.cursor() as to:
        to.execute(
            "INSERT INTO etl.runs VALUES (%s, %s, %s, clock_timestamp(), %s, %s) ON CONFLICT (run_id, step) DO UPDATE"
            " SET started_at = excluded.started_at, finished_at = excluded.finished_at, succeeded = excluded.succeeded, detail = excluded.detail",
            (run_id, step, started, succeeded, json.dumps(detail)),
        )


def step(name, work):
    def run(run_id, *args, **options):
        started = datetime.now(timezone.utc)
        try:
            detail = work(*args, **options)
        except Exception as error:
            record(run_id, name, started, False, {"error": f"{type(error).__name__}: {error}"[:2000]})
            raise
        record(run_id, name, started, True, detail)
        return detail

    return run


def copy_table(read, to, name, table, since):
    """Copies the changed rows of one table and returns how many were new or different."""
    columns = sql.SQL(", ").join(map(sql.Identifier, table["columns"]))
    source = sql.SQL(table.get("from", f"public.{name}"))
    target = sql.Identifier("raw", name)
    changed = read.mogrify(table["changed"], {"since": since}).decode()
    with tempfile.SpooledTemporaryFile(max_size=32 * 1024 * 1024) as rows:
        read.copy_expert(sql.SQL("COPY (SELECT {} FROM {} WHERE {}) TO STDOUT").format(columns, source, sql.SQL(changed)), rows)
        rows.seek(0)
        to.execute(sql.SQL("CREATE TEMP TABLE incoming (LIKE {}) ON COMMIT DROP").format(target))
        to.copy_expert(sql.SQL("COPY incoming ({}) FROM STDIN").format(columns), rows)
    others = [c for c in table["columns"] if c not in table["key"]]
    to.execute(
        sql.SQL("INSERT INTO {target} AS old ({columns}) SELECT {columns} FROM incoming ON CONFLICT ({key}) DO UPDATE SET {changes} WHERE ({before}) IS DISTINCT FROM ({after})").format(
            target=target, columns=columns, key=sql.SQL(", ").join(map(sql.Identifier, table["key"])),
            changes=sql.SQL(", ").join(sql.SQL("{0} = excluded.{0}").format(sql.Identifier(c)) for c in others),
            before=sql.SQL(", ").join(sql.Identifier("old", c) for c in others), after=sql.SQL(", ").join(sql.Identifier("excluded", c) for c in others),
        )
    )
    written = to.rowcount
    to.execute("DROP TABLE incoming")
    return written


def _extract(since=None, full=False):
    # The warehouse is locked before the source is read. Otherwise an older picture could overwrite a newer one.
    with connect("WAREHOUSE_DATABASE_URL") as warehouse, warehouse.cursor() as to:
        to.execute("SELECT pg_advisory_xact_lock(1)")
        to.execute("SELECT extracted_at FROM etl.watermark")
        last = to.fetchone()
        if full or not last:
            since = datetime(1970, 1, 1, tzinfo=timezone.utc)
        else:
            # Never later than the last run: a gap would stay open for good.
            since = min(since or last[0], last[0] - OVERLAP)
        if full:
            to.execute(sql.SQL("TRUNCATE {}").format(sql.SQL(", ").join(sql.Identifier("raw", name) for name in TABLES)))
        with connect("SOURCE_DATABASE_URL") as source:
            # One picture of all tables, so that a task never arrives without its project.
            source.set_session(isolation_level="REPEATABLE READ", readonly=True)
            with source.cursor() as read:
                read.execute("SELECT now()")
                now = read.fetchone()[0]
                rows = {name: copy_table(read, to, name, table, since) for name, table in TABLES.items()}
        to.execute("INSERT INTO etl.watermark (extracted_at) VALUES (%s) ON CONFLICT (only_row) DO UPDATE SET extracted_at = excluded.extracted_at", (now,))
        return {"since": since.isoformat(), "extracted_at": now.isoformat(), "written": rows}


def _transform():
    """Builds, checks and publishes in one transaction. If a check fails, nobody ever sees the new numbers."""
    with connect("WAREHOUSE_DATABASE_URL") as warehouse, warehouse.cursor() as to:
        to.execute("SELECT pg_advisory_xact_lock(1)")
        for name in ("1_staging.sql", "2_marts.sql", "3_checks.sql"):
            to.execute((ROOT / "sql" / name).read_text(encoding="utf-8"))
        checks = to.fetchall()
        broken = {rule: count for rule, count in checks if count}
        if broken:
            raise CheckFailed("; ".join(f"{rule}: {count} broken" for rule, count in broken.items()))
        to.execute("INSERT INTO marts.refresh (extracted_at) SELECT extracted_at FROM etl.watermark ON CONFLICT (only_row) DO UPDATE SET extracted_at = excluded.extracted_at")
        return {"checks": len(checks)}


extract = step("extract", _extract)
transform = step("transform", _transform)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["run", "extract", "transform"])
    parser.add_argument("--since", type=datetime.fromisoformat)
    parser.add_argument("--full", action="store_true")
    args = parser.parse_args()
    run_id = f"manual-{uuid.uuid4()}"
    if args.since and not args.since.tzinfo:
        parser.error("--since needs a time zone, for example 2026-10-01T00:00:00Z")
    if args.command in ("run", "extract"):
        print(json.dumps(extract(run_id, since=args.since, full=args.full)))
    if args.command in ("run", "transform"):
        print(json.dumps(transform(run_id)))


if __name__ == "__main__":
    main()
