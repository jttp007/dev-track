-- CreateTable
CREATE TABLE "task_status_spans" (
    "workspace_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "status" "TaskStatus" NOT NULL,
    "entered_at" TIMESTAMPTZ(3) NOT NULL,
    "exited_at" TIMESTAMPTZ(3),

    CONSTRAINT "task_status_spans_pkey" PRIMARY KEY ("task_id","position")
);

-- CreateIndex
CREATE INDEX "task_status_spans_workspace_id_status_entered_at_idx" ON "task_status_spans"("workspace_id", "status", "entered_at");

-- AddForeignKey
ALTER TABLE "task_status_spans" ADD CONSTRAINT "task_status_spans_workspace_id_task_id_fkey" FOREIGN KEY ("workspace_id", "task_id") REFERENCES "tasks"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written: a task has one current status, and time runs forward.
CREATE UNIQUE INDEX "task_status_spans_one_open" ON "task_status_spans"("task_id") WHERE "exited_at" IS NULL;
ALTER TABLE "task_status_spans" ADD CONSTRAINT "task_status_spans_ordered" CHECK ("exited_at" >= "entered_at");

-- The history already knows everything up to now. The same calculation as rebuildSpans in modules/insights/repository.ts.
INSERT INTO "task_status_spans" ("workspace_id", "task_id", "position", "status", "entered_at", "exited_at")
SELECT workspace_id, entity_id, row_number() OVER w, status, at, lead(at) OVER w
FROM (
  SELECT workspace_id, entity_id, seq, (CASE type WHEN 'task.created' THEN data->>'status' ELSE data->>'to' END)::"TaskStatus" AS status, max(occurred_at) OVER (PARTITION BY entity_id ORDER BY seq) AS at
  FROM activity_events WHERE type IN ('task.created', 'task.status_changed')
) e
WINDOW w AS (PARTITION BY entity_id ORDER BY seq);
