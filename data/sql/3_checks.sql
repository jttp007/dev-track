-- Each line names a rule and counts what breaks it. One broken rule stops the run, and the previous marts stay.
SELECT 'Every task that counts is in the mart' AS rule, count(*) AS broken FROM staging.tasks t LEFT JOIN marts.fct_task_flow f ON f.task_id = t.id WHERE f.task_id IS NULL
UNION ALL SELECT 'Every task belongs to a known project', count(*) FROM raw.tasks t LEFT JOIN raw.projects p ON p.id = t.project_id WHERE p.id IS NULL
UNION ALL SELECT 'The last event of a task says the same as the task', count(*) FROM raw.tasks t LEFT JOIN staging.status_spans s ON s.task_id = t.id AND s.exited_at IS NULL WHERE s.status IS DISTINCT FROM t.status
UNION ALL SELECT 'A finished task has a date', count(*) FROM marts.fct_task_flow WHERE status = 'DONE' AND completed_on IS NULL
UNION ALL SELECT 'No time is negative', (SELECT count(*) FROM marts.fct_task_flow WHERE least(cycle_hours, backlog_hours, todo_hours, in_progress_hours, in_review_hours) < 0) + (SELECT count(*) FROM marts.fct_deployment WHERE restore_hours < 0)
UNION ALL SELECT 'Tasks in a sprint equal tasks out plus open tasks', count(*) FROM marts.fct_sprint WHERE planned + carried_over + added_later <> completed + spilled + dropped + still_open
UNION ALL SELECT 'Each day adds up to the finished tasks', count(*) FROM (SELECT project_id, sum(finished) AS n FROM marts.fct_project_daily GROUP BY 1) d
  FULL JOIN (SELECT project_id, count(completed_on) AS n FROM marts.fct_task_flow GROUP BY 1) f USING (project_id) WHERE d.n IS DISTINCT FROM f.n
UNION ALL SELECT 'Open work today equals the open tasks', count(*) FROM (SELECT DISTINCT ON (project_id) project_id, open_at_end AS n FROM marts.fct_project_daily ORDER BY project_id, date DESC) d
  FULL JOIN (SELECT project_id, count(*) FILTER (WHERE status NOT IN ('DONE', 'CANCELED')) AS n FROM marts.fct_task_flow GROUP BY 1) f USING (project_id) WHERE d.n IS DISTINCT FROM f.n;
