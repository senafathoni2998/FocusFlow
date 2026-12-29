-- Time for tasks on each day of the week, in minutes, Sunday first.
ALTER TABLE "User" ADD COLUMN "dayMinutes" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
