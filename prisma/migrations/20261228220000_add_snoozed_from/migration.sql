-- When a reminder that was put off was to ring in the first place.
ALTER TABLE "Reminder" ADD COLUMN "snoozedFrom" TIMESTAMP(3);
