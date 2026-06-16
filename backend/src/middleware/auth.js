import { verifyJwt } from "../utils/security.js";
import { prisma } from "../prisma.js";

export function requireAuth() {
  return async (req, res, next) => {
    try {
      const auth = req.headers.authorization || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
      if (!token) return res.status(401).json({ error: "Missing token" });

      const decoded = verifyJwt(token);
      const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
      if (!user) return res.status(401).json({ error: "Invalid token" });

      req.user = { id: user.id, role: user.role, email: user.email, name: user.name };
      return next();
    } catch (e) {
      return res.status(401).json({ error: "Unauthorized" });
    }
  };
}

export function requireRole(roles = []) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    if (roles.length && !roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    return next();
  };
}

export async function requireProjectAccess(req, res, next) {
  const projectId = parseInt(req.params.id, 10);
  if (Number.isNaN(projectId)) return res.status(400).json({ error: "Invalid project id" });

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return res.status(404).json({ error: "Project not found" });

  const isOwner = project.ownerUserId === req.user.id;
  const isAdmin = req.user.role === "admin";
  const isSharedDemoProject = project.id === 1;
  if (!isOwner && !isAdmin && !isSharedDemoProject) return res.status(403).json({ error: "Forbidden" });

  req.project = project;
  return next();
}
