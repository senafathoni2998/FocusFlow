-- How often a task that was due was given a later date.
ALTER TABLE "Task" ADD COLUMN "postponed" INTEGER NOT NULL DEFAULT 0;
