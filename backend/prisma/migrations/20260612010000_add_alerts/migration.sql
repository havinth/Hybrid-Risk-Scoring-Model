CREATE TABLE "AlertRecipient" (
  "id" SERIAL NOT NULL,
  "projectId" INTEGER NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AlertRecipient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AlertEvent" (
  "id" SERIAL NOT NULL,
  "projectId" INTEGER NOT NULL,
  "dependencyId" INTEGER,
  "remediationTaskId" INTEGER,
  "alertType" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "packageName" TEXT NOT NULL,
  "currentVersion" TEXT,
  "ecosystem" TEXT,
  "osvId" TEXT,
  "cveId" TEXT,
  "subject" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "recipients" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "errorMessage" TEXT,
  "read" BOOLEAN NOT NULL DEFAULT false,
  "dedupeKey" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AlertEvent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AlertRecipient"
  ADD CONSTRAINT "AlertRecipient_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AlertEvent"
  ADD CONSTRAINT "AlertEvent_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "AlertRecipient_projectId_idx" ON "AlertRecipient"("projectId");
CREATE UNIQUE INDEX "AlertRecipient_projectId_email_key" ON "AlertRecipient"("projectId", "email");

CREATE INDEX "AlertEvent_projectId_idx" ON "AlertEvent"("projectId");
CREATE INDEX "AlertEvent_status_idx" ON "AlertEvent"("status");
CREATE INDEX "AlertEvent_read_idx" ON "AlertEvent"("read");
CREATE INDEX "AlertEvent_alertType_idx" ON "AlertEvent"("alertType");
CREATE UNIQUE INDEX "AlertEvent_projectId_dedupeKey_key" ON "AlertEvent"("projectId", "dedupeKey");
