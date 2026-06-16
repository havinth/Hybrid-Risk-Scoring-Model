import express from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { generateAIResponse } from "../services/aiProvider.js";
import { explainContributions, riskLevel } from "../services/scoring.js";

const router = express.Router({ mergeParams: true });

const schema = z.object({
  message: z.string().min(1).max(2000)
});

function pickIntent(message) {
  const m = message.toLowerCase();
  if (m.includes("fix first") || m.includes("priorit") || m.includes("patch first") || m.includes("what should i fix")) return "prioritize";
  if (m.includes("how") && (m.includes("calculated") || m.includes("score"))) return "explain_formula";
  if (m.includes("explain") || m.includes("why") || m.includes("breakdown") || m.includes("contribution")) return "explain_component";
  return "general";
}

function buildLocalAnswer({ intent, message, latestAt, scores, weights }) {
  if (intent === "prioritize") {
    const top = scores.slice(0, 5).map((s, idx) => {
      const dep = s.dependency;
      return `${idx + 1}. ${dep.name}@${dep.version} (${dep.ecosystem}) score ${s.finalScore} (${riskLevel(s.finalScore)})`;
    }).join("\n");

    const hint = "If you need fast risk reduction, start with the top one that also has high CVSS and high exploit probability, since those usually drive technical risk.";
    return `Based on the latest run at ${latestAt.toISOString()}, these are the first dependencies to fix:\n${top}\n\n${hint}`;
  }

  if (intent === "explain_formula") {
    return `The hybrid score is built from three subscores in the 0 to 100 range. Technical (TS) is driven by CVSS, exploit probability (EPSS like), and exposure days. Dependency (DS) uses depth, centrality, and release recency. Organisational (OS) uses patch latency, governance maturity, and SBOM coverage.\n\nFinal HRS = wT*TS + wD*DS + wO*OS. Current weights for this project are wT=${weights?.wT ?? 0.4}, wD=${weights?.wD ?? 0.35}, wO=${weights?.wO ?? 0.25}.`;
  }

  if (intent === "explain_component") {
    const lower = message.toLowerCase();
    const match = scores.find((s) => lower.includes(s.dependency.name.toLowerCase()));
    const chosen = match || scores[0];
    const dep = chosen.dependency;
    const exp = explainContributions({
      name: `${dep.name}@${dep.version}`,
      ts: chosen.technicalSubscore,
      ds: chosen.dependencySubscore,
      os: chosen.orgSubscore,
      finalScore: chosen.finalScore,
      weights: { wT: weights?.wT ?? 0.4, wD: weights?.wD ?? 0.35, wO: weights?.wO ?? 0.25 }
    });

    const detail = `TS=${chosen.technicalSubscore}, DS=${chosen.dependencySubscore}, OS=${chosen.orgSubscore}. Risk level is ${riskLevel(chosen.finalScore)}.`;
    return `${exp}\n${detail}`;
  }

  const avg = scores.reduce((a, s) => a + s.finalScore, 0) / scores.length;
  const top = scores[0]?.dependency;
  return `Latest run is ${latestAt.toISOString()}. Overall average score is ${Math.round(avg * 100) / 100}. Highest risk dependency is ${top.name}@${top.version} with score ${scores[0].finalScore}. Ask me "Which dependency should I fix first" or "Explain the score for <name>".`;
}

function buildAssistantContext({ message, latestAt, scores, weights }) {
  const dependencies = scores.slice(0, 10).map((score) => ({
    name: score.dependency.name,
    version: score.dependency.version,
    ecosystem: score.dependency.ecosystem,
    finalScore: score.finalScore,
    riskLevel: riskLevel(score.finalScore),
    technicalSubscore: score.technicalSubscore,
    dependencySubscore: score.dependencySubscore,
    orgSubscore: score.orgSubscore,
    cvss: score.dependency.technicalScore?.cvss,
    exploitProbability: score.dependency.technicalScore?.exploitProbability,
    osvId: score.dependency.osvId,
    cveId: score.dependency.cveId
  }));

  return JSON.stringify({
    userQuestion: message,
    latestRun: latestAt.toISOString(),
    weights: {
      wT: weights?.wT ?? 0.4,
      wD: weights?.wD ?? 0.35,
      wO: weights?.wO ?? 0.25
    },
    dependencies
  });
}

router.post("/", requireAuth(), requireProjectAccess, validateBody(schema), async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  const message = req.validated.message;
  const intent = pickIntent(message);

  const latest = await prisma.hybridRiskScore.findFirst({
    where: { dependency: { projectId } },
    orderBy: { calculatedAt: "desc" }
  });

  if (!latest) {
    return res.json({
      answer: "I do not see any calculated scores for this project yet. Import dependencies, save an org profile, then run scoring.",
      aiProvider: "Local fallback"
    });
  }

  const latestAt = latest.calculatedAt;
  const scores = await prisma.hybridRiskScore.findMany({
    where: { calculatedAt: latestAt, dependency: { projectId } },
    include: { dependency: { include: { technicalScore: true } } },
    orderBy: { finalScore: "desc" }
  });

  const weights = await prisma.riskWeightConfig.findFirst({
    where: { projectId },
    orderBy: { createdAt: "desc" }
  });

  const localAnswer = buildLocalAnswer({ intent, message, latestAt, scores, weights });
  const ai = await generateAIResponse({
    systemPrompt: "You are a defensive application security assistant for a hybrid dependency risk dashboard. Answer only from the provided project risk metadata. Do not provide offensive exploit instructions or ask for secrets. Keep the same practical tone as an internal security engineer.",
    userPrompt: buildAssistantContext({ message, latestAt, scores, weights }),
    fallbackText: localAnswer
  });

  return res.json({
    answer: ai.text || localAnswer,
    aiProvider: ai.provider
  });
});

export default router;
