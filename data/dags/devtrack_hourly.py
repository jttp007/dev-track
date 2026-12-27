"""Every hour: copy what changed in DevTrack, then build and check the marts."""

from datetime import datetime, timedelta

from airflow.sdk import Param, dag, task
from airflow.sdk.exceptions import AirflowFailException

from etl import pipeline


@dag(
    schedule="0 * * * *",
    start_date=datetime(2026, 1, 1),
    # The pipeline remembers how far it has read, so a missed hour needs no run of its own.
    catchup=False,
    max_active_runs=1,
    default_args={"retries": 2, "retry_delay": timedelta(minutes=1), "execution_timeout": timedelta(minutes=10)},
    params={
        "since": Param(None, type=["null", "string"], format="date-time", description="Read everything again that changed after this time. Empty: since the last run."),
        "full": Param(False, type="boolean", description="Empty the raw copies and read everything again."),
    },
    tags=["devtrack"],
    doc_md=__doc__,
)
def devtrack_hourly():
    @task
    def extract(params=None, run_id=None):
        since = params["since"] and datetime.fromisoformat(params["since"])
        return pipeline.extract(run_id, since=since, full=params["full"])

    @task
    def build_and_check(run_id=None):
        try:
            return pipeline.transform(run_id)
        except pipeline.CheckFailed as error:
            # The same data fails again, so there is no second attempt.
            raise AirflowFailException(str(error)) from error

    extract() >> build_and_check()


devtrack_hourly()
