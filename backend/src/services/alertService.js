import { prisma } from "../prisma.js";
import { config } from "../config.js";
import { sendEmail } from "./emailService.js";

function dedupeKeyForVulnerability(item) {
  const parts = [
    "new-vulnerability",
    item.packageName || item.name,
    item.currentVersion || item.version || "",
    item.ecosystem || ""
  ];
  if (item.osvId) parts.push(item.osvId);
  return parts.join(":");
}

function severityFor(item) {
  if (item.severity) return item.severity;
  if (item.riskLevel === "High" || item.priority === "P1") return "High";
  if ((item.cvssScore ?? 0) >= 7) return "High";
  if ((item.cvssScore ?? 0) >= 4) return "Medium";
  return "Medium";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function projectRecipients(projectId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { owner: { select: { email: true } } }
  });

  const configuredRecipients = await prisma.alertRecipient.findMany({
    where: { projectId, enabled: true },
    orderBy: { createdAt: "desc" }
  });

  const recipientsByEmail = new Map();
  if (project?.owner?.email) {
    recipientsByEmail.set(project.owner.email.toLowerCase(), {
      email: project.owner.email.toLowerCase(),
      source: "registered_email"
    });
  }

  for (const recipient of configuredRecipients) {
    const email = recipient.email.toLowerCase();
    recipientsByEmail.set(email, { ...recipient, email, source: "configured" });
  }

  return [...recipientsByEmail.values()];
}

function alertLinks() {
  return [
    `Dashboard: ${config.appBaseUrl}/app`,
    `Remediation: ${config.appBaseUrl}/app/remediation`,
    `Scan History: ${config.appBaseUrl}/app/scan-history`
  ];
}

function buildEmail({ project, alert, riskLevel, hybridRiskScore, recommendedFix }) {
  const lines = [
    `Project: ${project.name}`,
    `Package: ${alert.packageName}`,
    `Version: ${alert.currentVersion || "-"}`,
    `Ecosystem: ${alert.ecosystem || "-"}`,
    `OSV ID: ${alert.osvId || "-"}`,
    `CVE ID: ${alert.cveId || "-"}`,
    `Risk level: ${riskLevel || alert.severity || "-"}`,
    `Hybrid risk score: ${hybridRiskScore ?? "-"}`,
    `Recommended fix: ${recommendedFix || "-"}`,
    "",
    ...alertLinks()
  ];

  const htmlRows = lines.map((line) => {
    if (!line) return "<br />";
    const [label, ...rest] = line.split(": ");
    return `<div><strong>${escapeHtml(label)}:</strong> ${escapeHtml(rest.join(": "))}</div>`;
  }).join("");

  return {
    text: lines.join("\n"),
    html: `<div>${htmlRows}</div>`
  };
}

async function createAndSendAlert(projectId, payload) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return { alertStatus: "failed", created: 0, sent: 0, deduped: 0, error: "Project not found" };

  const recipients = await projectRecipients(projectId);
  const recipientEmails = recipients.map((recipient) => recipient.email);
  const recipientsText = recipientEmails.join(", ");

  try {
    const existing = payload.dedupeKey
      ? await prisma.alertEvent.findUnique({
          where: { projectId_dedupeKey: { projectId, dedupeKey: payload.dedupeKey } }
        })
      : null;
    if (existing) {
      return { alertStatus: "deduped", created: 0, sent: 0, deduped: 1, event: existing };
    }

    const event = await prisma.alertEvent.create({
      data: {
        projectId,
        dependencyId: payload.dependencyId || null,
        remediationTaskId: payload.remediationTaskId || null,
        alertType: payload.alertType,
        severity: payload.severity,
        packageName: payload.packageName,
        currentVersion: payload.currentVersion || null,
        ecosystem: payload.ecosystem || null,
        osvId: payload.osvId || null,
        cveId: payload.cveId || null,
        subject: payload.subject,
        message: payload.message,
        recipients: recipientsText || null,
        status: recipients.length ? "pending" : "no_recipients",
        dedupeKey: payload.dedupeKey || null
      }
    });

    if (!recipients.length) {
      return { alertStatus: "no_recipients", created: 1, sent: 0, deduped: 0, event };
    }

    const body = buildEmail({
      project,
      alert: payload,
      riskLevel: payload.riskLevel,
      hybridRiskScore: payload.hybridRiskScore,
      recommendedFix: payload.recommendedFix
    });

    const emailResult = await sendEmail({
      to: recipientEmails,
      subject: payload.subject,
      text: body.text,
      html: body.html
    });

    const updated = await prisma.alertEvent.update({
      where: { id: event.id },
      data: {
        status: emailResult.status,
        errorMessage: emailResult.error,
        sentAt: emailResult.sent ? new Date() : null
      }
    });

    return {
      alertStatus: emailResult.status,
      created: 1,
      sent: emailResult.sent ? recipientEmails.length : 0,
      deduped: 0,
      event: updated,
      error: emailResult.error
    };
  } catch (error) {
    console.error(`[alerts] Alert processing failed for project ${projectId}: ${error.message}`);
    return { alertStatus: "failed", created: 0, sent: 0, deduped: 0, error: error.message };
  }
}

