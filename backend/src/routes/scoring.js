import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { computeTechnicalSubscore, computeDependencySubscore, computeOrgSubscore, computeHybridRiskScore, riskLevel } from "../services/scoring.js";

const router = express.Router({ mergeParams: true });

const scoreSchema = z.object({
  weights: z.object({
    wT: z.number().min(0).max(1),
    wD: z.number().min(0).max(1),
    wO: z.number().min(0).max(1)
  }).optional()
});

async function getWeights(projectId, overrideWeights) {
  if (overrideWeights) {
    const created = await prisma.riskWeightConfig.create({
      data: { projectId, ...overrideWeights }
    });
    return { wT: created.wT, wD: created.wD, wO: created.wO };
  }

  const latest = await prisma.riskWeightConfig.findFirst({
    where: { projectId },
    orderBy: { createdAt: "desc" }
  });

  if (!latest) {
    const created = await prisma.riskWeightConfig.create({
      data: { projectId, wT: 0.4, wD: 0.35, wO: 0.25 }
    });
    return { wT: created.wT, wD: created.wD, wO: created.wO };
  }

  return { wT: latest.wT, wD: latest.wD, wO: latest.wO };
}

router.post("/", requireAuth(), requireProjectAccess, validateBody(scoreSchema), async (req, res) => {
  const projectId = parseInt(req.params.id, 10);

  const org = await prisma.orgProfile.findUnique({ where: { projectId } });
  if (!org) return res.status(400).json({ error: "Org profile missing. Save org profile first." });

  const weights = await getWeights(projectId, req.validated.weights);

  const deps = await prisma.dependency.findMany({
    where: { projectId },
    include: { technicalScore: true }
  });

  if (!deps.length) return res.status(400).json({ error: "No dependencies found. Import dependencies first." });

  const calculatedAt = new Date();

  const createdScores = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const d of deps) {
      if (!d.technicalScore) continue;

      const ts = computeTechnicalSubscore({
        cvssScore: d.technicalScore.cvssScore,
        exploitProbability: d.technicalScore.exploitProbability,
        exposureDays: d.technicalScore.exposureDays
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

      const row = await tx.hybridRiskScore.create({
        data: {
          dependencyId: d.id,
          technicalSubscore: ts,
          dependencySubscore: ds,
          orgSubscore: os,
          finalScore,
          calculatedAt
        }
      });

      rows.push({ ...row, name: d.name, version: d.version, ecosystem: d.ecosystem, riskLevel: riskLevel(finalScore) });
    }
    return rows;
  });

  createdScores.sort((a, b) => b.finalScore - a.finalScore);

  return res.json({
    projectId,
    calculatedAt,
    weights,
    ranked: createdScores
  });
});

router.get("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseInt(req.params.id, 10);

  // history timestamps
  const timestamps = await prisma.hybridRiskScore.findMany({
    where: { dependency: { projectId } },
    distinct: ["calculatedAt"],
    orderBy: { calculatedAt: "asc" },
    select: { calculatedAt: true }
  });

  const history = [];
  for (const t of timestamps) {
    const scores = await prisma.hybridRiskScore.findMany({
      where: { calculatedAt: t.calculatedAt, dependency: { projectId } },
      select: { finalScore: true }
    });
    const avg = scores.length ? scores.reduce((a, s) => a + s.finalScore, 0) / scores.length : 0;
    history.push({ calculatedAt: t.calculatedAt, overallAvg: Math.round(avg * 100) / 100 });
  }

  // latest full table
  const latest = await prisma.hybridRiskScore.findFirst({
    where: { dependency: { projectId } },
    orderBy: { calculatedAt: "desc" }
  });

  let latestRows = [];
  if (latest) {
    const deps = await prisma.dependency.findMany({
      where: { projectId },
      include: { technicalScore: true }
    });

    const scoreRows = await prisma.hybridRiskScore.findMany({
      where: { calculatedAt: latest.calculatedAt, dependency: { projectId } }
    });
    const map = new Map(scoreRows.map((s) => [s.dependencyId, s]));

    latestRows = deps.map((d) => ({
      dependencyId: d.id,
      name: d.name,
      version: d.version,
      ecosystem: d.ecosystem,
      depth: d.depth,
      centrality: d.centrality,
      releaseRecencyDays: d.releaseRecencyDays,
      cvssScore: d.technicalScore?.cvssScore ?? null,
      exploitProbability: d.technicalScore?.exploitProbability ?? null,
      exposureDays: d.technicalScore?.exposureDays ?? null,
      score: map.get(d.id) || null
    })).filter((r) => r.score);
    latestRows.sort((a, b) => (b.score?.finalScore ?? 0) - (a.score?.finalScore ?? 0));
  }

  return res.json({
    projectId,
    history,
    latestCalculatedAt: latest?.calculatedAt || null,
    latest: latestRows
  });
});

export default router;
