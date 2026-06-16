import { prisma } from "../prisma.js";
import {
  scanCycloneDxJsonForProject,
  scanOsvAdvisoryJsonForProject,
  scanPackageJsonForProject,
  scanRequirementsTxtForProject
} from "./incomingScanner.js";
import { sendVulnerabilityAlerts } from "./alertService.js";

export function scoringStatus(scoring) {
  if (!scoring) return "unknown";
  return scoring.skipped ? "skipped" : "updated";
}

export function isIntakeValidationError(error) {
  return (
    error.message.includes("package.json") ||
    error.message.includes("dependency sections") ||
    error.message.includes("requirements.txt") ||
    error.message.includes("CycloneDX") ||
    error.message.includes("OSV advisory")
  );
}

async function createScanEvent(projectId, sourceApp, inputType) {
  try {
    return await prisma.scanEvent.create({
      data: {
        projectId,
        sourceApp,
        inputType,
        status: "running"
      }
    });
  } catch (error) {
    console.error(`[intake-scan] Failed to create scan event for project ${projectId}: ${error.message}`);
    return null;
  }
}

async function updateScanEvent(scanEventId, data) {
  if (!scanEventId) return;

  try {
    await prisma.scanEvent.update({
      where: { id: scanEventId },
      data
    });
  } catch (error) {
    console.error(`[intake-scan] Failed to update scan event ${scanEventId}: ${error.message}`);
  }
}

async function runScanner(projectId, inputType, content) {
  if (inputType === "requirements_txt") {
    return scanRequirementsTxtForProject(projectId, content, { removeStale: false });
  }

  if (inputType === "cyclonedx_json") {
    return scanCycloneDxJsonForProject(projectId, content, { removeStale: false });
  }

  if (inputType === "osv_json") {
    return scanOsvAdvisoryJsonForProject(projectId, content, { removeStale: false });
  }

  return scanPackageJsonForProject(projectId, content, { removeStale: false });
}

export async function processIntakeScan({ projectId, sourceApp, inputType, content, triggeredBy = "user", agentId = null }) {
  const scanEvent = await createScanEvent(projectId, sourceApp, inputType);

  try {
    const result = await runScanner(projectId, inputType, content);

    await updateScanEvent(scanEvent?.id, {
      status: "completed",
      scannedCount: result.scanned,
      vulnerableCount: result.vulnerable,
      safeCount: result.safe,
      importedCount: result.imported,
      completedAt: new Date()
    });

    const alertSummary = await sendVulnerabilityAlerts(projectId, result);

    return {
      ok: true,
      message: "Intake scan completed",
      scanEventId: scanEvent?.id || null,
      projectId,
      sourceApp,
      inputType,
      scanned: result.scanned,
      vulnerable: result.vulnerable,
      safe: result.safe,
      imported: result.imported,
      scannedCount: result.scanned,
      vulnerableCount: result.vulnerable,
      safeCount: result.safe,
      importedCount: result.imported,
      scoringStatus: scoringStatus(result.scoring),
      alertStatus: alertSummary.alertStatus,
      alertSummary,
      importedDependencies: result.importedDependencies || [],
      triggeredBy,
      agentId
    };
  } catch (error) {
    await updateScanEvent(scanEvent?.id, {
      status: "failed",
      errorMessage: error.message,
      completedAt: new Date()
    });
    throw error;
  }
}
