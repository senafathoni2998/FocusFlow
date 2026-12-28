-- How long a session of each kind is, and how much focus is enough for a day.
ALTER TABLE "User"
  ADD COLUMN "focusMin" INTEGER NOT NULL DEFAULT 25,
  ADD COLUMN "shortBreakMin" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "longBreakMin" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN "focusGoalMin" INTEGER;
