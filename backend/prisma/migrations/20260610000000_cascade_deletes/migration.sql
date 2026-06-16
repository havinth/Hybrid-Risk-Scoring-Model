ALTER TABLE "Project" DROP CONSTRAINT IF EXISTS "Project_ownerUserId_fkey";
ALTER TABLE "Dependency" DROP CONSTRAINT IF EXISTS "Dependency_projectId_fkey";
ALTER TABLE "TechnicalScore" DROP CONSTRAINT IF EXISTS "TechnicalScore_dependencyId_fkey";
ALTER TABLE "OrgProfile" DROP CONSTRAINT IF EXISTS "OrgProfile_projectId_fkey";
ALTER TABLE "HybridRiskScore" DROP CONSTRAINT IF EXISTS "HybridRiskScore_dependencyId_fkey";
ALTER TABLE "RiskWeightConfig" DROP CONSTRAINT IF EXISTS "RiskWeightConfig_projectId_fkey";
ALTER TABLE "ScanEvent" DROP CONSTRAINT IF EXISTS "ScanEvent_projectId_fkey";

ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Dependency" ADD CONSTRAINT "Dependency_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TechnicalScore" ADD CONSTRAINT "TechnicalScore_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "Dependency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrgProfile" ADD CONSTRAINT "OrgProfile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HybridRiskScore" ADD CONSTRAINT "HybridRiskScore_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "Dependency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RiskWeightConfig" ADD CONSTRAINT "RiskWeightConfig_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScanEvent" ADD CONSTRAINT "ScanEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
