function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function normLinear(value, maxValue) {
  if (maxValue <= 0) return 0;
  return clamp((value / maxValue) * 100, 0, 100);
}

export function computeTechnicalSubscore({ cvssScore, exploitProbability, exposureDays }) {
  const cvss = clamp(cvssScore, 0, 10) * 10; // 0..100
  const epss = clamp(exploitProbability, 0, 1) * 100; // 0..100
  const exposure = normLinear(clamp(exposureDays, 0, 365), 365);

  // slightly biased towards severity and exploit probability
  const ts = 0.5 * cvss + 0.35 * epss + 0.15 * exposure;
  return round2(clamp(ts, 0, 100));
}

export function computeDependencySubscore({ depth, centrality, releaseRecencyDays }) {
  const depthScore = normLinear(clamp(depth, 0, 10), 10);
  const centralityScore = clamp(centrality, 0, 1) * 100;
  const stalenessScore = normLinear(clamp(releaseRecencyDays, 0, 730), 730);

  const ds = 0.25 * depthScore + 0.4 * centralityScore + 0.35 * stalenessScore;
  return round2(clamp(ds, 0, 100));
}

export function computeOrgSubscore({ patchLatencyDays, governanceMaturity, sbomCoveragePercent }) {
  const patch = normLinear(clamp(patchLatencyDays, 0, 365), 365);
  const gov = clamp(governanceMaturity, 1, 5);
  const governanceRisk = ((5 - gov) / 4) * 100; // higher maturity => lower risk
  const coverage = clamp(sbomCoveragePercent, 0, 100);
  const sbomRisk = 100 - coverage;

  const os = 0.45 * patch + 0.35 * governanceRisk + 0.2 * sbomRisk;
  return round2(clamp(os, 0, 100));
}

export function computeHybridRiskScore({ ts, ds, os, weights }) {
  const wT = weights?.wT ?? 0.4;
  const wD = weights?.wD ?? 0.35;
  const wO = weights?.wO ?? 0.25;

  const sum = wT + wD + wO;
  const nWT = wT / sum;
  const nWD = wD / sum;
  const nWO = wO / sum;

  const final = nWT * ts + nWD * ds + nWO * os;
  return round2(clamp(final, 0, 100));
}

export function riskLevel(score) {
  if (score >= 70) return "high";
  if (score >= 40) return "medium";
  return "low";
}

export function explainContributions({ name, ts, ds, os, finalScore, weights }) {
  const wT = weights?.wT ?? 0.4;
  const wD = weights?.wD ?? 0.35;
  const wO = weights?.wO ?? 0.25;
  const sum = wT + wD + wO;
  const nWT = wT / sum;
  const nWD = wD / sum;
  const nWO = wO / sum;

  const cT = round2(nWT * ts);
  const cD = round2(nWD * ds);
  const cO = round2(nWO * os);

  return `For ${name}, the final hybrid risk score is ${finalScore} out of 100. The technical part contributes about ${cT}, the dependency propagation part contributes about ${cD}, and the organisational resilience part contributes about ${cO}. The weights in use are wT=${round2(nWT)}, wD=${round2(nWD)}, wO=${round2(nWO)}.`;
}
