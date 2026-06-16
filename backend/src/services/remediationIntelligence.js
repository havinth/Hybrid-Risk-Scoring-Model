const osvCache = new Map();
const npmCache = new Map();
const pypiCache = new Map();

function normalize(value) {
  return String(value || "").trim();
}

function sameText(a, b) {
  return normalize(a).toLowerCase() === normalize(b).toLowerCase();
}

function encodePackage(packageName) {
  return encodeURIComponent(packageName).replace(/^%40/, "@");
}

function isStableVersion(version) {
  const text = normalize(version).toLowerCase();
  return text && !/(alpha|beta|rc|next|snapshot|dev|nightly|canary)/.test(text);
}

function firstStable(versions = []) {
  return versions.find(isStableVersion) || null;
}

function fixedVersionsFromText(value) {
  const text = normalize(value);
  if (!text) return [];

  const versions = [];
  const fixedLine = text.match(/Fixed versions?:\s*([^\n]+)/i);
  if (fixedLine) {
    versions.push(...fixedLine[1].split(/[,|]/).map((part) => part.trim()));
  }

  const rangeMatches = text.matchAll(/\bfixed\s+([0-9][A-Za-z0-9._+-]*)/gi);
  for (const match of rangeMatches) {
    versions.push(match[1]);
  }

  return [...new Set(versions.filter(Boolean))];
}

function extractFixedVersions(affectedPackage) {
  const versions = [];
  const ranges = Array.isArray(affectedPackage?.ranges) ? affectedPackage.ranges : [];
  for (const range of ranges) {
    const events = Array.isArray(range?.events) ? range.events : [];
    for (const event of events) {
      if (event?.fixed) versions.push(event.fixed);
    }
  }
  return [...new Set(versions)].filter(Boolean);
}

function extractReferences(osv) {
  const refs = Array.isArray(osv?.references) ? osv.references : [];
  return refs.map((ref) => ref?.url).filter(Boolean).slice(0, 8);
}

function matchAffectedPackage(affected, packageName, ecosystem) {
  return affected.filter((entry) => {
    const pkg = entry?.package || {};
    return sameText(pkg.name, packageName) && (!ecosystem || sameText(pkg.ecosystem, ecosystem));
  });
}

export async function getOsvFixVersions(osvId, packageName, ecosystem) {
  const primaryOsvId = String(osvId || "").split(",")[0].trim();
  if (!primaryOsvId || primaryOsvId === "offline-fallback") {
    return { fixedVersions: [], references: [] };
  }

  const cacheKey = `${primaryOsvId}\0${packageName}\0${ecosystem}`;
  if (osvCache.has(cacheKey)) return osvCache.get(cacheKey);

  try {
    const response = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(primaryOsvId)}`);
    if (!response.ok) throw new Error(`OSV returned ${response.status}`);
    const osv = await response.json();
    const affected = Array.isArray(osv?.affected) ? osv.affected : [];
    const matched = matchAffectedPackage(affected, packageName, ecosystem);
    const fixedVersions = [...new Set(matched.flatMap(extractFixedVersions))];
    const result = { fixedVersions, references: extractReferences(osv) };
    osvCache.set(cacheKey, result);
    return result;
  } catch {
    const result = { fixedVersions: [], references: [] };
    osvCache.set(cacheKey, result);
    return result;
  }
}

export async function getNpmPackageInfo(packageName) {
  const cacheKey = normalize(packageName).toLowerCase();
  if (npmCache.has(cacheKey)) return npmCache.get(cacheKey);

  try {
    const response = await fetch(`https://registry.npmjs.org/${encodePackage(packageName)}`);
    if (!response.ok) throw new Error(`npm registry returned ${response.status}`);
    const data = await response.json();
    const latest = data?.["dist-tags"]?.latest || null;
    const versions = Object.keys(data?.versions || {}).reverse();
    const result = {
      latestVersion: isStableVersion(latest) ? latest : firstStable(versions),
      versions,
      references: [`https://www.npmjs.com/package/${packageName}`]
    };
    npmCache.set(cacheKey, result);
    return result;
  } catch {
    const result = { latestVersion: null, versions: [], references: [] };
    npmCache.set(cacheKey, result);
    return result;
  }
}

export async function getPypiPackageInfo(packageName) {
  const cacheKey = normalize(packageName).toLowerCase();
  if (pypiCache.has(cacheKey)) return pypiCache.get(cacheKey);

  try {
    const response = await fetch(`https://pypi.org/pypi/${encodeURIComponent(packageName)}/json`);
    if (!response.ok) throw new Error(`PyPI returned ${response.status}`);
    const data = await response.json();
    const latest = data?.info?.version || null;
    const versions = Object.keys(data?.releases || {}).reverse();
    const result = {
      latestVersion: isStableVersion(latest) ? latest : firstStable(versions),
      versions,
      references: [`https://pypi.org/project/${packageName}/`]
    };
    pypiCache.set(cacheKey, result);
    return result;
  } catch {
    const result = { latestVersion: null, versions: [], references: [] };
    pypiCache.set(cacheKey, result);
    return result;
  }
}

async function getRegistryFallback(packageName, ecosystem) {
  if (sameText(ecosystem, "npm")) return getNpmPackageInfo(packageName);
  if (sameText(ecosystem, "PyPI")) return getPypiPackageInfo(packageName);
  return { latestVersion: null, versions: [], references: [] };
}

