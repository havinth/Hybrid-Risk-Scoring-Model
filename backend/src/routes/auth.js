import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { hashPassword, verifyPassword, signJwt } from "../utils/security.js";
import { validateBody } from "../middleware/validate.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(200),
  role: z.enum(["admin", "analyst"]).optional()
});

router.post("/register", validateBody(registerSchema), async (req, res) => {
  const { name, email, password, role } = req.validated;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return res.status(409).json({ error: "Email already in use" });

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: { name, email, passwordHash, role: role || "analyst" }
  });

  const token = signJwt({ userId: user.id, role: user.role });
  return res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

router.post("/login", validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.validated;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return res.status(401).json({ error: "Invalid credentials" });

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });

  const token = signJwt({ userId: user.id, role: user.role });
  return res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

router.delete("/me", requireAuth(), async (req, res) => {
  await prisma.user.delete({ where: { id: req.user.id } });
  return res.json({ deletedUserId: req.user.id });
});

router.delete("/users/:id", requireAuth(), requireRole(["admin"]), async (req, res) => {
  const userId = parseInt(req.params.id, 10);
  if (Number.isNaN(userId)) return res.status(400).json({ error: "Invalid user id" });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true }
  });
  if (!user) return res.status(404).json({ error: "User not found" });

  await prisma.user.delete({ where: { id: userId } });
  return res.json({ deletedUserId: userId });
});

export default router;
