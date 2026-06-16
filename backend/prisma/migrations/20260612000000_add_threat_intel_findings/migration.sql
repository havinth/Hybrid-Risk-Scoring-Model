CREATE TABLE "ThreatIntelFinding" (
  "id" SERIAL NOT NULL,
  "projectId" INTEGER NOT NULL,
  "dependencyId" INTEGER,
  "packageName" TEXT NOT NULL,
  "currentVersion" TEXT,
  "ecosystem" TEXT,
  "osvId" TEXT,
  "cveId" TEXT,
  "isKev" BOOLEAN NOT NULL DEFAULT false,
  "kevDateAdded" TIMESTAMP(3),
  "kevDueDate" TIMESTAMP(3),
  "kevKnownRansomwareUse" TEXT,
  "kevRequiredAction" TEXT,
  "kevNotes" TEXT,
  "epssScore" DOUBLE PRECISION,
  "epssPercentile" DOUBLE PRECISION,
  "exposureLevel" TEXT NOT NULL DEFAULT 'Unknown',
  "businessCriticality" TEXT NOT NULL DEFAULT 'Medium',
  "originalPriority" TEXT,
  "adjustedPriority" TEXT,
  "originalSlaDays" INTEGER,
  "adjustedSlaDays" INTEGER,
  "escalationReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ThreatIntelFinding_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ThreatIntelFinding"
  ADD CONSTRAINT "ThreatIntelFinding_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "ThreatIntelFinding_projectId_idx" ON "ThreatIntelFinding"("projectId");
CREATE INDEX "ThreatIntelFinding_cveId_idx" ON "ThreatIntelFinding"("cveId");
CREATE INDEX "ThreatIntelFinding_isKev_idx" ON "ThreatIntelFinding"("isKev");
CREATE INDEX "ThreatIntelFinding_adjustedPriority_idx" ON "ThreatIntelFinding"("adjustedPriority");
