const DEPENDENCY_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

export function cleanPackageVersion(version) {
  if (typeof version !== "string") return "";

  const cleaned = version
    .trim()
    .replace(/^npm:/, "")
    .replace(/^[~^=<> \t]+/, "")
    .split("||")[0]
    .split(" - ")[0]
    .split(/\s+/)[0]
    .trim();

  return cleaned === "*" || cleaned.toLowerCase() === "latest" ? "" : cleaned;
}

export function parsePackageJsonDependencies(packageJson) {
  if (!packageJson || typeof packageJson !== "object" || Array.isArray(packageJson)) {
    throw new Error("package.json must contain a JSON object");
  }

  const byName = new Map();

  for (const section of DEPENDENCY_SECTIONS) {
    const deps = packageJson[section];
    if (!deps || typeof deps !== "object" || Array.isArray(deps)) continue;

    for (const [name, rawVersion] of Object.entries(deps)) {
      const version = cleanPackageVersion(rawVersion);
      if (!name || !version || byName.has(name)) continue;
      byName.set(name, {
        name,
        version,
        ecosystem: "npm",
        source: section
      });
    }
  }

  return [...byName.values()];
}

export function parseRequirementsTxt(content) {
  if (typeof content !== "string") {
    throw new Error("requirements.txt content must be a string");
  }

  const dependencies = [];
  const byName = new Set();

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    if (line.startsWith("-") || line.startsWith("--")) continue;
    if (line.includes("://")) continue;

    const match = line.match(/^([A-Za-z0-9_.-]+)==([^\s;]+)(?:\s*;.*)?$/);
    if (!match) continue;

    const name = match[1].trim();
    const version = match[2].trim();
    const key = name.toLowerCase();
    if (!name || !version || byName.has(key)) continue;

    byName.add(key);
    dependencies.push({
      name,
      version,
      ecosystem: "PyPI",
      source: "requirements_txt"
    });
  }

  return dependencies;
}

function ecosystemFromPurl(purl) {
  if (typeof purl !== "string") return null;

  const lower = purl.toLowerCase();
  if (lower.startsWith("pkg:npm/")) return "npm";
  if (lower.startsWith("pkg:pypi/")) return "PyPI";
  return null;
}

