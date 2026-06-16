import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router = express.Router();

router.get("/", requireAuth(), async (req, res) => {
  const user = req.user;

  const where = user.role === "admin" ? {} : { OR: [{ ownerUserId: user.id }, { id: 1 }] };
  const projects = await prisma.project.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { orgProfile: true }
  });

  // compute summary for each project
  const results = [];
  for (const p of projects) {
    const depsCount = await prisma.dependency.count({ where: { projectId: p.id } });

    const latest = await prisma.hybridRiskScore.findFirst({
      where: { dependency: { projectId: p.id } },
      orderBy: { calculatedAt: "desc" }
    });

    let avg = null;
    let distribution = { high: 0, medium: 0, low: 0 };
    if (latest) {
      const latestAt = latest.calculatedAt;
      const scores = await prisma.hybridRiskScore.findMany({
        where: { calculatedAt: latestAt, dependency: { projectId: p.id } },
        select: { finalScore: true }
      });
      if (scores.length) {
        const sum = scores.reduce((a, s) => a + s.finalScore, 0);
        avg = Math.round((sum / scores.length) * 100) / 100;
        for (const s of scores) {
          if (s.finalScore >= 70) distribution.high += 1;
          else if (s.finalScore >= 40) distribution.medium += 1;
          else distribution.low += 1;
        }
      }
    }

    results.push({
      id: p.id,
      name: p.name,
      description: p.description,
      ownerUserId: p.ownerUserId,
      createdAt: p.createdAt,
      depsCount,
      orgProfile: p.orgProfile,
      latestOverallAvgScore: avg,
      latestRiskDistribution: distribution
    });
  }

  return res.json({ projects: results });
});

const createSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(2000).optional()
});

router.post("/", requireAuth(), validateBody(createSchema), async (req, res) => {
  const { name, description } = req.validated;

  const project = await prisma.project.create({
    data: { name, description: description || null, ownerUserId: req.user.id }
  });

  // attach default weights
  await prisma.riskWeightConfig.create({
    data: { projectId: project.id, wT: 0.4, wD: 0.35, wO: 0.25 }
  });

  return res.status(201).json({ project });
});

router.get("/:id", requireAuth(), async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  if (Number.isNaN(projectId)) return res.status(400).json({ error: "Invalid project id" });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { orgProfile: true }
  });
  if (!project) return res.status(404).json({ error: "Project not found" });

  const isOwner = project.ownerUserId === req.user.id;
  const isAdmin = req.user.role === "admin";
  const isSharedDemoProject = project.id === 1;
  if (!isOwner && !isAdmin && !isSharedDemoProject) return res.status(403).json({ error: "Forbidden" });

  const depsCount = await prisma.dependency.count({ where: { projectId } });

  return res.json({ project: { ...project, depsCount } });
});

router.delete("/:id", requireAuth(), async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  if (Number.isNaN(projectId)) return res.status(400).json({ error: "Invalid project id" });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, ownerUserId: true }
  });
  if (!project) return res.status(404).json({ error: "Project not found" });

  const isOwner = project.ownerUserId === req.user.id;
  const isAdmin = req.user.role === "admin";
  if (!isOwner && !isAdmin) return res.status(403).json({ error: "Forbidden" });

  await prisma.project.delete({ where: { id: projectId } });
  return res.json({ deletedProjectId: projectId });
});

export default router;
