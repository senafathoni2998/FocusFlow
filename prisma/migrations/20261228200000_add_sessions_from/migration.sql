-- Whoever signed in before "sessionsFrom" is signed out.
ALTER TABLE "User" ADD COLUMN "sessionsFrom" TIMESTAMP(3);
