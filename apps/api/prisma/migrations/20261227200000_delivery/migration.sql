-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED');

-- CreateTable
CREATE TABLE "ingestion_tokens" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "last_used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingestion_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "environments" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_production" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "environments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployments" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "commit_sha" TEXT NOT NULL,
    "workflow_name" TEXT NOT NULL,
    "run_url" TEXT,
    "status" "DeploymentStatus" NOT NULL,
    "steps" JSONB NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3),
    "failure_detected_at" TIMESTAMPTZ(3),
    "recovered_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deployments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployment_commits" (
    "deployment_id" UUID NOT NULL,
    "sha" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "committed_at" TIMESTAMPTZ(3) NOT NULL,
    "subject" TEXT NOT NULL,

    CONSTRAINT "deployment_commits_pkey" PRIMARY KEY ("deployment_id","sha")
);

-- CreateTable
CREATE TABLE "deployment_tasks" (
    "workspace_id" UUID NOT NULL,
    "deployment_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,

    CONSTRAINT "deployment_tasks_pkey" PRIMARY KEY ("deployment_id","task_id")
);

-- CreateTable
CREATE TABLE "worker_heartbeats" (
    "id" TEXT NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL,
    "detail" JSONB NOT NULL,

    CONSTRAINT "worker_heartbeats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingestion_tokens_token_hash_key" ON "ingestion_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "ingestion_tokens_project_id_idx" ON "ingestion_tokens"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "environments_project_id_name_key" ON "environments"("project_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "environments_project_id_id_key" ON "environments"("project_id", "id");

-- CreateIndex
CREATE INDEX "deployments_workspace_id_started_at_id_idx" ON "deployments"("workspace_id", "started_at", "id");

-- CreateIndex
CREATE INDEX "deployments_project_id_finished_at_idx" ON "deployments"("project_id", "finished_at");

-- CreateIndex
CREATE UNIQUE INDEX "deployments_workspace_id_id_key" ON "deployments"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "deployments_project_id_source_external_id_key" ON "deployments"("project_id", "source", "external_id");

-- CreateIndex
CREATE INDEX "deployment_commits_sha_idx" ON "deployment_commits"("sha");

-- CreateIndex
CREATE INDEX "deployment_tasks_task_id_idx" ON "deployment_tasks"("task_id");

-- AddForeignKey
ALTER TABLE "ingestion_tokens" ADD CONSTRAINT "ingestion_tokens_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "projects"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "environments" ADD CONSTRAINT "environments_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "projects"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "projects"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_project_id_environment_id_fkey" FOREIGN KEY ("project_id", "environment_id") REFERENCES "environments"("project_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deployment_commits" ADD CONSTRAINT "deployment_commits_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_tasks" ADD CONSTRAINT "deployment_tasks_workspace_id_deployment_id_fkey" FOREIGN KEY ("workspace_id", "deployment_id") REFERENCES "deployments"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_tasks" ADD CONSTRAINT "deployment_tasks_workspace_id_task_id_fkey" FOREIGN KEY ("workspace_id", "task_id") REFERENCES "tasks"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: Prisma's schema cannot express these.
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_finished_at_matches_status" CHECK ((status = 'RUNNING') = (finished_at IS NULL));
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_times_ordered" CHECK (finished_at >= started_at AND failure_detected_at >= finished_at AND recovered_at >= failure_detected_at);
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_failure_needs_release" CHECK (failure_detected_at IS NULL OR status = 'SUCCEEDED');
