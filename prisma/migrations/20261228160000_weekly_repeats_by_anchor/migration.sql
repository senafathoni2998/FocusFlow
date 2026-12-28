-- Weekly repeats go by their first date from now on, as monthly and yearly ones do, so
-- that a Monday that was put off to Wednesday is followed by a Monday.
--
-- Until 0.3.0 a date that was changed on the phone or by the assistant did not reach the
-- rule, which a weekly one never showed. It would go back to the day it was on before
-- that. Those start over from the date they are on.
UPDATE "RecurrenceRule" AS r
SET "anchorDate" = COALESCE(t."dueDate", t."startDate"),
    "completedCount" = 0
FROM "Task" AS t
WHERE t."recurrenceId" = r."id"
  AND r."freq" = 'weekly'
  AND COALESCE(t."dueDate", t."startDate")
      IS DISTINCT FROM r."anchorDate" + r."completedCount" * r."interval" * INTERVAL '7 days';
