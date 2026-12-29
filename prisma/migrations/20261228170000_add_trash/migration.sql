-- What a deleted task was, so that deleting one can be taken back.
CREATE TABLE "Trash" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tasks" JSONB NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Trash_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Trash_userId_deletedAt_idx" ON "Trash"("userId", "deletedAt");

ALTER TABLE "Trash" ADD CONSTRAINT "Trash_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
