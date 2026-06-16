import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router = express.Router({ mergeParams: true });

const depSchema = z.object({
  name: z.string().min(1).max(200),
  version: z.string().min(1).max(100),
  ecosystem: z.string().min(1).max(50),
  depth: z.number().int().min(0).max(50).optional(),
  centrality: z.number().min(0).max(1).optional(),
  release_recency_days: z.number().int().min(0).max(5000).optional(),
  cvss_score: z.number().min(0).max(10),
  exploit_probability: z.number().min(0).max(1),
  exposure_days: z.number().int().min(0).max(5000)
});

const importSchema = z.object({
  dependencies: z.array(depSchema).min(1)
});

router.post("/import", requireAuth(), requireProjectAccess, validateBody(importSchema), async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  const deps = req.validated.dependencies;

  const created = [];
  for (const d of deps) {
    const depth = d.depth ?? 0;
    const centrality = d.centrality ?? 0;
    const recency = d.release_recency_days ?? 0;
    const isOutdated = recency > 180;

    const dependency = await prisma.dependency.upsert({
      where: {
        projectId_name_version_ecosystem: {
          projectId,
          name: d.name,
          version: d.version,
          ecosystem: d.ecosystem
        }
      },
      update: {
        depth,
        centrality,
        releaseRecencyDays: recency,
        isOutdated
      },
      create: {
        projectId,
        name: d.name,
        version: d.version,
        ecosystem: d.ecosystem,
        depth,
        centrality,
        releaseRecencyDays: recency,
        isOutdated
      }
    });

    await prisma.technicalScore.upsert({
      where: { dependencyId: dependency.id },
      update: {
        cvssScore: d.cvss_score,
        exploitProbability: d.exploit_probability,
        exposureDays: d.exposure_days
      },
      create: {
        dependencyId: dependency.id,
        cvssScore: d.cvss_score,
        exploitProbability: d.exploit_probability,
        exposureDays: d.exposure_days
      }
    });

    created.push(dependency);
  }

  return res.status(201).json({ imported: created.length });
});

router.get("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseInt(req.params.id, 10);

  const deps = await prisma.dependency.findMany({
    where: { projectId },
    orderBy: [{ createdAt: "desc" }],
    include: {
      technicalScore: true
    }
  });

  // latest score timestamp for this project
  const latestScore = await prisma.hybridRiskScore.findFirst({
    where: { dependency: { projectId } },
    orderBy: { calculatedAt: "desc" }
  });
  const latestAt = latestScore?.calculatedAt || null;

  const scoreMap = new Map();
  if (latestAt) {
    const scores = await prisma.hybridRiskScore.findMany({
      where: { calculatedAt: latestAt, dependency: { projectId } }
    });
    for (const s of scores) scoreMap.set(s.dependencyId, s);
  }

  const payload = deps.map((d) => ({
    id: d.id,
    name: d.name,
    version: d.version,
    ecosystem: d.ecosystem,
    depth: d.depth,
    centrality: d.centrality,
    releaseRecencyDays: d.releaseRecencyDays,
    isOutdated: d.isOutdated,
    technical: d.technicalScore,
    latestScore: scoreMap.get(d.id) || null
  }));

  return res.json({ dependencies: payload, latestCalculatedAt: latestAt });
});

router.delete("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseInt(req.params.id, 10);

  const dependencyIds = (await prisma.dependency.findMany({
    where: { projectId },
    select: { id: true }
  })).map((dependency) => dependency.id);

  if (!dependencyIds.length) {
    return res.json({
      deletedDependencies: 0,
      deletedTechnicalScores: 0,
      deletedHybridScores: 0
    });
  }

  const [hybridScores, technicalScores, dependencies] = await prisma.$transaction([
    prisma.hybridRiskScore.deleteMany({
      where: { dependencyId: { in: dependencyIds } }
    }),
    prisma.technicalScore.deleteMany({
      where: { dependencyId: { in: dependencyIds } }
    }),
    prisma.dependency.deleteMany({
      where: { projectId }
    })
  ]);

  return res.json({
    deletedDependencies: dependencies.count,
    deletedTechnicalScores: technicalScores.count,
    deletedHybridScores: hybridScores.count
  });
});

export default router;
