-- The address under which a calendar app may read the dated tasks. Null = no link.
ALTER TABLE "User" ADD COLUMN "calendarToken" TEXT;

CREATE UNIQUE INDEX "User_calendarToken_key" ON "User"("calendarToken");
