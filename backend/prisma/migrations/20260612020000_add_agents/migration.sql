CREATE TABLE "Agent" (
  "id" SERIAL NOT NULL,
  "projectId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "tokenPrefix" TEXT,
  "machineName" TEXT,
  "sourceApp" TEXT,
  "status" TEXT NOT NULL DEFAULT 'offline',
  "lastSeenAt" TIMESTAMP(3),
  "lastScanAt" TIMESTAMP(3),
  "scanCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Agent"
  ADD CONSTRAINT "Agent_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "Agent_projectId_idx" ON "Agent"("projectId");
CREATE INDEX "Agent_status_idx" ON "Agent"("status");
