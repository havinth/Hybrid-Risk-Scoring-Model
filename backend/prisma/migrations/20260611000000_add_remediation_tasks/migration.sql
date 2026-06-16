CREATE TABLE "RemediationTask" (
  "id" SERIAL NOT NULL,
  "projectId" INTEGER NOT NULL,
  "dependencyId" INTEGER,
  "packageName" TEXT NOT NULL,
  "currentVersion" TEXT NOT NULL,
  "ecosystem" TEXT NOT NULL,
  "osvId" TEXT,
  "cveId" TEXT,
  "title" TEXT,
  "hybridRiskScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "riskLevel" TEXT NOT NULL,
  "priority" TEXT NOT NULL,
  "recommendedFix" TEXT,
  "mitigationSummary" TEXT,
  "status" TEXT NOT NULL DEFAULT 'Open',
  "owner" TEXT,
  "slaDays" INTEGER NOT NULL,
  "dueDate" TIMESTAMP(3),
  "acceptedUntil" TIMESTAMP(3),
  "acceptedReason" TEXT,
  "approvedBy" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "RemediationTask_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RemediationTask_projectId_idx" ON "RemediationTask"("projectId");
CREATE INDEX "RemediationTask_status_idx" ON "RemediationTask"("status");
CREATE INDEX "RemediationTask_riskLevel_idx" ON "RemediationTask"("riskLevel");
CREATE INDEX "RemediationTask_priority_idx" ON "RemediationTask"("priority");

ALTER TABLE "RemediationTask" ADD CONSTRAINT "RemediationTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
