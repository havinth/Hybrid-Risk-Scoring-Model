import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { markAlertRead, markAllAlertsRead, sendTestAlert } from "../services/alertService.js";
import { getEmailStatus } from "../services/emailService.js";

const router = express.Router({ mergeParams: true });

const recipientSchema = z.object({
  email: z.string().trim().email().max(320),
  name: z.string().trim().max(120).optional()
});

function parseProjectId(req) {
  return Number.parseInt(req.params.id, 10);
}

function parseAlertId(req) {
  return Number.parseInt(req.params.alertId, 10);
}

function parseRecipientId(req) {
  return Number.parseInt(req.params.recipientId, 10);
}

router.get("/events", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const limit = Math.min(Number.parseInt(req.query.limit || "20", 10) || 20, 50);

  const events = await prisma.alertEvent.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    take: limit
  });

  return res.json({ events });
});

router.get("/unread-count", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const unreadCount = await prisma.alertEvent.count({
    where: { projectId, read: false }
  });

  return res.json({ unreadCount });
});

router.get("/email-status", requireAuth(), requireProjectAccess, async (req, res) => {
  return res.json(getEmailStatus());
});

router.patch("/events/:alertId/read", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const alertId = parseAlertId(req);
  if (Number.isNaN(alertId)) return res.status(400).json({ error: "Invalid alert id" });

  const result = await markAlertRead(projectId, alertId);
  if (!result.count) return res.status(404).json({ error: "Alert not found" });
  return res.json({ updated: result.count });
});

router.patch("/read-all", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const result = await markAllAlertsRead(projectId);
  return res.json({ updated: result.count });
});

router.get("/recipients", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const recipients = await prisma.alertRecipient.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" }
  });

  return res.json({ recipients });
});

router.post("/recipients", requireAuth(), requireProjectAccess, validateBody(recipientSchema), async (req, res) => {
  const projectId = parseProjectId(req);
  const email = req.validated.email.toLowerCase();

  const recipient = await prisma.alertRecipient.upsert({
    where: { projectId_email: { projectId, email } },
    update: {
      name: req.validated.name || null,
      enabled: true
    },
    create: {
      projectId,
      email,
      name: req.validated.name || null
    }
  });

  return res.status(201).json({ recipient });
});

router.delete("/recipients/:recipientId", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const recipientId = parseRecipientId(req);
  if (Number.isNaN(recipientId)) return res.status(400).json({ error: "Invalid recipient id" });

  const result = await prisma.alertRecipient.deleteMany({
    where: { projectId, id: recipientId }
  });
  if (!result.count) return res.status(404).json({ error: "Alert recipient not found" });
  return res.json({ deleted: result.count });
});

router.post("/test", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const result = await sendTestAlert(projectId);
  const statusCode = result.alertStatus === "failed" ? 502 : 201;

  return res.status(statusCode).json(result);
});

export default router;
