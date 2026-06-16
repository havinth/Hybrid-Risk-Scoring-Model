-- CreateEnum
CREATE TYPE "Role" AS ENUM ('admin', 'analyst');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'analyst',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerUserId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dependency" (
    "id" SERIAL NOT NULL,
    "projectId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "ecosystem" TEXT NOT NULL,
    "depth" INTEGER NOT NULL DEFAULT 0,
    "centrality" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "releaseRecencyDays" INTEGER NOT NULL DEFAULT 0,
    "isOutdated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Dependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TechnicalScore" (
    "id" SERIAL NOT NULL,
    "dependencyId" INTEGER NOT NULL,
    "cvssScore" DOUBLE PRECISION NOT NULL,
    "exploitProbability" DOUBLE PRECISION NOT NULL,
    "exposureDays" INTEGER NOT NULL,
    CONSTRAINT "TechnicalScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgProfile" (
    "id" SERIAL NOT NULL,
    "projectId" INTEGER NOT NULL,
    "patchLatencyDays" INTEGER NOT NULL,
    "governanceMaturity" INTEGER NOT NULL,
    "sbomCoveragePercent" INTEGER NOT NULL,
    CONSTRAINT "OrgProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HybridRiskScore" (
    "id" SERIAL NOT NULL,
    "dependencyId" INTEGER NOT NULL,
    "technicalSubscore" DOUBLE PRECISION NOT NULL,
    "dependencySubscore" DOUBLE PRECISION NOT NULL,
    "orgSubscore" DOUBLE PRECISION NOT NULL,
    "finalScore" DOUBLE PRECISION NOT NULL,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HybridRiskScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskWeightConfig" (
    "id" SERIAL NOT NULL,
    "projectId" INTEGER NOT NULL,
    "wT" DOUBLE PRECISION NOT NULL DEFAULT 0.4,
    "wD" DOUBLE PRECISION NOT NULL DEFAULT 0.35,
    "wO" DOUBLE PRECISION NOT NULL DEFAULT 0.25,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RiskWeightConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Dependency_projectId_idx" ON "Dependency"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Dependency_projectId_name_version_ecosystem_key" ON "Dependency"("projectId", "name", "version", "ecosystem");

-- CreateIndex
CREATE UNIQUE INDEX "TechnicalScore_dependencyId_key" ON "TechnicalScore"("dependencyId");

-- CreateIndex
CREATE UNIQUE INDEX "OrgProfile_projectId_key" ON "OrgProfile"("projectId");

-- CreateIndex
CREATE INDEX "HybridRiskScore_dependencyId_calculatedAt_idx" ON "HybridRiskScore"("dependencyId", "calculatedAt");

-- CreateIndex
CREATE INDEX "RiskWeightConfig_projectId_createdAt_idx" ON "RiskWeightConfig"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dependency" ADD CONSTRAINT "Dependency_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnicalScore" ADD CONSTRAINT "TechnicalScore_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "Dependency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgProfile" ADD CONSTRAINT "OrgProfile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HybridRiskScore" ADD CONSTRAINT "HybridRiskScore_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "Dependency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskWeightConfig" ADD CONSTRAINT "RiskWeightConfig_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
