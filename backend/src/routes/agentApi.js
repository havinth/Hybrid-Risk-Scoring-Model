import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { validateBody } from "../middleware/validate.js";
import { requireAgentAuth } from "../middleware/agentAuth.js";
import { isIntakeValidationError, processIntakeScan } from "../services/intakeScanService.js";

const router = express.Router();
const duplicateWindowMs = 5 * 60 * 1000;
const recentScanContent = new Map();

const scanMetadataSchema = {
  contentHash: z.string().trim().min(16).max(128).optional(),
  triggeredBy: z.enum(["manual", "scheduled", "user", "agent"]).optional()
};

const heartbeatSchema = z.object({
  machineName: z.string().trim().max(120).optional(),
  sourceApp: z.string().trim().max(120).optional()
});

const packageJsonContentSchema = z.object({
  dependencies: z.record(z.string()).optional(),
  devDependencies: z.record(z.string()).optional(),
  optionalDependencies: z.record(z.string()).optional(),
  peerDependencies: z.record(z.string()).optional()
}).passthrough().refine(
  (content) =>
    Boolean(
      content.dependencies ||
      content.devDependencies ||
      content.optionalDependencies ||
      content.peerDependencies
    ),
  { message: "content must include at least one package.json dependency section" }
);

const packageJsonIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("package_json"),
  ...scanMetadataSchema,
  content: packageJsonContentSchema
});

const requirementsTxtIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("requirements_txt"),
  ...scanMetadataSchema,
  content: z.string().min(1, "content is required")
});

const cycloneDxJsonIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("cyclonedx_json"),
  ...scanMetadataSchema,
  content: z.object({
    components: z.array(z.unknown()).optional()
  }).passthrough()
});

const osvJsonIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("osv_json"),
  ...scanMetadataSchema,
  content: z.object({
    affected: z.array(z.unknown()).optional(),
    id: z.string().optional(),
    aliases: z.array(z.string()).optional(),
    summary: z.string().optional(),
    details: z.string().optional()
  }).passthrough()
});

const intakeScanSchema = z.discriminatedUnion("inputType", [
  packageJsonIntakeScanSchema,
  requirementsTxtIntakeScanSchema,
  cycloneDxJsonIntakeScanSchema,
  osvJsonIntakeScanSchema
]);

function agentResponse(agent) {
  return {
    id: agent.id,
    name: agent.name,
    status: agent.status,
    lastSeenAt: agent.lastSeenAt,
    lastScanAt: agent.lastScanAt,
    scanCount: agent.scanCount,
    machineName: agent.machineName,
    sourceApp: agent.sourceApp
  };
}

function duplicateKey({ projectId, agentId, sourceApp, inputType, contentHash }) {
  return [projectId, agentId || "none", sourceApp, inputType, contentHash].join(":");
}

function findRecentDuplicate(input) {
  if (!input.contentHash || input.triggeredBy !== "scheduled") return null;
  const key = duplicateKey(input);
  const existing = recentScanContent.get(key);
  if (!existing) return null;
  if (Date.now() - existing.receivedAt > duplicateWindowMs) {
    recentScanContent.delete(key);
    return null;
  }
  return existing;
}

function rememberScanContent(input, scanEventId) {
  if (!input.contentHash) return;
  recentScanContent.set(duplicateKey(input), {
    receivedAt: Date.now(),
    scanEventId
  });
}

router.post("/heartbeat", requireAgentAuth, validateBody(heartbeatSchema), async (req, res) => {
  const now = new Date();
  const agent = await prisma.agent.update({
    where: { id: req.agent.id },
    data: {
      status: "online",
      lastSeenAt: now,
      machineName: req.validated.machineName || req.agent.machineName,
      sourceApp: req.validated.sourceApp || req.agent.sourceApp
    }
  });

  return res.json({
    ok: true,
    agent: agentResponse(agent),
    projectId: agent.projectId
  });
});

router.post("/intake-scan", requireAgentAuth, validateBody(intakeScanSchema), async (req, res) => {
  const { sourceApp, inputType, content, contentHash, triggeredBy = "agent" } = req.validated;
  const now = new Date();

  const duplicate = findRecentDuplicate({
    projectId: req.projectId,
    agentId: req.agent.id,
    sourceApp,
    inputType,
    contentHash,
    triggeredBy
  });

  if (duplicate) {
    return res.json({
      ok: true,
      skipped: true,
      reason: "Duplicate scan content received recently",
      scanEventId: duplicate.scanEventId
    });
  }

  try {
    const result = await processIntakeScan({
      projectId: req.projectId,
      sourceApp,
      inputType,
      content,
      triggeredBy,
      agentId: req.agent.id,
      contentHash
    });

    const agent = await prisma.agent.update({
      where: { id: req.agent.id },
      data: {
        status: "online",
        lastSeenAt: now,
        lastScanAt: now,
        scanCount: { increment: 1 },
        sourceApp: sourceApp || req.agent.sourceApp
      }
    });

    rememberScanContent({
      projectId: req.projectId,
      agentId: req.agent.id,
      sourceApp,
      inputType,
      contentHash
    }, result.scanEventId);

    return res.status(201).json({
      ok: true,
      agentId: agent.id,
      projectId: req.projectId,
      sourceApp,
      inputType,
      scannedCount: result.scannedCount,
      vulnerableCount: result.vulnerableCount,
      safeCount: result.safeCount,
      importedCount: result.importedCount,
      scanEventId: result.scanEventId,
      scoringStatus: result.scoringStatus,
      alertStatus: result.alertStatus,
      agent: agentResponse(agent)
    });
  } catch (error) {
    if (isIntakeValidationError(error)) {
      return res.status(400).json({ error: error.message });
    }

    console.error(`[agent-api] Intake scan failed for agent ${req.agent.id}: ${error.message}`);
    return res.status(502).json({ error: "Agent intake scan failed" });
  }
});

export default router;
