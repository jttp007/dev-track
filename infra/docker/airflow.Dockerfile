# Airflow with a PostgreSQL driver, the pipeline and its SQL. Build from the repository root.
FROM apache/airflow:slim-3.4.1-python3.13
RUN pip install --no-cache-dir "apache-airflow==${AIRFLOW_VERSION}" psycopg2-binary asyncpg \
  --constraint "https://raw.githubusercontent.com/apache/airflow/constraints-${AIRFLOW_VERSION}/constraints-3.13.txt"
COPY data/dags /opt/airflow/dags
COPY data/etl /opt/devtrack/etl
COPY data/sql /opt/devtrack/sql
COPY data/tests /opt/devtrack/tests
ENV PYTHONPATH=/opt/devtrack
WORKDIR /opt/devtrack
