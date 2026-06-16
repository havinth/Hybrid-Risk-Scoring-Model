import express from "express";
import { z } from "zod";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import {
  generateRemediationTasks,
  listRemediationTasks,
  refreshMitigationStrategy,
  remediationTasksToCsv,
  updateRemediationTask
} from "../services/remediationService.js";

const router = express.Router({ mergeParams: true });

const updateSchema = z.object({
  status: z.enum(["Open", "In Progress", "Blocked", "Resolved", "Accepted"]).optional(),
  owner: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  acceptedUntil: z.string().datetime().nullable().optional(),
  acceptedReason: z.string().trim().max(2000).nullable().optional(),
  approvedBy: z.string().trim().max(120).nullable().optional()
});

function parseProjectId(req) {
  return Number.parseInt(req.params.id, 10);
}

function parseTaskId(req) {
  return Number.parseInt(req.params.taskId, 10);
}

router.get("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const tasks = await listRemediationTasks(projectId);
  return res.json({ tasks });
});

router.post("/generate", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const result = await generateRemediationTasks(projectId);
  return res.status(201).json(result);
});

router.patch("/:taskId", requireAuth(), requireProjectAccess, validateBody(updateSchema), async (req, res) => {
  const projectId = parseProjectId(req);
  const taskId = parseTaskId(req);
  if (Number.isNaN(taskId)) return res.status(400).json({ error: "Invalid task id" });

  const data = { ...req.validated };
  if (Object.prototype.hasOwnProperty.call(data, "acceptedUntil") && data.acceptedUntil) {
    data.acceptedUntil = new Date(data.acceptedUntil);
  }

  const task = await updateRemediationTask(projectId, taskId, data);
  if (!task) return res.status(404).json({ error: "Remediation task not found" });
  return res.json({ task });
});

router.post("/:taskId/ai-mitigation", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const taskId = parseTaskId(req);
  if (Number.isNaN(taskId)) return res.status(400).json({ error: "Invalid task id" });

  const result = await refreshMitigationStrategy(projectId, taskId);
  if (!result) return res.status(404).json({ error: "Remediation task not found" });
  return res.json(result);
});

router.get("/export.csv", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const tasks = await listRemediationTasks(projectId);
  const csv = remediationTasksToCsv(projectId, tasks);

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="project-${projectId}-remediation.csv"`);
  return res.send(csv);
});

export default router;