function nameFromPurl(purl) {
  if (typeof purl !== "string") return null;

  const match = purl.match(/^pkg:([^/]+)\/(.+?)(?:@[^/?#]+)?(?:[?#].*)?$/i);
  if (!match) return null;

  const type = match[1].toLowerCase();
  let rawName = match[2];

  if (type === "npm") {
    rawName = rawName.replace(/^@/, "%40");
  }

  try {
    return decodeURIComponent(rawName);
  } catch {
    return rawName;
  }
}

function inferEcosystem(component) {
  const purlEcosystem = ecosystemFromPurl(component?.purl);
  if (purlEcosystem) return purlEcosystem;

  const group = String(component?.group || "").toLowerCase();
  if (group === "npm" || group.includes("node") || group.includes("javascript")) return "npm";
  if (group === "pypi" || group.includes("python")) return "PyPI";
  return null;
}

function dependencyKey(dependency) {
  return `${dependency.ecosystem}\0${dependency.name.toLowerCase()}\0${dependency.version}`;
}

export function parseCycloneDxJson(content) {
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    throw new Error("CycloneDX content must be a JSON object");
  }

  const components = Array.isArray(content.components) ? content.components : [];
  const dependencies = [];
  const seen = new Set();

  for (const component of components) {
    if (!component || typeof component !== "object" || Array.isArray(component)) continue;
    if (component.type && component.type !== "library") continue;

    const ecosystem = inferEcosystem(component);
    if (!ecosystem) continue;

    const purlName = nameFromPurl(component.purl);
    const name = String(purlName || component.name || "").trim();
    const version = String(component.version || "").trim();
    if (!name || !version) continue;

    const dependency = {
      name,
      version,
      ecosystem,
      source: "cyclonedx_json"
    };
    const key = dependencyKey(dependency);
    if (seen.has(key)) continue;

    seen.add(key);
    dependencies.push(dependency);
  }

  return dependencies;
}

function firstCveAlias(aliases) {
  if (!Array.isArray(aliases)) return null;
  return aliases.find((alias) => String(alias || "").toUpperCase().startsWith("CVE-")) || null;
}

function fixedVersionsFromAffected(affectedPackage) {
  const versions = [];
  const ranges = Array.isArray(affectedPackage?.ranges) ? affectedPackage.ranges : [];

  for (const range of ranges) {
    const events = Array.isArray(range?.events) ? range.events : [];
    for (const event of events) {
      if (event?.fixed) versions.push(String(event.fixed).trim());
    }
  }

  return [...new Set(versions.filter(Boolean))];
}

function affectedVersionLabel(affectedPackage) {
  if (affectedPackage?.version) return String(affectedPackage.version).trim();

  const fixedVersions = fixedVersionsFromAffected(affectedPackage);
  if (fixedVersions.length) return `affected-before-${fixedVersions[0]}`;

  const versions = Array.isArray(affectedPackage?.versions) ? affectedPackage.versions : [];
  if (versions.length) return String(versions[0]).trim();

  const ranges = Array.isArray(affectedPackage?.ranges) ? affectedPackage.ranges : [];
  for (const range of ranges) {
    const introduced = (Array.isArray(range?.events) ? range.events : []).find((event) => event?.introduced)?.introduced;
    if (introduced !== undefined) return `affected-from-${introduced}`;
  }

  return "affected-range";
}

function affectedRangeText(affectedPackage) {
  const ranges = Array.isArray(affectedPackage?.ranges) ? affectedPackage.ranges : [];
  const parts = [];

  for (const range of ranges) {
    const events = Array.isArray(range?.events) ? range.events : [];
    const introduced = events.find((event) => event?.introduced !== undefined)?.introduced;
    const fixed = events.find((event) => event?.fixed)?.fixed;
    const lastAffected = events.find((event) => event?.last_affected)?.last_affected;
    const rangeParts = [
      introduced !== undefined ? `introduced ${introduced}` : null,
      fixed ? `fixed ${fixed}` : null,
      lastAffected ? `last affected ${lastAffected}` : null
    ].filter(Boolean);
    if (rangeParts.length) parts.push(`${range?.type || "range"}: ${rangeParts.join(", ")}`);
  }

  return parts.join("; ");
}

function cvssScoreFromAdvisory(advisory) {
  const severities = Array.isArray(advisory?.severity) ? advisory.severity : [];
  for (const severity of severities) {
    const score = String(severity?.score || "");
    if (score.toUpperCase().startsWith("CVSS:")) continue;
    const numeric = score.match(/\b([0-9](?:\.[0-9])?|10(?:\.0)?)\b/);
    if (numeric) return Number(numeric[1]);
  }

  const text = String(advisory?.database_specific?.severity || "").toUpperCase();
  if (text.includes("CRITICAL")) return 9.8;
  if (text.includes("HIGH")) return 8.0;
  if (text.includes("MODERATE") || text.includes("MEDIUM")) return 6.0;
  if (text.includes("LOW")) return 3.0;
  return 8.0;
}

function exploitProbabilityFromAdvisory(advisory, cvssScore) {
  const refs = Array.isArray(advisory?.references) ? advisory.references : [];
  const text = `${advisory?.summary || ""} ${advisory?.details || ""} ${refs.map((ref) => `${ref?.type || ""} ${ref?.url || ""}`).join(" ")}`.toLowerCase();

  let probability = cvssScore >= 9 ? 0.75 : cvssScore >= 7 ? 0.55 : cvssScore >= 4 ? 0.3 : 0.15;
  if (text.includes("exploit") || text.includes("poc") || text.includes("proof-of-concept")) probability += 0.15;
  if (text.includes("remote code execution") || text.includes("rce")) probability += 0.1;
  if (refs.some((ref) => String(ref?.type || "").toUpperCase() === "EXPLOIT")) probability += 0.2;
  return Math.max(0, Math.min(1, Math.round(probability * 100) / 100));
}

function daysSince(value, fallback = 180) {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return Math.max(0, Math.min(5000, Math.floor((Date.now() - date.getTime()) / 86400000)));
}

function advisoryReferences(advisory) {
  const refs = Array.isArray(advisory?.references) ? advisory.references : [];
  return refs.map((ref) => ref?.url).filter(Boolean).slice(0, 8);
}

export function parseOsvAdvisoryJson(content) {
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    throw new Error("OSV advisory content must be a JSON object");
  }

  const affected = Array.isArray(content.affected) ? content.affected : [];
  const dependencies = [];
  const seen = new Set();
  const cvssScore = cvssScoreFromAdvisory(content);
  const exploitProbability = exploitProbabilityFromAdvisory(content, cvssScore);
  const cveId = firstCveAlias(content.aliases);
  const references = advisoryReferences(content);

  for (const affectedPackage of affected) {
    const pkg = affectedPackage?.package || {};
    const name = String(pkg.name || "").trim();
    const ecosystem = String(pkg.ecosystem || "").trim();
    if (!name || !ecosystem) continue;

    const fixedVersions = fixedVersionsFromAffected(affectedPackage);
    const affectedRange = affectedRangeText(affectedPackage);
    const version = affectedVersionLabel(affectedPackage);
    const key = `${ecosystem}\0${name.toLowerCase()}\0${version}\0${fixedVersions.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const summaryParts = [
      content.summary || content.details || "Imported from OSV advisory JSON",
      fixedVersions.length ? `Fixed versions: ${fixedVersions.join(", ")}` : "Fixed versions: unavailable",
      affectedRange ? `Affected range: ${affectedRange}` : null,
      cveId ? `CVE: ${cveId}` : null,
      content.id ? `OSV: ${content.id}` : null,
      references.length ? `References: ${references.join(" | ")}` : null
    ].filter(Boolean);

    dependencies.push({
      name,
      version,
      ecosystem,
      source: "osv_json",
      depth: 1,
      centrality: 0.7,
      releaseRecencyDays: daysSince(content.published || content.modified, 180),
      isOutdated: true,
      cvssScore,
      exploitProbability,
      exposureDays: 30,
      osvId: content.id || "osv-json",
      cveId,
      summary: summaryParts.join("\n")
    });
  }

  return dependencies;
}
