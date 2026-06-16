import { prisma } from "../prisma.js";
import { buildRemediationAIContext } from "./aiContextBuilder.js";
import { generateMitigationStrategy } from "./mitigationAdvisor.js";
import { buildRemediationIntelligence } from "./remediationIntelligence.js";
import { sendHighRiskRemediationAlert } from "./alertService.js";

export function classifyRisk(score) {
  if (score >= 70) return { riskLevel: "High", priority: "P1", slaDays: 7 };
  if (score >= 40) return { riskLevel: "Medium", priority: "P2", slaDays: 30 };
  return { riskLevel: "Low", priority: "P3", slaDays: 90 };
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function taskOrder() {
  return [
    { priority: "asc" },
    { hybridRiskScore: "desc" },
    { dueDate: "asc" },
    { createdAt: "desc" }
  ];
}

export async function listRemediationTasks(projectId) {
  return prisma.remediationTask.findMany({
    where: { projectId },
    orderBy: taskOrder()
  });
}

export async function generateRemediationTasks(projectId) {
  const latest = await prisma.hybridRiskScore.findFirst({
    where: { dependency: { projectId } },
    orderBy: { calculatedAt: "desc" }
  });

  if (!latest) return { generated: 0, updated: 0, tasks: [] };

  const scores = await prisma.hybridRiskScore.findMany({
    where: { calculatedAt: latest.calculatedAt, dependency: { projectId } },
    include: { dependency: true },
    orderBy: { finalScore: "desc" }
  });

  let generated = 0;
  let updated = 0;
  const tasks = [];

  for (const score of scores) {
    const dependency = score.dependency;
    const classification = classifyRisk(score.finalScore);
    const intelligenceInput = {
      packageName: dependency.name,
      currentVersion: dependency.version,
      ecosystem: dependency.ecosystem,
      osvId: dependency.osvId,
      cveId: dependency.cveId,
      title: dependency.advisorySummary,
      hybridRiskScore: score.finalScore,
      ...classification
    };
    const intelligence = await buildRemediationIntelligence(intelligenceInput);
    const existing = await prisma.remediationTask.findFirst({
      where: {
        projectId,
        dependencyId: dependency.id,
        packageName: dependency.name,
        currentVersion: dependency.version,
        ecosystem: dependency.ecosystem
      }
    });

    if (existing) {
      const dueDate = existing.dueDate || addDays(existing.createdAt, classification.slaDays);
      const task = await prisma.remediationTask.update({
        where: { id: existing.id },
        data: {
          hybridRiskScore: score.finalScore,
          riskLevel: classification.riskLevel,
          priority: classification.priority,
          slaDays: classification.slaDays,
          dueDate,
          recommendedFix: intelligence.recommendedFix,
          osvId: dependency.osvId,
          cveId: dependency.cveId,
          fixVersion: intelligence.fixVersion,
          fixSource: intelligence.fixSource,
          fixConfidence: intelligence.fixConfidence,
          remediationPath: intelligence.remediationPath,
          mitigationSummary: intelligence.strategy,
          verificationSteps: intelligence.verificationSteps,
          rolloutPlan: intelligence.rolloutPlan,
          rollbackPlan: intelligence.rollbackPlan,
          compensatingControls: intelligence.compensatingControls,
          references: intelligence.references,
          title: existing.title || `Remediate ${dependency.name}`
        }
      });
      updated += 1;
      tasks.push(task);
      sendHighRiskRemediationAlert(projectId, task).catch((error) => {
        console.error(`[alerts] High-risk remediation alert failed: ${error.message}`);
      });
      continue;
    }

    const now = new Date();
    const task = await prisma.remediationTask.create({
      data: {
        projectId,
        dependencyId: dependency.id,
        packageName: dependency.name,
        currentVersion: dependency.version,
        ecosystem: dependency.ecosystem,
        title: `Remediate ${dependency.name}`,
        hybridRiskScore: score.finalScore,
        riskLevel: classification.riskLevel,
        priority: classification.priority,
        osvId: dependency.osvId,
        cveId: dependency.cveId,
        recommendedFix: intelligence.recommendedFix,
        fixVersion: intelligence.fixVersion,
        fixSource: intelligence.fixSource,
        fixConfidence: intelligence.fixConfidence,
        remediationPath: intelligence.remediationPath,
        mitigationSummary: intelligence.strategy,
        verificationSteps: intelligence.verificationSteps,
        rolloutPlan: intelligence.rolloutPlan,
        rollbackPlan: intelligence.rollbackPlan,
        compensatingControls: intelligence.compensatingControls,
        references: intelligence.references,
        status: "Open",
        slaDays: classification.slaDays,
        dueDate: addDays(now, classification.slaDays)
      }
    });
    generated += 1;
    tasks.push(task);
    sendHighRiskRemediationAlert(projectId, task).catch((error) => {
      console.error(`[alerts] High-risk remediation alert failed: ${error.message}`);
    });
  }

  return { generated, updated, tasks };
}

export async function updateRemediationTask(projectId, taskId, data) {
  const task = await prisma.remediationTask.findFirst({
    where: { id: taskId, projectId }
  });
  if (!task) return null;

  return prisma.remediationTask.update({
    where: { id: taskId },
    data
  });
}

export async function refreshMitigationStrategy(projectId, taskId) {
  const task = await prisma.remediationTask.findFirst({
    where: { id: taskId, projectId }
  });
  if (!task) return null;

  const aiContext = await buildRemediationAIContext({ projectId, taskId });
  const intelligence = await generateMitigationStrategy(task, aiContext);
  const updatedTask = await prisma.remediationTask.update({
    where: { id: taskId },
    data: {
      recommendedFix: intelligence.recommendedFix,
      fixVersion: intelligence.fixVersion,
      fixSource: intelligence.fixSource,
      fixConfidence: intelligence.fixConfidence,
      remediationPath: intelligence.remediationPath,
      mitigationSummary: intelligence.strategy,
      verificationSteps: intelligence.verificationSteps,
      rolloutPlan: intelligence.rolloutPlan,
      rollbackPlan: intelligence.rollbackPlan,
      compensatingControls: intelligence.compensatingControls,
      references: intelligence.references
    }
  });

  return {
    task: updatedTask,
    aiProvider: intelligence.aiProvider || "local-fallback",
    aiContext
  };
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function remediationTasksToCsv(projectId, tasks) {
  const headers = [
    "Project ID",
    "Package",
    "Current Version",
    "Ecosystem",
    "OSV ID",
    "CVE ID",
    "Hybrid Risk Score",
    "Risk Level",
    "Priority",
    "Recommended Fix",
    "Fix Version",
    "Fix Source",
    "Fix Confidence",
    "Remediation Path",
    "Status",
    "Owner",
    "SLA Days",
    "Due Date",
    "Accepted Until",
    "Approved By",
    "Notes",
    "Verification Steps",
    "Compensating Controls",
    "References"
  ];

  const rows = tasks.map((task) => [
    projectId,
    task.packageName,
    task.currentVersion,
    task.ecosystem,
    task.osvId,
    task.cveId,
    task.hybridRiskScore,
    task.riskLevel,
    task.priority,
    task.recommendedFix,
    task.fixVersion,
    task.fixSource,
    task.fixConfidence,
    task.remediationPath,
    task.status,
    task.owner,
    task.slaDays,
    task.dueDate,
    task.acceptedUntil,
    task.approvedBy,
    task.notes,
    Array.isArray(task.verificationSteps) ? task.verificationSteps.join(" | ") : "",
    Array.isArray(task.compensatingControls) ? task.compensatingControls.join(" | ") : "",
    Array.isArray(task.references) ? task.references.join(" | ") : ""
  ].map(csvValue).join(","));

  return [headers.map(csvValue).join(","), ...rows].join("\n");
}
