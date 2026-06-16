import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { prisma } from "../prisma.js";
import {
  computeTechnicalSubscore,
  computeDependencySubscore,
  computeOrgSubscore,
  computeHybridRiskScore,
  riskLevel
} from "./scoring.js";
import {
  cleanPackageVersion,
  parseCycloneDxJson,
  parseOsvAdvisoryJson,
  parsePackageJsonDependencies,
  parseRequirementsTxt
} from "./dependencyParsers.js";

const OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "../..");

const inboxDir = path.join(backendRoot, "scan-inbox");
const processedDir = path.join(backendRoot, "scan-processed");
const failedDir = path.join(backendRoot, "scan-failed");

let timer = null;
let running = false;

const SCAN_INPUT_TYPES = {
  PACKAGE: "package",
  READY_DEPENDENCIES: "ready-dependencies"
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function daysSince(dateValue, fallback) {
  if (!dateValue) return fallback;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return fallback;
  return clamp(Math.floor((Date.now() - date.getTime()) / 86400000), 0, 5000);
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function cleanEcosystem(value, fallback = "npm") {
  return String(value || fallback).trim() || fallback;
}

function normalizeReadyDependency(dependency, source = "dependencies") {
  if (!dependency || typeof dependency !== "object" || Array.isArray(dependency)) return null;

  const name = String(dependency.name || "").trim();
  const version = cleanPackageVersion(dependency.version || dependency.packageVersion || "");
  if (!name || !version) return null;

  const releaseRecencyDays = Math.round(clamp(
    finiteNumber(dependency.releaseRecencyDays ?? dependency.release_recency_days, 180),
    0,
    5000
  ));
  const cvssScore = clamp(finiteNumber(dependency.cvssScore ?? dependency.cvss_score, 0), 0, 10);
  const exploitProbability = clamp(
    finiteNumber(dependency.exploitProbability ?? dependency.exploit_probability, cvssScore >= 9 ? 0.9 : 0.5),
    0,
    1
  );
  const exposureDays = Math.round(clamp(
    finiteNumber(dependency.exposureDays ?? dependency.exposure_days, releaseRecencyDays),
    0,
    5000
  ));

  return {
    name,
    version,
    ecosystem: cleanEcosystem(dependency.ecosystem),
    source,
    depth: Math.round(clamp(finiteNumber(dependency.depth, source === "dependencies" ? 0 : 1), 0, 50)),
    centrality: clamp(finiteNumber(dependency.centrality, source === "dependencies" ? 0.7 : 0.45), 0, 1),
    releaseRecencyDays,
    isOutdated: dependency.isOutdated ?? dependency.is_outdated ?? releaseRecencyDays > 180,
    cvssScore,
    exploitProbability,
    exposureDays,
    osvId: dependency.osvId || dependency.osv_id || "manual-json",
    cveId: dependency.cveId || dependency.cve_id || null,
    summary: dependency.summary || "Imported from background scan JSON"
  };
}

function normalizeReadyDependencies(dependencies, source = "dependencies") {
  if (!Array.isArray(dependencies)) return [];

  const byKey = new Map();
  for (const dependency of dependencies) {
    const normalized = normalizeReadyDependency(dependency, source);
    if (!normalized) continue;
    byKey.set(dependencyKey(normalized), normalized);
  }

  return [...byKey.values()];
}

function extractOsvDependencies(osvJson) {
  return parseOsvAdvisoryJson(osvJson)
    .map((dependency) => normalizeReadyDependency(dependency, "osv_json"))
    .filter(Boolean);
}

function readScanInputFromJson(scanJson) {
  const directDependencies = Array.isArray(scanJson)
    ? scanJson
    : Array.isArray(scanJson?.dependencies)
      ? scanJson.dependencies
      : null;

  if (directDependencies) {
    const dependencies = normalizeReadyDependencies(directDependencies, "dependencies");
    if (dependencies.length) {
      return { type: SCAN_INPUT_TYPES.READY_DEPENDENCIES, dependencies };
    }
  }

  const osvDependencies = extractOsvDependencies(scanJson);
  if (osvDependencies.length) {
    return { type: SCAN_INPUT_TYPES.READY_DEPENDENCIES, dependencies: osvDependencies };
  }

  return { type: SCAN_INPUT_TYPES.PACKAGE, dependencies: parsePackageJsonDependencies(scanJson) };
}

function parseScanJson(raw) {
  const trimmed = raw.replace(/^\uFEFF/, "").trim();

  try {
    return JSON.parse(trimmed);
  } catch (error) {
    if (/^"[^"]+"\s*:/.test(trimmed)) {
      try {
        return JSON.parse(`{${trimmed}}`);
      } catch {
        throw error;
      }
    }

    throw error;
  }
}

async function readScanInput(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  const scanJson = parseScanJson(raw);
  return readScanInputFromJson(scanJson);
}

async function findPackageFiles() {
  await ensureScanFolders();
  const dirs = [inboxDir, processedDir];
  const files = [];

  for (const dir of dirs) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".json")) continue;
      files.push(path.join(dir, entry.name));
    }
  }

  return files;
}

