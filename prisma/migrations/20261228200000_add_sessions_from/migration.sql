-- Whoever signed in before "sessionsFrom" is signed out, but for the one of "sessionKept".
ALTER TABLE "User"
  ADD COLUMN "sessionsFrom" TIMESTAMP(3),
  ADD COLUMN "sessionKept" TIMESTAMP(3);
