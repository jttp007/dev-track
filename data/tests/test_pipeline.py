"""Runs against a seeded copy of the application's schema. Start it with: npm run test:data"""

import os
import unittest
import uuid
from datetime import datetime, timedelta, timezone

import psycopg2

from etl import pipeline

MARTS = ("dim_project", "fct_task_flow", "fct_sprint", "fct_deployment", "fct_released_commit", "fct_project_daily")


def query(variable, text, *values):
    with pipeline.connect(variable) as connection, connection.cursor() as cursor:
        cursor.execute(text, values or None)
        return cursor.fetchall() if cursor.description else cursor.rowcount


def fingerprint(schema="marts", tables=MARTS):
    return {t: query("WAREHOUSE_DATABASE_URL", f"SELECT count(*), md5(string_agg(x::text, '|' ORDER BY x::text)) FROM {schema}.{t} x")[0] for t in tables}


def raw():
    return fingerprint("raw", pipeline.TABLES)


def run(**options):
    run_id = str(uuid.uuid4())
    extracted = pipeline.extract(run_id, **options)
    pipeline.transform(run_id)
    return extracted


class PipelineTest(unittest.TestCase):
    def setUp(self):
        run(full=True)

    def test_copies_every_table_and_a_second_run_changes_nothing(self):
        for name, table in pipeline.TABLES.items():
            count = f"SELECT count({table['key'][0]}) FROM {table.get('from', name)}"
            self.assertEqual(query("SOURCE_DATABASE_URL", count), query("WAREHOUSE_DATABASE_URL", f"SELECT count(*) FROM raw.{name}"), name)
        self.assertGreater(query("WAREHOUSE_DATABASE_URL", "SELECT count(*) FROM marts.fct_task_flow")[0][0], 50)
        before = fingerprint()
        again = run()
        self.assertEqual(sum(again["written"].values()), 0)
        self.assertEqual(sum(run(full=True)["written"].values()), sum(n for n, _ in raw().values()))
        self.assertEqual(fingerprint(), before)

    def test_a_change_arrives_with_the_next_run(self):
        [(task,)] = query("WRITER_DATABASE_URL", "SELECT id FROM tasks LIMIT 1")
        query("WRITER_DATABASE_URL", "UPDATE tasks SET estimate = 99, updated_at = now() WHERE id = %s", task)
        self.assertEqual(run()["written"]["tasks"], 1)
        self.assertEqual(query("WAREHOUSE_DATABASE_URL", "SELECT estimate FROM marts.fct_task_flow WHERE task_id = %s", task), [(99,)])

    def test_a_row_that_was_saved_late_is_found(self):
        late = psycopg2.connect(os.environ["WRITER_DATABASE_URL"])
        with late.cursor() as cursor:
            cursor.execute("SELECT id FROM tasks ORDER BY id DESC LIMIT 1")
            [task] = cursor.fetchone()
            cursor.execute("UPDATE tasks SET estimate = 77, updated_at = now() - interval '5 minutes' WHERE id = %s", (task,))
            # This run looks while the change is still invisible, and moves on to a later time.
            self.assertEqual(run()["written"]["tasks"], 0)
        late.commit()
        late.close()
        self.assertEqual(run()["written"]["tasks"], 1)

    def test_reading_90_days_again_repairs_them_and_equals_a_complete_reload(self):
        since = datetime.now(timezone.utc) - timedelta(days=90)
        # Half of the tasks did not change for a long time. The repair must not need them, and must not lose them.
        query("WRITER_DATABASE_URL", "UPDATE tasks SET updated_at = now() - interval '200 days' WHERE number % 2 = 0")
        run(full=True)
        complete = fingerprint()
        old = query("WAREHOUSE_DATABASE_URL", "SELECT count(*) FROM raw.tasks WHERE updated_at < %s", since)[0][0]
        self.assertGreater(old, 20)
        self.assertGreater(query("WAREHOUSE_DATABASE_URL", "UPDATE raw.tasks SET estimate = 1000 WHERE updated_at >= %s", since), 0)
        query("WAREHOUSE_DATABASE_URL", "DELETE FROM raw.status_events WHERE occurred_at >= %s", since)
        query("WAREHOUSE_DATABASE_URL", "DELETE FROM raw.deployments WHERE updated_at >= %s", since)
        result = run(since=since)
        self.assertEqual(fingerprint(), complete)
        self.assertEqual(result["written"]["tasks"], query("WAREHOUSE_DATABASE_URL", "SELECT count(*) FROM raw.tasks")[0][0] - old)

    def test_a_later_start_than_the_last_run_leaves_no_gap(self):
        [(last,)] = query("WAREHOUSE_DATABASE_URL", "SELECT extracted_at FROM etl.watermark")
        self.assertLess(datetime.fromisoformat(run(since=last + timedelta(days=1))["since"]), last)

    def test_a_failed_check_keeps_the_old_marts_and_is_written_down(self):
        before, age = fingerprint(), query("READER_DATABASE_URL", "SELECT extracted_at FROM marts.refresh")
        query("WAREHOUSE_DATABASE_URL", "UPDATE raw.tasks SET status = 'CANCELED' WHERE status = 'DONE'")
        run_id = str(uuid.uuid4())
        with self.assertRaisesRegex(pipeline.CheckFailed, "The last event of a task says the same as the task"):
            pipeline.transform(run_id)
        self.assertEqual(fingerprint(), before)
        self.assertEqual(query("READER_DATABASE_URL", "SELECT extracted_at FROM marts.refresh"), age)
        [(succeeded, error)] = query("WAREHOUSE_DATABASE_URL", "SELECT succeeded, detail->>'error' FROM etl.runs WHERE run_id = %s", run_id)
        self.assertFalse(succeeded)
        self.assertIn("CheckFailed", error)

    def test_roles_see_only_what_they_need(self):
        refused = psycopg2.errors.InsufficientPrivilege
        for text in ("SELECT password_hash FROM users", "SELECT email FROM users", "SELECT * FROM sessions", "SELECT body FROM comments", "SELECT data FROM activity_events", "SELECT title FROM tasks",
                     "SELECT description FROM tasks", "SELECT token_hash FROM ingestion_tokens", "SELECT subject FROM deployment_commits", "SELECT run_url FROM deployments"):
            with self.subTest(text), self.assertRaises(refused):
                query("SOURCE_DATABASE_URL", text)
        with self.assertRaises((refused, psycopg2.errors.ReadOnlySqlTransaction)):
            query("SOURCE_DATABASE_URL", "UPDATE tasks SET estimate = 1")
        query("READER_DATABASE_URL", "SELECT * FROM marts.fct_sprint")
        for text in ("SELECT * FROM raw.tasks", "SELECT * FROM etl.runs", "DELETE FROM marts.fct_sprint"):
            with self.subTest(text), self.assertRaises((refused, psycopg2.errors.ReadOnlySqlTransaction)):
                query("READER_DATABASE_URL", text)


if __name__ == "__main__":
    unittest.main()