function severityRank(value = "") {
  const text = String(value).toUpperCase();
  if (text.includes("CRITICAL")) return 9.8;
  if (text.includes("HIGH")) return 8.0;
  if (text.includes("MODERATE") || text.includes("MEDIUM")) return 6.0;
  if (text.includes("LOW")) return 3.0;
  return 5.0;
}

function cvssFromVector(score = "") {
  const text = String(score).trim();
  if (text.toUpperCase().startsWith("CVSS:")) return null;

  const numeric = text.match(/\b([0-9](?:\.[0-9])?|10(?:\.0)?)\b/);
  return numeric ? Number(numeric[1]) : null;
}

function estimateCvss(vuln) {
  const severities = Array.isArray(vuln?.severity) ? vuln.severity : [];

  for (const severity of severities) {
    const cvss = cvssFromVector(severity?.score);
    if (cvss !== null) return clamp(cvss, 0, 10);
  }

  const databaseSpecific = vuln?.database_specific || {};
  if (databaseSpecific.severity) return severityRank(databaseSpecific.severity);

  return severityRank(`${vuln?.summary || ""} ${vuln?.details || ""}`);
}

function estimateExploitProbability(vuln, cvss) {
  const refs = Array.isArray(vuln?.references) ? vuln.references : [];
  const text = `${vuln?.summary || ""} ${vuln?.details || ""} ${refs.map((r) => `${r.type || ""} ${r.url || ""}`).join(" ")}`.toLowerCase();

  let probability = 0.15;
  if (cvss >= 9) probability = 0.75;
  else if (cvss >= 7) probability = 0.55;
  else if (cvss >= 4) probability = 0.3;

  if (text.includes("exploit") || text.includes("poc") || text.includes("proof-of-concept")) probability += 0.15;
  if (text.includes("remote code execution") || text.includes("rce")) probability += 0.1;
  if (refs.some((r) => String(r.type).toUpperCase() === "EXPLOIT")) probability += 0.2;

  return clamp(Math.round(probability * 100) / 100, 0, 1);
}

