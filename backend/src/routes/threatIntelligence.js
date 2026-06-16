import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import {
  enrichProjectThreatIntel,
  recalculateFindingContext
} from "../services/threatIntelService.js";

const router = express.Router({ mergeParams: true });

const contextSchema = z.object({
  exposureLevel: z.enum(["Internet-facing", "Internal", "Unknown"]).optional(),
  businessCriticality: z.enum(["High", "Medium", "Low"]).optional(),
  analystNote: z.string().trim().max(4000).nullable().optional(),
  manualPriority: z.enum(["P1", "P2", "P3"]).nullable().optional(),
  manualSlaDays: z.number().int().min(1).max(365).nullable().optional(),
  manualEscalationReason: z.string().trim().max(1000).nullable().optional()
}).refine((value) => (
  value.exposureLevel ||
  value.businessCriticality ||
  value.analystNote !== undefined ||
  value.manualPriority !== undefined ||
  value.manualSlaDays !== undefined ||
  value.manualEscalationReason !== undefined
), {
  message: "At least one context field is required"
});

const priorityRank = { P1: 3, P2: 2, P3: 1 };

function parseProjectId(req) {
  return Number.parseInt(req.params.id, 10);
}

function parseFindingId(req) {
  return Number.parseInt(req.params.findingId, 10);
}

function sortFindings(findings) {
  return findings.sort((a, b) => {
    const priorityDelta = (priorityRank[b.adjustedPriority] || 0) - (priorityRank[a.adjustedPriority] || 0);
    if (priorityDelta) return priorityDelta;
    if (a.isKev !== b.isKev) return a.isKev ? -1 : 1;
    const epssDelta = (b.epssScore || 0) - (a.epssScore || 0);
    if (epssDelta) return epssDelta;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

function summaryFor(findings) {
  return {
    total: findings.length,
    kevCount: findings.filter((finding) => finding.isKev).length,
    highEpssCount: findings.filter((finding) => (finding.epssScore ?? 0) >= 0.7).length,
    escalatedCount: findings.filter((finding) => (priorityRank[finding.adjustedPriority] || 0) > (priorityRank[finding.originalPriority] || 0)).length,
    internetFacingCount: findings.filter((finding) => finding.exposureLevel === "Internet-facing").length
  };
}

function taskKeyFromFinding(finding) {
  return [
    finding.packageName || "",
    finding.currentVersion || "",
    finding.ecosystem || "",
    finding.cveId || "",
    finding.osvId || ""
  ].join("::");
}

function taskKeyFromTask(task) {
  return [
    task.packageName || "",
    task.currentVersion || "",
    task.ecosystem || "",
    task.cveId || "",
    task.osvId || ""
  ].join("::");
}

async function attachRemediationStatus(projectId, findings) {
  if (!findings.length) return findings;

  const tasks = await prisma.remediationTask.findMany({
    where: { projectId },
    select: {
      id: true,
      dependencyId: true,
      packageName: true,
      currentVersion: true,
      ecosystem: true,
      cveId: true,
      osvId: true,
      status: true,
      owner: true,
      updatedAt: true
    }
  });

  const byDependencyId = new Map(
    tasks
      .filter((task) => task.dependencyId)
      .map((task) => [task.dependencyId, task])
  );
  const byCompositeKey = new Map(tasks.map((task) => [taskKeyFromTask(task), task]));

  return findings.map((finding) => {
    const task = (finding.dependencyId && byDependencyId.get(finding.dependencyId)) || byCompositeKey.get(taskKeyFromFinding(finding));
    return {
      ...finding,
      remediationTaskId: task?.id || null,
      remediationStatus: task?.status || "Open",
      remediationOwner: task?.owner || null,
      remediationUpdatedAt: task?.updatedAt || null
    };
  });
}

router.get("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const findings = await prisma.threatIntelFinding.findMany({
    where: { projectId },
    orderBy: { updatedAt: "desc" }
  });
  const sorted = sortFindings(findings);
  const enriched = await attachRemediationStatus(projectId, sorted);

  return res.json({
    findings: enriched,
    summary: summaryFor(enriched)
  });
});

router.post("/enrich", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const result = await enrichProjectThreatIntel(projectId);

  return res.status(201).json({
    total: result.total,
    kevCount: result.kevCount,
    highEpssCount: result.highEpssCount,
    escalatedCount: result.escalatedCount,
    findings: await attachRemediationStatus(projectId, sortFindings(result.findings))
  });
});

router.patch("/:findingId/context", requireAuth(), requireProjectAccess, validateBody(contextSchema), async (req, res) => {
  const projectId = parseProjectId(req);
  const findingId = parseFindingId(req);
  if (Number.isNaN(findingId)) return res.status(400).json({ error: "Invalid finding id" });

  const finding = await recalculateFindingContext(projectId, findingId, req.validated);
  if (!finding) return res.status(404).json({ error: "Threat intelligence finding not found" });

  const [withStatus] = await attachRemediationStatus(projectId, [finding]);
  return res.json({ finding: withStatus });
});

export default router;
