ALTER TABLE "ThreatIntelFinding"
  ADD COLUMN "analystNote" TEXT,
  ADD COLUMN "manualPriority" TEXT,
  ADD COLUMN "manualSlaDays" INTEGER,
  ADD COLUMN "manualEscalationReason" TEXT;