async function queryOsv(dependencies) {
  const queries = dependencies.map((dependency) => ({
    package: {
      name: dependency.name,
      ecosystem: dependency.ecosystem || "npm"
    },
    version: dependency.version
  }));

  const response = await fetch(OSV_BATCH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ queries })
  });

  if (!response.ok) {
    throw new Error(`OSV returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  return Array.isArray(payload?.results) ? payload.results : [];
}

function buildOfflineVulnerabilityPayloads(dependencies, reason = "OSV unavailable") {
  return dependencies.map((dependency) => {
    const isDirect = dependency.source === "dependencies";
    const recencyDays = 365;
    const cvssScore = isDirect ? 7.5 : 6.5;

    return {
      name: dependency.name,
      version: dependency.version,
      ecosystem: dependency.ecosystem || "npm",
      depth: isDirect ? 0 : 1,
      centrality: isDirect ? 0.7 : 0.45,
      releaseRecencyDays: recencyDays,
      isOutdated: true,
      cvssScore,
      exploitProbability: isDirect ? 0.55 : 0.35,
      exposureDays: recencyDays,
      osvId: "offline-fallback",
      cveId: null,
      summary: `Imported without live OSV lookup: ${reason}`
    };
  });
}

function toDependencyPayload(dependency, vuln) {
  const cvss = estimateCvss(vuln);
  const ageDays = daysSince(vuln?.published || vuln?.modified, 180);

  return {
    name: dependency.name,
    version: dependency.version,
    ecosystem: dependency.ecosystem || "npm",
    depth: dependency.source === "dependencies" ? 0 : 1,
    centrality: dependency.source === "dependencies" ? 0.7 : 0.45,
    releaseRecencyDays: ageDays,
    isOutdated: ageDays > 180,
    cvssScore: cvss,
    exploitProbability: estimateExploitProbability(vuln, cvss),
    exposureDays: ageDays,
    osvId: vuln?.id || "unknown",
    cveId: Array.isArray(vuln?.aliases) ? vuln.aliases.find((alias) => String(alias).startsWith("CVE-")) || null : null,
    summary: vuln?.summary || vuln?.details || "No OSV summary available"
  };
}

function mergeVulnerablePayloads(payloads) {
  const byDependency = new Map();

  for (const payload of payloads) {
    const key = `${payload.name}\0${payload.version}\0${payload.ecosystem}`;
    const existing = byDependency.get(key);

    if (!existing) {
      byDependency.set(key, {
        ...payload,
        osvIds: [payload.osvId],
        cveIds: payload.cveId ? [payload.cveId] : [],
        summaries: [payload.summary]
      });
      continue;
    }

    existing.cvssScore = Math.max(existing.cvssScore, payload.cvssScore);
    existing.exploitProbability = Math.max(existing.exploitProbability, payload.exploitProbability);
    existing.exposureDays = Math.max(existing.exposureDays, payload.exposureDays);
    existing.releaseRecencyDays = Math.max(existing.releaseRecencyDays, payload.releaseRecencyDays);
    existing.isOutdated = existing.releaseRecencyDays > 180;
    existing.osvIds.push(payload.osvId);
    if (payload.cveId) existing.cveIds.push(payload.cveId);
    existing.summaries.push(payload.summary);
  }

  return [...byDependency.values()].map((payload) => ({
    ...payload,
    osvId: [...new Set(payload.osvIds)].join(", "),
    cveId: [...new Set(payload.cveIds || [])].join(", ") || null,
    summary: [...new Set(payload.summaries)].slice(0, 3).join(" | ")
  }));
}

function dependencyKey(dependency) {
  return `${dependency.name}\0${dependency.version}\0${dependency.ecosystem}`;
}

async function deleteDependencies(projectId, dependencyIds) {
  if (!dependencyIds.length) return 0;

  await prisma.$transaction([
    prisma.hybridRiskScore.deleteMany({
      where: {
        dependencyId: { in: dependencyIds }
      }
    }),
    prisma.technicalScore.deleteMany({
      where: {
        dependencyId: { in: dependencyIds }
      }
    }),
    prisma.dependency.deleteMany({
      where: {
        id: { in: dependencyIds },
        projectId
      }
    })
  ]);

  return dependencyIds.length;
}

async function removeStaleDependencies(projectId, currentVulnerableDependencies) {
  const currentKeys = new Set(currentVulnerableDependencies.map(dependencyKey));
  const existing = await prisma.dependency.findMany({
    where: { projectId },
    select: {
      id: true,
      name: true,
      version: true,
      ecosystem: true
    }
  });

  const staleIds = existing
    .filter((dependency) => !currentKeys.has(dependencyKey(dependency)))
    .map((dependency) => dependency.id);

  return deleteDependencies(projectId, staleIds);
}

export async function removeProjectDependenciesMissingFromScanFiles(projectId) {
  const filePaths = await findPackageFiles();
  if (!filePaths.length) {
    return { removed: 0, filePaths: [] };
  }

  const byKey = new Map();
  const validFiles = [];

  for (const filePath of filePaths) {
    try {
      const { dependencies } = await readScanInput(filePath);
      validFiles.push(filePath);
      for (const dependency of dependencies) {
        byKey.set(dependencyKey(dependency), dependency);
      }
    } catch (error) {
      console.warn(`[incoming-scanner] Skipping scan file ${filePath} during stale cleanup: ${error.message}`);
    }
  }

  if (!validFiles.length) {
    return { removed: 0, filePaths: [] };
  }

  const currentDependencies = [...byKey.values()];
  const removed = await removeStaleDependencies(projectId, currentDependencies);
  return { removed, filePaths: validFiles };
}

async function importVulnerableDependencies(projectId, vulnerableDependencies) {
  const imported = [];

  for (const d of vulnerableDependencies) {
    const dependency = await prisma.dependency.upsert({
      where: {
        projectId_name_version_ecosystem: {
          projectId,
          name: d.name,
          version: d.version,
          ecosystem: d.ecosystem
        }
      },
      update: {
        depth: d.depth,
        centrality: d.centrality,
        releaseRecencyDays: d.releaseRecencyDays,
        isOutdated: d.isOutdated,
        osvId: d.osvId || null,
        cveId: d.cveId || null,
        advisorySummary: d.summary || null
      },
      create: {
        projectId,
        name: d.name,
        version: d.version,
        ecosystem: d.ecosystem,
        depth: d.depth,
        centrality: d.centrality,
        releaseRecencyDays: d.releaseRecencyDays,
        isOutdated: d.isOutdated,
        osvId: d.osvId || null,
        cveId: d.cveId || null,
        advisorySummary: d.summary || null
      }
    });

    await prisma.technicalScore.upsert({
      where: { dependencyId: dependency.id },
      update: {
        cvssScore: d.cvssScore,
        exploitProbability: d.exploitProbability,
        exposureDays: d.exposureDays
      },
      create: {
        dependencyId: dependency.id,
        cvssScore: d.cvssScore,
        exploitProbability: d.exploitProbability,
        exposureDays: d.exposureDays
      }
    });

    imported.push({ ...d, dependencyId: dependency.id });
  }

  return imported;
}

function toImportedDependencyResponse(dependency) {
  return {
    name: dependency.name,
    version: dependency.version,
    ecosystem: dependency.ecosystem,
    osvId: dependency.osvId,
    cvssScore: dependency.cvssScore
  };
}

async function getWeights(projectId) {
  const latest = await prisma.riskWeightConfig.findFirst({
    where: { projectId },
    orderBy: { createdAt: "desc" }
  });

  if (latest) return { wT: latest.wT, wD: latest.wD, wO: latest.wO };

  const created = await prisma.riskWeightConfig.create({
    data: { projectId, wT: 0.4, wD: 0.35, wO: 0.25 }
  });

  return { wT: created.wT, wD: created.wD, wO: created.wO };
}

async function runHybridScoring(projectId) {
  let org = await prisma.orgProfile.findUnique({ where: { projectId } });
  if (!org) {
    org = await prisma.orgProfile.create({
      data: {
        projectId,
        patchLatencyDays: 30,
        governanceMaturity: 3,
        sbomCoveragePercent: 75
      }
    });
    console.warn(`[incoming-scanner] Project ${projectId} had no organisational profile. Created default profile for scoring.`);
  }

  const weights = await getWeights(projectId);
  const deps = await prisma.dependency.findMany({
    where: { projectId },
    include: { technicalScore: true }
  });

  if (!deps.length) return { skipped: true, reason: "No dependencies found" };

  const calculatedAt = new Date();
  const createdScores = await prisma.$transaction(async (tx) => {
    const rows = [];

    for (const d of deps) {
      if (!d.technicalScore) continue;

      const ts = computeTechnicalSubscore({
        cvssScore: d.technicalScore.cvssScore,
        exploitProbability: d.technicalScore.exploitProbability,
        exposureDays: d.technicalScore.exposureDays
      });

      const ds = computeDependencySubscore({
        depth: d.depth,
        centrality: d.centrality,
        releaseRecencyDays: d.releaseRecencyDays
      });

      const os = computeOrgSubscore({
        patchLatencyDays: org.patchLatencyDays,
        governanceMaturity: org.governanceMaturity,
        sbomCoveragePercent: org.sbomCoveragePercent
      });

      const finalScore = computeHybridRiskScore({ ts, ds, os, weights });

      const row = await tx.hybridRiskScore.create({
        data: {
          dependencyId: d.id,
          technicalSubscore: ts,
          dependencySubscore: ds,
          orgSubscore: os,
          finalScore,
          calculatedAt
        }
      });

      rows.push({ ...row, name: d.name, version: d.version, ecosystem: d.ecosystem, riskLevel: riskLevel(finalScore) });
    }

    return rows;
  });

  return { skipped: false, calculatedAt, created: createdScores.length };
}

async function ensureScanFolders() {
  await Promise.all([
    fs.mkdir(inboxDir, { recursive: true }),
    fs.mkdir(processedDir, { recursive: true }),
    fs.mkdir(failedDir, { recursive: true })
  ]);
}

async function moveFile(sourcePath, targetDir) {
  const parsed = path.parse(sourcePath);
  const targetPath = path.join(targetDir, `${parsed.name}-${Date.now()}${parsed.ext}`);
  await fs.rename(sourcePath, targetPath);
  return targetPath;
}

async function processFile(filePath, projectId) {
  const fileName = path.basename(filePath);
  console.log(`[incoming-scanner] Processing ${fileName} for project ${projectId}`);

  const scanInput = await readScanInput(filePath);
  const dependencies = scanInput.dependencies;

  if (!dependencies.length) {
    const removed = await removeStaleDependencies(projectId, []);
    console.log(`[incoming-scanner] ${fileName}: no dependencies found, removed=${removed}`);
    return { scanned: 0, vulnerable: 0, imported: 0, removed, scored: false };
  }

  if (scanInput.type === SCAN_INPUT_TYPES.READY_DEPENDENCIES) {
    const imported = await importVulnerableDependencies(projectId, dependencies);
    const removed = await removeStaleDependencies(projectId, dependencies);
    const scoring = imported.length ? await runHybridScoring(projectId) : { skipped: true, reason: "No dependencies imported" };

    console.log(
      `[incoming-scanner] ${fileName}: imported ${imported.length} dependency rows from JSON, removed=${removed}`
    );

    if (scoring.skipped) {
      console.log(`[incoming-scanner] ${fileName}: scoring skipped - ${scoring.reason}`);
    } else {
      console.log(`[incoming-scanner] ${fileName}: scoring updated with ${scoring.created} rows`);
    }

    return {
      scanned: dependencies.length,
      vulnerable: dependencies.length,
      safe: 0,
      imported: imported.length,
      removed,
      scoring,
      importedDependencies: imported.map(toImportedDependencyResponse)
    };
  }

  let vulnerabilityFindings = [];
  try {
    const results = await queryOsv(dependencies);

    results.forEach((result, index) => {
      const vulns = Array.isArray(result?.vulns) ? result.vulns : [];
      for (const vuln of vulns) {
        vulnerabilityFindings.push(toDependencyPayload(dependencies[index], vuln));
      }
    });
  } catch (error) {
    console.warn(`[incoming-scanner] OSV lookup failed for ${fileName}: ${error.message}. Importing dependencies with offline fallback metadata.`);
    vulnerabilityFindings = buildOfflineVulnerabilityPayloads(dependencies, error.message);
  }

  const vulnerableDependencies = mergeVulnerablePayloads(vulnerabilityFindings);
  const vulnerableNames = new Set(vulnerableDependencies.map((d) => d.name));
  const imported = await importVulnerableDependencies(projectId, vulnerableDependencies);
  const removed = await removeStaleDependencies(projectId, vulnerableDependencies);
  const scoring = imported.length ? await runHybridScoring(projectId) : { skipped: true, reason: "No vulnerable dependencies" };

  console.log(
    `[incoming-scanner] ${fileName}: scanned=${dependencies.length}, vulnerable=${vulnerableNames.size}, safe=${dependencies.length - vulnerableNames.size}, imported=${imported.length}, removed=${removed}`
  );

  if (scoring.skipped) {
    console.log(`[incoming-scanner] ${fileName}: scoring skipped - ${scoring.reason}`);
  } else {
    console.log(`[incoming-scanner] ${fileName}: scoring updated with ${scoring.created} rows`);
  }

  return {
    scanned: dependencies.length,
    vulnerable: vulnerableNames.size,
    safe: dependencies.length - vulnerableNames.size,
    imported: imported.length,
    removed,
    scoring,
    importedDependencies: imported.map(toImportedDependencyResponse)
  };
}

export async function scanPackageJsonForProject(projectId, packageJson, options = {}) {
  const removeStale = options.removeStale ?? true;
  const scanInput = readScanInputFromJson(packageJson);

  if (scanInput.type !== SCAN_INPUT_TYPES.PACKAGE) {
    throw new Error("Request body must be a package.json object with dependency sections");
  }

  return scanDependenciesForProject(projectId, scanInput.dependencies, { removeStale });
}

export async function scanRequirementsTxtForProject(projectId, content, options = {}) {
  const removeStale = options.removeStale ?? true;
  const dependencies = parseRequirementsTxt(content);

  if (!dependencies.length) {
    throw new Error("requirements.txt must include at least one exact pinned dependency using ==");
  }

  return scanDependenciesForProject(projectId, dependencies, { removeStale });
}

export async function scanCycloneDxJsonForProject(projectId, content, options = {}) {
  const removeStale = options.removeStale ?? true;
  const dependencies = parseCycloneDxJson(content);

  if (!dependencies.length) {
    throw new Error("CycloneDX JSON must include at least one supported component with name, version, and ecosystem");
  }

  return scanDependenciesForProject(projectId, dependencies, { removeStale });
}

export async function scanOsvAdvisoryJsonForProject(projectId, content, options = {}) {
  const removeStale = options.removeStale ?? true;
  const dependencies = parseOsvAdvisoryJson(content);

  if (!dependencies.length) {
    throw new Error("OSV advisory JSON must include at least one affected package with name, ecosystem, and affected range data");
  }

  const imported = await importVulnerableDependencies(projectId, dependencies);
  const removed = removeStale ? await removeStaleDependencies(projectId, dependencies) : 0;
  const scoring = imported.length
    ? await runHybridScoring(projectId)
    : { skipped: true, reason: "No vulnerable dependencies" };

  return {
    scanned: dependencies.length,
    vulnerable: dependencies.length,
    safe: 0,
    imported: imported.length,
    removed,
    scoring,
    importedDependencies: imported.map(toImportedDependencyResponse)
  };
}

async function scanDependenciesForProject(projectId, dependencies, options = {}) {
  const removeStale = options.removeStale ?? true;

  if (!dependencies.length) {
    const removed = removeStale ? await removeStaleDependencies(projectId, []) : 0;
    return {
      scanned: 0,
      vulnerable: 0,
      safe: 0,
      imported: 0,
      removed,
      scoring: { skipped: true, reason: "No dependencies found" },
      importedDependencies: []
    };
  }

  let vulnerabilityFindings = [];
  try {
    const results = await queryOsv(dependencies);

    results.forEach((result, index) => {
      const vulns = Array.isArray(result?.vulns) ? result.vulns : [];
      for (const vuln of vulns) {
        vulnerabilityFindings.push(toDependencyPayload(dependencies[index], vuln));
      }
    });
  } catch (error) {
    console.warn(`[incoming-scanner] OSV lookup failed for API scan on project ${projectId}: ${error.message}. Importing dependencies with offline fallback metadata.`);
    vulnerabilityFindings = buildOfflineVulnerabilityPayloads(dependencies, error.message);
  }

  const vulnerableDependencies = mergeVulnerablePayloads(vulnerabilityFindings);
  const vulnerableNames = new Set(vulnerableDependencies.map((d) => d.name));
  const imported = await importVulnerableDependencies(projectId, vulnerableDependencies);
  const removed = removeStale ? await removeStaleDependencies(projectId, vulnerableDependencies) : 0;
  const scoring = imported.length
    ? await runHybridScoring(projectId)
    : { skipped: true, reason: "No vulnerable dependencies" };

  return {
    scanned: dependencies.length,
    vulnerable: vulnerableNames.size,
    safe: dependencies.length - vulnerableNames.size,
    imported: imported.length,
    removed,
    scoring,
    importedDependencies: imported.map(toImportedDependencyResponse)
  };
}

async function scanOnce(projectId) {
  if (running) return;
  running = true;

  try {
    await ensureScanFolders();
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      console.warn(`[incoming-scanner] AUTO_SCAN_PROJECT_ID=${projectId} does not match an existing project. Waiting for a valid project before scanning.`);
      return;
    }

    const entries = await fs.readdir(inboxDir, { withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".json"))
      .map((entry) => path.join(inboxDir, entry.name));

    for (const filePath of files) {
      try {
        await processFile(filePath, projectId);
        const movedTo = await moveFile(filePath, processedDir);
        console.log(`[incoming-scanner] Moved processed file to ${movedTo}`);
      } catch (error) {
        console.error(`[incoming-scanner] Failed to process ${path.basename(filePath)}: ${error.message}`);
        try {
          const movedTo = await moveFile(filePath, failedDir);
          console.log(`[incoming-scanner] Moved failed file to ${movedTo}`);
        } catch (moveError) {
          console.error(`[incoming-scanner] Could not move failed file ${path.basename(filePath)}: ${moveError.message}`);
        }
      }
    }
  } finally {
    running = false;
  }
}

async function resolveScanProjectId(configuredProjectId) {
  if (configuredProjectId !== null) return configuredProjectId;

  const latestProject = await prisma.project.findFirst({
    orderBy: { createdAt: "desc" },
    select: { id: true }
  });

  return latestProject?.id || null;
}

export async function startIncomingScanner() {
  const configuredProjectIdRaw = (process.env.AUTO_SCAN_PROJECT_ID || "").trim().toLowerCase();
  const configuredProjectId =
    configuredProjectIdRaw && configuredProjectIdRaw !== "latest"
      ? Number.parseInt(configuredProjectIdRaw, 10)
      : null;
  const intervalSeconds = Number.parseInt(process.env.AUTO_SCAN_INTERVAL_SECONDS || "30", 10);

  await ensureScanFolders();

  if (Number.isNaN(configuredProjectId)) {
    console.warn("[incoming-scanner] AUTO_SCAN_PROJECT_ID must be a project id, latest, or empty. Automatic scanning is disabled.");
    return null;
  }

  const intervalMs = Math.max(intervalSeconds, 5) * 1000;
  const targetDescription = configuredProjectId === null ? "latest project" : `project ${configuredProjectId}`;
  console.log(`[incoming-scanner] Enabled for ${targetDescription}. Watching ${inboxDir} every ${intervalMs / 1000}s.`);

  const run = async () => {
    const projectId = await resolveScanProjectId(configuredProjectId);

    if (!projectId) {
      console.warn("[incoming-scanner] No projects found. Waiting for a project before scanning.");
      return;
    }

    await scanOnce(projectId);
  };

  await run();
  timer = setInterval(() => {
    run().catch((error) => {
      console.error(`[incoming-scanner] Interval scan failed: ${error.message}`);
    });
  }, intervalMs);

  return timer;
}

export function stopIncomingScanner() {
  if (timer) clearInterval(timer);
  timer = null;
}
