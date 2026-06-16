-- DropForeignKey
ALTER TABLE "Dependency" DROP CONSTRAINT "Dependency_projectId_fkey";

-- DropForeignKey
ALTER TABLE "HybridRiskScore" DROP CONSTRAINT "HybridRiskScore_dependencyId_fkey";

-- DropForeignKey
ALTER TABLE "OrgProfile" DROP CONSTRAINT "OrgProfile_projectId_fkey";

-- DropForeignKey
ALTER TABLE "RiskWeightConfig" DROP CONSTRAINT "RiskWeightConfig_projectId_fkey";

-- DropForeignKey
ALTER TABLE "TechnicalScore" DROP CONSTRAINT "TechnicalScore_dependencyId_fkey";

-- CreateTable
CREATE TABLE "ScanEvent" (
    "id" SERIAL NOT NULL,
    "projectId" INTEGER NOT NULL,
    "sourceApp" TEXT NOT NULL,
    "inputType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "scannedCount" INTEGER NOT NULL DEFAULT 0,
    "vulnerableCount" INTEGER NOT NULL DEFAULT 0,
    "safeCount" INTEGER NOT NULL DEFAULT 0,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ScanEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScanEvent_projectId_idx" ON "ScanEvent"("projectId");

-- CreateIndex
CREATE INDEX "ScanEvent_createdAt_idx" ON "ScanEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "Dependency" ADD CONSTRAINT "Dependency_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnicalScore" ADD CONSTRAINT "TechnicalScore_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "Dependency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgProfile" ADD CONSTRAINT "OrgProfile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HybridRiskScore" ADD CONSTRAINT "HybridRiskScore_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "Dependency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskWeightConfig" ADD CONSTRAINT "RiskWeightConfig_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanEvent" ADD CONSTRAINT "ScanEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