function aggregate(results) {
  if (!results.length) return { alertStatus: config.alertsEnabled ? "deduped" : "disabled", created: 0, sent: 0, deduped: 0 };
  const created = results.reduce((sum, item) => sum + (item.created || 0), 0);
  const sent = results.reduce((sum, item) => sum + (item.sent || 0), 0);
  const deduped = results.reduce((sum, item) => sum + (item.deduped || 0), 0);
  const statuses = results.map((item) => item.alertStatus);
  const alertStatus = statuses.includes("sent")
    ? "sent"
    : statuses.includes("failed")
      ? "failed"
      : statuses.includes("no_recipients")
        ? "no_recipients"
        : statuses.includes("disabled")
          ? "disabled"
          : "deduped";
  return { alertStatus, created, sent, deduped };
}

export async function sendVulnerabilityAlerts(projectId, scanResult) {
  const imported = Array.isArray(scanResult?.importedDependencies) ? scanResult.importedDependencies : [];
  const results = [];

  for (const item of imported) {
    const packageName = item.packageName || item.name;
    const currentVersion = item.currentVersion || item.version;
    if (!packageName) continue;

    const subject = `[Hybrid Risk Alert] Vulnerability detected: ${packageName} ${currentVersion || ""}`.trim();
    const severity = severityFor(item);
    const dedupeKey = dedupeKeyForVulnerability({ ...item, packageName, currentVersion });
    const dependency = await prisma.dependency.findFirst({
      where: {
        projectId,
        name: packageName,
        version: currentVersion || "",
        ecosystem: item.ecosystem || ""
      },
      include: { technicalScore: true }
    });

    results.push(await createAndSendAlert(projectId, {
      alertType: "new_vulnerability",
      severity,
      packageName,
      currentVersion,
      ecosystem: item.ecosystem || null,
      osvId: item.osvId || dependency?.osvId || null,
      cveId: item.cveId || dependency?.cveId || null,
      dependencyId: item.dependencyId || dependency?.id || null,
      subject,
      message: `New vulnerable dependency detected for ${packageName}${currentVersion ? ` ${currentVersion}` : ""}.`,
      dedupeKey,
      riskLevel: severity,
      hybridRiskScore: item.hybridRiskScore || null
    }));
  }

  return aggregate(results);
}

export async function sendHighRiskRemediationAlert(projectId, task) {
  if (!task || task.priority !== "P1") return { alertStatus: "deduped", created: 0, sent: 0, deduped: 0 };

  return createAndSendAlert(projectId, {
    alertType: "high_risk_remediation",
    severity: "High",
    packageName: task.packageName,
    currentVersion: task.currentVersion,
    ecosystem: task.ecosystem,
    osvId: task.osvId,
    cveId: task.cveId,
    dependencyId: task.dependencyId,
    remediationTaskId: task.id,
    subject: `[Hybrid Risk Alert] Vulnerability detected: ${task.packageName} ${task.currentVersion}`,
    message: `High-risk remediation task generated for ${task.packageName} with priority ${task.priority}.`,
    dedupeKey: `high-risk-remediation:${task.id}`,
    riskLevel: task.riskLevel,
    hybridRiskScore: task.hybridRiskScore,
    recommendedFix: task.recommendedFix
  });
}

export async function sendThreatIntelAlert(projectId, finding) {
  const shouldAlert = finding?.isKev || finding?.adjustedPriority === "P1";
  if (!shouldAlert) return { alertStatus: "deduped", created: 0, sent: 0, deduped: 0 };

  return createAndSendAlert(projectId, {
    alertType: "threat_intel_escalation",
    severity: "High",
    packageName: finding.packageName,
    currentVersion: finding.currentVersion,
    ecosystem: finding.ecosystem,
    osvId: finding.osvId,
    cveId: finding.cveId,
    dependencyId: finding.dependencyId,
    subject: `[Hybrid Risk Alert] Vulnerability detected: ${finding.packageName} ${finding.currentVersion || ""}`.trim(),
    message: finding.escalationReason || "Threat intelligence escalated this vulnerability.",
    dedupeKey: `threat-intel:${finding.id}:${finding.adjustedPriority}:${finding.isKev}`,
    riskLevel: finding.adjustedPriority,
    recommendedFix: finding.kevRequiredAction
  });
}

export async function sendTestAlert(projectId) {
  return createAndSendAlert(projectId, {
    alertType: "test_alert",
    severity: "Medium",
    packageName: "test-alert",
    currentVersion: "0.0.0",
    ecosystem: "test",
    subject: "[Hybrid Risk Alert] Vulnerability detected: test-alert 0.0.0",
    message: "This is a defensive test alert from the Hybrid Risk Platform.",
    dedupeKey: `test-alert:${Date.now()}`
  });
}

export async function markAlertRead(projectId, alertId) {
  return prisma.alertEvent.updateMany({
    where: { projectId, id: alertId },
    data: { read: true }
  });
}

export async function markAllAlertsRead(projectId) {
  return prisma.alertEvent.updateMany({
    where: { projectId, read: false },
    data: { read: true }
  });
}
