import { prisma } from "../prisma.js";
import { hashAgentToken } from "../services/agentTokenService.js";

export async function requireAgentAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;

    if (!token || !token.startsWith("risk_agent_")) {
      return res.status(401).json({ error: "Invalid agent token" });
    }

    const tokenHash = hashAgentToken(token);
    const agent = await prisma.agent.findFirst({
      where: { tokenHash },
      include: { project: true }
    });

    if (!agent) return res.status(401).json({ error: "Invalid agent token" });

    req.agent = agent;
    req.projectId = agent.projectId;
    return next();
  } catch (error) {
    return res.status(401).json({ error: "Invalid agent token" });
  }
}
