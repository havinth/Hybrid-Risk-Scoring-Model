import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import {
  generateAgentToken,
  getTokenPrefix,
  hashAgentToken
} from "../services/agentTokenService.js";

const router = express.Router({ mergeParams: true });

const createAgentSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(120),
  machineName: z.string().trim().max(120).optional(),
  sourceApp: z.string().trim().max(120).optional()
});

function parseProjectId(req) {
  return Number.parseInt(req.params.id, 10);
}

function parseAgentId(req) {
  return Number.parseInt(req.params.agentId, 10);
}

function agentResponse(agent) {
  const lastSeenAt = agent.lastSeenAt ? new Date(agent.lastSeenAt).getTime() : 0;
  const isOnline = lastSeenAt && Date.now() - lastSeenAt <= 60_000;

  return {
    id: agent.id,
    projectId: agent.projectId,
    name: agent.name,
    tokenPrefix: agent.tokenPrefix,
    machineName: agent.machineName,
    sourceApp: agent.sourceApp,
    status: isOnline ? "online" : "offline",
    lastSeenAt: agent.lastSeenAt,
    lastScanAt: agent.lastScanAt,
    scanCount: agent.scanCount,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt
  };
}

router.get("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const agents = await prisma.agent.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" }
  });

  return res.json({ agents: agents.map(agentResponse) });
});

router.post("/", requireAuth(), requireProjectAccess, validateBody(createAgentSchema), async (req, res) => {
  const projectId = parseProjectId(req);
  const token = generateAgentToken();

  const agent = await prisma.agent.create({
    data: {
      projectId,
      name: req.validated.name,
      machineName: req.validated.machineName || null,
      sourceApp: req.validated.sourceApp || null,
      tokenHash: hashAgentToken(token),
      tokenPrefix: getTokenPrefix(token)
    }
  });

  return res.status(201).json({
    agent: agentResponse(agent),
    token
  });
});

router.delete("/:agentId", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const agentId = parseAgentId(req);
  if (Number.isNaN(agentId)) return res.status(400).json({ error: "Invalid agent id" });

  const result = await prisma.agent.deleteMany({
    where: { id: agentId, projectId }
  });

  if (!result.count) return res.status(404).json({ error: "Agent not found" });
  return res.json({ deleted: true, agentId });
});

export default router;
