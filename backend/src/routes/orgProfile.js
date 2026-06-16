import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router = express.Router({ mergeParams: true });

router.get("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  const profile = await prisma.orgProfile.findUnique({ where: { projectId } });
  return res.json({ orgProfile: profile });
});

const schema = z.object({
  patch_latency_days: z.number().int().min(0).max(5000),
  governance_maturity: z.number().int().min(1).max(5),
  sbom_coverage_percent: z.number().int().min(0).max(100)
});

router.post("/", requireAuth(), requireProjectAccess, validateBody(schema), async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  const d = req.validated;

  const profile = await prisma.orgProfile.upsert({
    where: { projectId },
    update: {
      patchLatencyDays: d.patch_latency_days,
      governanceMaturity: d.governance_maturity,
      sbomCoveragePercent: d.sbom_coverage_percent
    },
    create: {
      projectId,
      patchLatencyDays: d.patch_latency_days,
      governanceMaturity: d.governance_maturity,
      sbomCoveragePercent: d.sbom_coverage_percent
    }
  });

  return res.status(201).json({ orgProfile: profile });
});

export default router;
