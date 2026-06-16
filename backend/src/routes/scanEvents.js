import express from "express";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";

const router = express.Router({ mergeParams: true });

function parseLimit(value) {
  const limit = Number.parseInt(value, 10);
  if (Number.isNaN(limit)) return 20;
  return Math.min(Math.max(limit, 1), 100);
}

router.get("/", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  const take = parseLimit(req.query.limit);

  const events = await prisma.scanEvent.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      sourceApp: true,
      inputType: true,
      status: true,
      scannedCount: true,
      vulnerableCount: true,
      safeCount: true,
      importedCount: true,
      errorMessage: true,
      createdAt: true,
      completedAt: true
    }
  });

  return res.json(events);
});

export default router;
