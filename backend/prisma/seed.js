import { prisma } from "../src/prisma.js";
import { hashPassword } from "../src/utils/security.js";
import { computeTechnicalSubscore, computeDependencySubscore, computeOrgSubscore, computeHybridRiskScore } from "../src/services/scoring.js";

async function main() {
  console.log("Seeding...");

  const adminEmail = "admin@demo.local";
  const analystEmail = "analyst@demo.local";

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      name: "Demo Admin",
      passwordHash: await hashPassword("Admin123!"),
      role: "admin"
    },
    create: {
      name: "Demo Admin",
      email: adminEmail,
      passwordHash: await hashPassword("Admin123!"),
      role: "admin"
    }
  });

  const analyst = await prisma.user.upsert({
    where: { email: analystEmail },
    update: {
      name: "Demo Analyst",
      passwordHash: await hashPassword("Analyst123!"),
      role: "analyst"
    },
    create: {
      name: "Demo Analyst",
      email: analystEmail,
      passwordHash: await hashPassword("Analyst123!"),
      role: "analyst"
    }
  });

  const project = await prisma.project.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      name: "Demo Supply Chain System",
      description: "A sample project with example dependencies and hybrid scores.",
      ownerUserId: analyst.id
    }
  });

  // default weights
  await prisma.riskWeightConfig.create({
    data: { projectId: project.id, wT: 0.4, wD: 0.35, wO: 0.25 }
  });

  // org profile
  await prisma.orgProfile.upsert({
    where: { projectId: project.id },
    update: {},
    create: {
      projectId: project.id,
      patchLatencyDays: 45,
      governanceMaturity: 3,
      sbomCoveragePercent: 70
    }
  });

  const sample = [
    { name: "openssl", version: "3.0.9", ecosystem: "os", depth: 1, centrality: 0.85, recency: 220, cvss: 9.1, epss: 0.62, exposure: 120 },
    { name: "log4j", version: "2.14.1", ecosystem: "maven", depth: 2, centrality: 0.78, recency: 900, cvss: 10.0, epss: 0.94, exposure: 400 },
    { name: "lodash", version: "4.17.21", ecosystem: "npm", depth: 1, centrality: 0.55, recency: 160, cvss: 7.5, epss: 0.21, exposure: 90 },
    { name: "requests", version: "2.29.0", ecosystem: "pypi", depth: 1, centrality: 0.42, recency: 300, cvss: 6.8, epss: 0.12, exposure: 80 },
    { name: "spring-core", version: "5.3.20", ecosystem: "maven", depth: 1, centrality: 0.65, recency: 410, cvss: 8.2, epss: 0.38, exposure: 150 },
    { name: "jsonwebtoken", version: "9.0.0", ecosystem: "npm", depth: 3, centrality: 0.31, recency: 250, cvss: 5.4, epss: 0.08, exposure: 60 },
    { name: "django", version: "4.1.0", ecosystem: "pypi", depth: 0, centrality: 0.50, recency: 600, cvss: 7.1, epss: 0.17, exposure: 200 },
    { name: "urllib3", version: "1.26.6", ecosystem: "pypi", depth: 2, centrality: 0.60, recency: 750, cvss: 8.0, epss: 0.29, exposure: 260 },
    { name: "react", version: "18.2.0", ecosystem: "npm", depth: 0, centrality: 0.72, recency: 200, cvss: 3.1, epss: 0.02, exposure: 30 },
    { name: "express", version: "4.18.2", ecosystem: "npm", depth: 0, centrality: 0.68, recency: 500, cvss: 6.0, epss: 0.11, exposure: 120 }
  ];

  for (const s of sample) {
    const dep = await prisma.dependency.upsert({
      where: {
        projectId_name_version_ecosystem: {
          projectId: project.id,
          name: s.name,
          version: s.version,
          ecosystem: s.ecosystem
        }
      },
      update: {
        depth: s.depth,
        centrality: s.centrality,
        releaseRecencyDays: s.recency,
        isOutdated: s.recency > 180
      },
      create: {
        projectId: project.id,
        name: s.name,
        version: s.version,
        ecosystem: s.ecosystem,
        depth: s.depth,
        centrality: s.centrality,
        releaseRecencyDays: s.recency,
        isOutdated: s.recency > 180
      }
    });

    await prisma.technicalScore.upsert({
      where: { dependencyId: dep.id },
      update: {
        cvssScore: s.cvss,
        exploitProbability: s.epss,
        exposureDays: s.exposure
      },
      create: {
        dependencyId: dep.id,
        cvssScore: s.cvss,
        exploitProbability: s.epss,
        exposureDays: s.exposure
      }
    });
  }

  const org = await prisma.orgProfile.findUnique({ where: { projectId: project.id } });
  const weights = await prisma.riskWeightConfig.findFirst({ where: { projectId: project.id }, orderBy: { createdAt: "desc" } });

  // create one score run now and one historical run 14 days ago for trend chart
  const now = new Date();
  const older = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

  await createRun(project.id, org, weights, older, 0.92);
  await createRun(project.id, org, weights, now, 1.0);

  console.log("Seed done.");
}

async function createRun(projectId, org, weights, calculatedAt, factor) {
  const deps = await prisma.dependency.findMany({ where: { projectId }, include: { technicalScore: true } });
  for (const d of deps) {
    const ts = computeTechnicalSubscore({
      cvssScore: (d.technicalScore?.cvssScore ?? 0) * factor,
      exploitProbability: d.technicalScore?.exploitProbability ?? 0,
      exposureDays: d.technicalScore?.exposureDays ?? 0
    });
    const ds = computeDependencySubscore({
      depth: d.depth,
      centrality: d.centrality,
      releaseRecencyDays: d.releaseRecencyDays
    });
    const os = computeOrgSubscore({
      patchLatencyDays: org.patchLatencyDays,
      governanceMaturity: org.governanceMaturity,
      sbomCoveragePercent: org.sbomCoveragePercent
    });
    const finalScore = computeHybridRiskScore({ ts, ds, os, weights });

    await prisma.hybridRiskScore.create({
      data: {
        dependencyId: d.id,
        technicalSubscore: ts,
        dependencySubscore: ds,
        orgSubscore: os,
        finalScore,
        calculatedAt
      }
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
