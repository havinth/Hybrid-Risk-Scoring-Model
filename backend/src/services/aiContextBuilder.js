import { prisma } from "../prisma.js";

function iso(value) {
  return value instanceof Date ? value.toISOString() : value || null;
}

function directnessFromDepth(depth) {
  if (typeof depth !== "number") return "unknown";
  return depth <= 0 ? "direct" : "transitive";
}

export async function buildRemediationAIContext({ projectId, taskId }) {
  const task = await prisma.remediationTask.findFirst({
    where: { id: taskId, projectId }
  });
  if (!task) return null;

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      orgProfile: true,
      scanEvents: {
        orderBy: { createdAt: "desc" },
        take: 5
      }
    }
  });

  const dependency = task.dependencyId
    ? await prisma.dependency.findUnique({
        where: { id: task.dependencyId },
        include: {
          technicalScore: true,
          hybridScores: {
            orderBy: { calculatedAt: "desc" },
            take: 1
          }
        }
      })
    : await prisma.dependency.findFirst({
        where: {
          projectId,
          name: task.packageName,
          version: task.currentVersion,
          ecosystem: task.ecosystem
        },
        include: {
          technicalScore: true,
          hybridScores: {
            orderBy: { calculatedAt: "desc" },
            take: 1
          }
        }
      });

  const latestScan = project?.scanEvents?.[0] || null;
  const latestScore = dependency?.hybridScores?.[0] || null;

  return {
    project: {
      id: projectId,
      name: project?.name || `Project ${projectId}`,
      sourceApplication: latestScan?.sourceApp || "unknown",
      businessCriticality: "Medium",
      exposureLevel: "Unknown"
    },
    dependency: {
      packageName: task.packageName,
      currentVersion: task.currentVersion,
      ecosystem: task.ecosystem,
      directness: directnessFromDepth(dependency?.depth),
      depth: dependency?.depth ?? null,
      centrality: dependency?.centrality ?? null,
      isOutdated: dependency?.isOutdated ?? null,
      releaseRecencyDays: dependency?.releaseRecencyDays ?? null
    },
    vulnerability: {
      osvId: task.osvId || dependency?.osvId || null,
      cveId: task.cveId || dependency?.cveId || null,
      summary: task.title || dependency?.advisorySummary || "No advisory summary available"
    },
    risk: {
      hybridRiskScore: task.hybridRiskScore,
      riskLevel: task.riskLevel,
      priority: task.priority,
      slaDays: task.slaDays,
      dueDate: iso(task.dueDate),
      status: task.status,
      owner: task.owner || "Unassigned",
      technicalSubscore: latestScore?.technicalSubscore ?? null,
      dependencySubscore: latestScore?.dependencySubscore ?? null,
      orgSubscore: latestScore?.orgSubscore ?? null,
      cvssScore: dependency?.technicalScore?.cvssScore ?? null,
      exploitProbability: dependency?.technicalScore?.exploitProbability ?? null,
      exposureDays: dependency?.technicalScore?.exposureDays ?? null
    },
    fix: {
      recommendedFix: task.recommendedFix || "Manual review required",
      fixVersion: task.fixVersion || null,
      fixSource: task.fixSource || "Manual review required",
      fixConfidence: task.fixConfidence || "Low",
      remediationPath: task.remediationPath || null
    },
    organisation: {
      patchLatency: project?.orgProfile?.patchLatencyDays ?? null,
      governanceMaturity: project?.orgProfile?.governanceMaturity ?? null,
      sbomCoverage: project?.orgProfile?.sbomCoveragePercent ?? null
    },
    scanHistory: {
      latestScanDate: iso(latestScan?.completedAt || latestScan?.createdAt),
      sourceApp: latestScan?.sourceApp || "unknown",
      inputType: latestScan?.inputType || "unknown",
      recentScans: (project?.scanEvents || []).map((event) => ({
        sourceApp: event.sourceApp,
        inputType: event.inputType,
        status: event.status,
        scannedCount: event.scannedCount,
        vulnerableCount: event.vulnerableCount,
        safeCount: event.safeCount,
        importedCount: event.importedCount,
        createdAt: iso(event.createdAt),
        completedAt: iso(event.completedAt)
      }))
    }
  };
}