function commandExamples(task, fixVersion) {
  const packageName = task.packageName;
  if (!fixVersion) return ["Check latest compatible version and update lockfile after testing."];
  if (sameText(task.ecosystem, "npm")) {
    return [
      `npm install ${packageName}@${fixVersion}`,
      `npm ls ${packageName}`,
      "npm test"
    ];
  }
  if (sameText(task.ecosystem, "PyPI")) {
    return [
      `pip install ${packageName}==${fixVersion}`,
      "pip freeze > requirements.lock.txt",
      "Run dependency audit and automated tests"
    ];
  }
  if (sameText(task.ecosystem, "Maven")) {
    return [
      `Update ${packageName} to ${fixVersion} in pom.xml or dependency management`,
      "mvn test",
      "Regenerate SBOM and run a follow-up scan"
    ];
  }
  return [`Upgrade ${packageName} to ${fixVersion} using the ecosystem package manager.`];
}

function buildStrategy({ task, recommendedFix, fixVersion, fixSource, fixConfidence, remediationPath }) {
  const action = fixVersion
    ? `Upgrade ${task.packageName} from ${task.currentVersion} to ${fixVersion}.`
    : recommendedFix;
  return [
    `A. Recommended action: ${action}`,
    `B. Upgrade or replacement path: ${remediationPath}`,
    `C. Testing plan: validate compatibility in staging, run unit and integration tests, and confirm the vulnerable package version is gone.`,
    `D. Deployment plan: deploy within the ${task.slaDays || 30}-day SLA using normal change control and monitor release health.`,
    `E. Rollback plan: keep the previous lockfile/build artifact available and roll back if tests, health checks, or user journeys fail.`,
    `F. Compensating controls: restrict exposed affected features, increase monitoring, and document temporary risk acceptance if patching is blocked.`,
    `G. Verification steps: regenerate the lockfile/SBOM, rerun the intake scan, and confirm remediation status in the Remediation Center.`,
    `H. Risk acceptance guidance: if remediation cannot complete before SLA expiry, record owner, reason, approval, expiry date, and review cadence.`,
    `Evidence: ${fixSource} with ${fixConfidence} confidence.`
  ].join("\n");
}

export async function buildRemediationIntelligence(taskOrFinding) {
  const task = {
    packageName: taskOrFinding.packageName || taskOrFinding.name,
    currentVersion: taskOrFinding.currentVersion || taskOrFinding.version,
    ecosystem: taskOrFinding.ecosystem,
    osvId: taskOrFinding.osvId,
    cveId: taskOrFinding.cveId,
    title: taskOrFinding.title,
    hybridRiskScore: taskOrFinding.hybridRiskScore || 0,
    riskLevel: taskOrFinding.riskLevel || "Low",
    priority: taskOrFinding.priority || "P3",
    slaDays: taskOrFinding.slaDays || 90,
    recommendedFix: taskOrFinding.recommendedFix
  };

  const osvEvidence = await getOsvFixVersions(task.osvId, task.packageName, task.ecosystem);
  const embeddedFixedVersions = fixedVersionsFromText(task.title);
  const osvFixVersion = firstStable([...osvEvidence.fixedVersions, ...embeddedFixedVersions]);
  const registryEvidence = osvFixVersion ? { latestVersion: null, references: [] } : await getRegistryFallback(task.packageName, task.ecosystem);

  let fixVersion = null;
  let fixSource = "Manual review required";
  let fixConfidence = "Low";
  let recommendedFix = "Verified fixed version unavailable from advisory data. Recommended fallback path generated: perform manual advisory review, consider replacing the package, and apply compensating controls.";

  if (osvFixVersion) {
    fixVersion = osvFixVersion;
    recommendedFix = `Upgrade to ${fixVersion}`;
    fixSource = osvEvidence.fixedVersions.includes(osvFixVersion) ? "OSV fixed version" : "Scanned advisory fixed version";
    fixConfidence = "High";
  } else if (registryEvidence.latestVersion) {
    fixVersion = registryEvidence.latestVersion;
    recommendedFix = `Upgrade to latest stable version ${fixVersion} after compatibility testing`;
    fixSource = "Package registry latest stable";
    fixConfidence = "Medium";
  }

  const remediationPath = fixVersion
    ? `Upgrade ${task.packageName} from ${task.currentVersion} to ${fixVersion}; if this dependency is transitive, upgrade the parent dependency or use overrides/resolutions only after review.`
    : "No verified safe upgrade path was found automatically. Replace the package where practical, isolate the affected feature, reduce exposure, add monitoring, and document temporary risk acceptance.";

  const verificationSteps = [
    "Regenerate the package lockfile and SBOM after remediation.",
    "Run unit, integration, and dependency audit tests.",
    "Run a follow-up intake scan and confirm the vulnerable version is no longer reported.",
    ...commandExamples(task, fixVersion)
  ];
  const rolloutPlan = [
    "Apply the dependency change in a feature branch.",
    "Validate in staging with representative traffic and regression tests.",
    `Deploy within the ${task.slaDays || 30}-day SLA using normal change approval.`,
    "Monitor application errors, performance, and dependency scan results after release."
  ];
  const rollbackPlan = [
    "Keep the previous lockfile and deploy artifact available.",
    "Rollback if compatibility tests, health checks, or critical user journeys fail.",
    "Reopen the remediation task and document the blocker if rollback is required."
  ];
  const compensatingControls = [
    "Restrict access to affected features where feasible.",
    "Increase monitoring and alerting for abnormal resource usage or dependency-related errors.",
    "Document temporary risk acceptance with owner, approver, and expiry date if remediation is blocked."
  ];
  const references = [...new Set([...(osvEvidence.references || []), ...(registryEvidence.references || [])])];
  const strategy = buildStrategy({ task, recommendedFix, fixVersion, fixSource, fixConfidence, remediationPath });

  return {
    recommendedFix,
    fixVersion,
    fixSource,
    fixConfidence,
    remediationPath,
    strategy,
    verificationSteps,
    rolloutPlan,
    rollbackPlan,
    compensatingControls,
    references
  };
}
