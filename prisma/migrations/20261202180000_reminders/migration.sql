-- The Reminders module: how it reaches each person (the target and token
-- are encrypted by the app), and a ledger so each reminder is sent once.
CREATE TABLE "ReminderSettings" (
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'ntfy',
    "target" TEXT,
    "token" TEXT,
    "morningAt" TEXT DEFAULT '07:30',
    "headsUpHours" INTEGER NOT NULL DEFAULT 3,
    "quietStart" TEXT DEFAULT '22:00',
    "quietEnd" TEXT DEFAULT '07:00',
    "dailyMax" INTEGER NOT NULL DEFAULT 6,
    "lastError" TEXT,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderSettings_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "ReminderSent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReminderSent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReminderSent_userId_key_key" ON "ReminderSent"("userId", "key");
CREATE INDEX "ReminderSent_userId_sentAt_idx" ON "ReminderSent"("userId", "sentAt");

ALTER TABLE "ReminderSettings" ADD CONSTRAINT "ReminderSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReminderSent" ADD CONSTRAINT "ReminderSent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
