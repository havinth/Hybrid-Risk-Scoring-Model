import { prisma } from "../prisma.js";
import { sendThreatIntelAlert } from "./alertService.js";

const CISA_KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
const EPSS_URL = "https://api.first.org/data/v1/epss";
const OSV_VULN_URL = "https://api.osv.dev/v1/vulns";
const KEV_CACHE_TTL_MS = 60 * 60 * 1000;

let kevCache = {
  loadedAt: 0,
  byCve: new Map()
};

const osvAliasCache = new Map();
const priorityRank = { P1: 3, P2: 2, P3: 1 };

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function firstCve(value) {
  if (!value) return null;
  return String(value)
    .split(/[,\s]+/)
    .map((item) => item.trim().toUpperCase())
    .find((item) => /^CVE-\d{4}-\d{4,}$/.test(item)) || null;
}

function derivePriority(score) {
  if (score >= 70) return { priority: "P1", slaDays: 7 };
  if (score >= 40) return { priority: "P2", slaDays: 30 };
  return { priority: "P3", slaDays: 90 };
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function normaliseEpssNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function strongerPriority(next, current) {
  return (priorityRank[next] || 0) > (priorityRank[current] || 0);
}

export async function fetchCisaKevCatalog() {
  if (kevCache.byCve.size && Date.now() - kevCache.loadedAt < KEV_CACHE_TTL_MS) {
    return kevCache.byCve;
  }

  const response = await fetch(CISA_KEV_URL);
  if (!response.ok) throw new Error(`CISA KEV request failed with ${response.status}`);

  const catalog = await response.json();
  const vulnerabilities = Array.isArray(catalog?.vulnerabilities) ? catalog.vulnerabilities : [];
  const byCve = new Map();

  for (const item of vulnerabilities) {
    const cveId = firstCve(item?.cveID);
    if (cveId) byCve.set(cveId, item);
  }

  kevCache = { loadedAt: Date.now(), byCve };
  return byCve;
}

export async function checkCveInKev(cveId) {
  if (!cveId) return null;
  try {
    const catalog = await fetchCisaKevCatalog();
    return catalog.get(String(cveId).toUpperCase()) || null;
  } catch (error) {
    console.error(`[threat-intel] CISA KEV lookup failed: ${error.message}`);
    return null;
  }
}

export async function fetchEpssForCve(cveId) {
  if (!cveId) return { epssScore: null, epssPercentile: null };

  try {
    const url = `${EPSS_URL}?cve=${encodeURIComponent(cveId)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`EPSS request failed with ${response.status}`);

    const body = await response.json();
    const record = Array.isArray(body?.data) ? body.data[0] : null;
    return {
      epssScore: normaliseEpssNumber(record?.epss),
      epssPercentile: normaliseEpssNumber(record?.percentile)
    };
  } catch (error) {
    console.error(`[threat-intel] EPSS lookup failed for ${cveId}: ${error.message}`);
    return { epssScore: null, epssPercentile: null };
  }
}

async function fetchCveAliasFromOsv(osvId) {
  const primaryOsvId = String(osvId || "").split(",")[0].trim();
  if (!primaryOsvId || primaryOsvId === "offline-fallback" || primaryOsvId === "manual-json") return null;
  if (osvAliasCache.has(primaryOsvId)) return osvAliasCache.get(primaryOsvId);

  try {
    const response = await fetch(`${OSV_VULN_URL}/${encodeURIComponent(primaryOsvId)}`);
    if (!response.ok) throw new Error(`OSV request failed with ${response.status}`);
    const body = await response.json();
    const cveId = firstCve([body?.id, ...(Array.isArray(body?.aliases) ? body.aliases : [])].join(" "));
    osvAliasCache.set(primaryOsvId, cveId);
    return cveId;
  } catch (error) {
    console.error(`[threat-intel] OSV alias lookup failed for ${primaryOsvId}: ${error.message}`);
    osvAliasCache.set(primaryOsvId, null);
    return null;
  }
}

export async function extractCveIdFromFinding(finding) {
  return firstCve(finding?.cveId) || await fetchCveAliasFromOsv(finding?.osvId);
}

export function calculateThreatAdjustedPriority(input) {
  const originalPriority = input.originalPriority || "P3";
  const originalSlaDays = input.originalSlaDays ?? 90;
  const reasons = [];

  if (input.isKev) {
    reasons.push("CISA KEV known exploited vulnerability");
    return { adjustedPriority: "P1", adjustedSlaDays: 3, escalationReason: reasons.join("; ") };
  }

  if ((input.epssScore ?? 0) >= 0.7) {
    reasons.push("High EPSS exploit probability");
    return { adjustedPriority: "P1", adjustedSlaDays: 7, escalationReason: reasons.join("; ") };
  }

  if ((input.epssScore ?? 0) >= 0.3 && input.exposureLevel === "Internet-facing") {
    reasons.push("Internet-facing system with elevated exploit probability");
    return { adjustedPriority: "P1", adjustedSlaDays: 7, escalationReason: reasons.join("; ") };
  }

  if (input.businessCriticality === "High" && originalPriority === "P2") {
    reasons.push("Business-critical asset");
    return { adjustedPriority: "P1", adjustedSlaDays: 7, escalationReason: reasons.join("; ") };
  }

  return {
    adjustedPriority: originalPriority,
    adjustedSlaDays: originalSlaDays,
    escalationReason: input.escalationReason || null
  };
}

function applyManualOverride(calculated, context = {}) {
  if (!context.manualPriority) return calculated;
  const defaultSlaDays = { P1: 7, P2: 30, P3: 90 }[context.manualPriority] || calculated.adjustedSlaDays;

  return {
    adjustedPriority: context.manualPriority,
    adjustedSlaDays: context.manualSlaDays ?? defaultSlaDays,
    escalationReason: context.manualEscalationReason || calculated.escalationReason || "Manual analyst escalation"
  };
}

async function latestScoreMap(projectId) {
  const latest = await prisma.hybridRiskScore.findFirst({
    where: { dependency: { projectId } },
    orderBy: { calculatedAt: "desc" }
  });
  if (!latest) return new Map();

  const scores = await prisma.hybridRiskScore.findMany({
    where: { calculatedAt: latest.calculatedAt, dependency: { projectId } }
  });
  return new Map(scores.map((score) => [score.dependencyId, score]));
}

function mergeSources(remediationTasks, dependencies, scoreMap) {
  const sources = new Map();

  for (const task of remediationTasks) {
    const key = task.dependencyId ? `dep:${task.dependencyId}` : `task:${task.packageName}:${task.currentVersion}:${task.ecosystem}:${task.cveId || task.osvId || ""}`;
    sources.set(key, {
      dependencyId: task.dependencyId,
      packageName: task.packageName,
      currentVersion: task.currentVersion,
      ecosystem: task.ecosystem,
      osvId: task.osvId,
      cveId: task.cveId,
      originalPriority: task.priority,
      originalSlaDays: task.slaDays,
      remediationTaskId: task.id
    });
  }

  for (const dependency of dependencies) {
    const key = `dep:${dependency.id}`;
    if (sources.has(key)) continue;
    const derived = derivePriority(scoreMap.get(dependency.id)?.finalScore || 0);
    sources.set(key, {
      dependencyId: dependency.id,
      packageName: dependency.name,
      currentVersion: dependency.version,
      ecosystem: dependency.ecosystem,
      osvId: dependency.osvId,
      cveId: dependency.cveId,
      originalPriority: derived.priority,
      originalSlaDays: derived.slaDays,
      remediationTaskId: null
    });
  }

  return [...sources.values()];
}

async function upsertFinding(projectId, source, cveId, data) {
  const existing = await prisma.threatIntelFinding.findFirst({
    where: {
      projectId,
      packageName: source.packageName,
      currentVersion: source.currentVersion,
      ecosystem: source.ecosystem,
      cveId
    }
  });

  if (existing) {
    const adjusted = applyManualOverride(data, existing);
    return prisma.threatIntelFinding.update({
      where: { id: existing.id },
      data: {
        ...data,
        adjustedPriority: adjusted.adjustedPriority,
        adjustedSlaDays: adjusted.adjustedSlaDays,
        escalationReason: adjusted.escalationReason,
        exposureLevel: existing.exposureLevel,
        businessCriticality: existing.businessCriticality,
        analystNote: existing.analystNote,
        manualPriority: existing.manualPriority,
        manualSlaDays: existing.manualSlaDays,
        manualEscalationReason: existing.manualEscalationReason
      }
    });
  }

  return prisma.threatIntelFinding.create({ data });
}

async function maybeEscalateRemediationTask(source, adjusted, escalationReason) {
  if (!source.remediationTaskId) return false;
  if (!strongerPriority(adjusted.adjustedPriority, source.originalPriority)) return false;

  const task = await prisma.remediationTask.findUnique({ where: { id: source.remediationTaskId } });
  if (!task) return false;

  const reasonLine = escalationReason ? `Threat intel escalation: ${escalationReason}` : "Threat intel escalation";
  const existingNotes = task.notes || "";
  const notes = existingNotes.includes(reasonLine)
    ? existingNotes
    : [existingNotes, reasonLine].filter(Boolean).join("\n");

  await prisma.remediationTask.update({
    where: { id: task.id },
    data: {
      priority: adjusted.adjustedPriority,
      riskLevel: adjusted.adjustedPriority === "P1" ? "High" : task.riskLevel,
      slaDays: adjusted.adjustedSlaDays,
      dueDate: addDays(new Date(), adjusted.adjustedSlaDays),
      notes
    }
  });

  return true;
}

export async function enrichProjectThreatIntel(projectId) {
  const [remediationTasks, dependencies, scoreMap] = await Promise.all([
    prisma.remediationTask.findMany({ where: { projectId } }),
    prisma.dependency.findMany({
      where: {
        projectId,
        OR: [{ osvId: { not: null } }, { cveId: { not: null } }]
      }
    }),
    latestScoreMap(projectId)
  ]);

  const sources = mergeSources(remediationTasks, dependencies, scoreMap);
  const findings = [];
  let kevCount = 0;
  let highEpssCount = 0;
  let escalatedCount = 0;

  for (const source of sources) {
    const cveId = await extractCveIdFromFinding(source);
    if (!cveId) continue;

    const existingContext = await prisma.threatIntelFinding.findFirst({
      where: {
        projectId,
        packageName: source.packageName,
        currentVersion: source.currentVersion,
        ecosystem: source.ecosystem,
        cveId
      },
      select: {
        exposureLevel: true,
        businessCriticality: true,
        manualPriority: true,
        manualSlaDays: true,
        manualEscalationReason: true
      }
    });
    const exposureLevel = existingContext?.exposureLevel || "Unknown";
    const businessCriticality = existingContext?.businessCriticality || "Medium";
    const kev = await checkCveInKev(cveId);
    const epss = await fetchEpssForCve(cveId);
    const calculated = calculateThreatAdjustedPriority({
      isKev: Boolean(kev),
      epssScore: epss.epssScore,
      exposureLevel,
      businessCriticality,
      originalPriority: source.originalPriority,
      originalSlaDays: source.originalSlaDays
    });
    const adjusted = applyManualOverride(calculated, existingContext || {});

    const data = {
      projectId,
      dependencyId: source.dependencyId || null,
      packageName: source.packageName,
      currentVersion: source.currentVersion,
      ecosystem: source.ecosystem,
      osvId: source.osvId || null,
      cveId,
      isKev: Boolean(kev),
      kevDateAdded: parseDate(kev?.dateAdded),
      kevDueDate: parseDate(kev?.dueDate),
      kevKnownRansomwareUse: kev?.knownRansomwareCampaignUse || null,
      kevRequiredAction: kev?.requiredAction || null,
      kevNotes: kev?.notes || null,
      epssScore: epss.epssScore,
      epssPercentile: epss.epssPercentile,
      exposureLevel,
      businessCriticality,
      originalPriority: source.originalPriority,
      adjustedPriority: adjusted.adjustedPriority,
      originalSlaDays: source.originalSlaDays,
      adjustedSlaDays: adjusted.adjustedSlaDays,
      escalationReason: adjusted.escalationReason
    };

    const finding = await upsertFinding(projectId, source, cveId, data);
    const escalated = await maybeEscalateRemediationTask(source, adjusted, adjusted.escalationReason);
    sendThreatIntelAlert(projectId, finding).catch((error) => {
      console.error(`[alerts] Threat intel alert failed: ${error.message}`);
    });
    findings.push(finding);

    if (finding.isKev) kevCount += 1;
    if ((finding.epssScore ?? 0) >= 0.7) highEpssCount += 1;
    if (escalated || strongerPriority(finding.adjustedPriority, finding.originalPriority)) escalatedCount += 1;
  }

  return {
    total: findings.length,
    kevCount,
    highEpssCount,
    escalatedCount,
    findings
  };
}

export async function recalculateFindingContext(projectId, findingId, context) {
  const finding = await prisma.threatIntelFinding.findFirst({
    where: { id: findingId, projectId }
  });
  if (!finding) return null;

  const exposureLevel = context.exposureLevel ?? finding.exposureLevel;
  const businessCriticality = context.businessCriticality ?? finding.businessCriticality;
  const analystNote = context.analystNote ?? finding.analystNote;
  const manualPriority = context.manualPriority === "" ? null : context.manualPriority ?? finding.manualPriority;
  const manualSlaDays = context.manualSlaDays === null ? null : context.manualSlaDays ?? finding.manualSlaDays;
  const manualEscalationReason = context.manualEscalationReason === "" ? null : context.manualEscalationReason ?? finding.manualEscalationReason;
  const calculated = calculateThreatAdjustedPriority({
    isKev: finding.isKev,
    epssScore: finding.epssScore,
    exposureLevel,
    businessCriticality,
    originalPriority: finding.originalPriority,
    originalSlaDays: finding.originalSlaDays
  });
  const adjusted = applyManualOverride(calculated, { manualPriority, manualSlaDays, manualEscalationReason });

  const updated = await prisma.threatIntelFinding.update({
    where: { id: finding.id },
    data: {
      exposureLevel,
      businessCriticality,
      adjustedPriority: adjusted.adjustedPriority,
      adjustedSlaDays: adjusted.adjustedSlaDays,
      escalationReason: adjusted.escalationReason,
      analystNote,
      manualPriority,
      manualSlaDays,
      manualEscalationReason
    }
  });

  const source = {
    remediationTaskId: null,
    originalPriority: finding.originalPriority
  };

  if (finding.dependencyId) {
    const task = await prisma.remediationTask.findFirst({
      where: { projectId, dependencyId: finding.dependencyId }
    });
    source.remediationTaskId = task?.id || null;
  }
  await maybeEscalateRemediationTask(source, adjusted, adjusted.escalationReason);
  sendThreatIntelAlert(projectId, updated).catch((error) => {
    console.error(`[alerts] Threat intel alert failed: ${error.message}`);
  });

  return updated;
}
