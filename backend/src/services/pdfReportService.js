import { prisma } from "../prisma.js";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 48;
const BODY_WIDTH = PAGE_WIDTH - MARGIN * 2;

const COLORS = {
  cover: [8, 11, 15],
  panel: [17, 24, 32],
  panelSoft: [21, 30, 41],
  primary: [220, 38, 38],
  red: [239, 68, 68],
  amber: [245, 158, 11],
  green: [34, 197, 94],
  blue: [59, 130, 246],
  white: [255, 255, 255],
  text: [31, 41, 55],
  muted: [100, 116, 139],
  line: [226, 232, 240],
  paper: [255, 255, 255],
  pale: [248, 250, 252]
};

function esc(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[\r\n\t]/g, " ");
}

function cleanText(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if (Array.isArray(value)) return value.map(cleanText).join("; ");
    return Object.entries(value).map(([key, item]) => `${key}: ${cleanText(item)}`).join("; ");
  }
  return String(value).replace(/\s+/g, " ").trim() || "-";
}

function safeDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function roundScore(value) {
  const score = Number(value ?? 0);
  if (!Number.isFinite(score)) return "0";
  return String(Math.round(score * 10) / 10);
}

function severityColor(level) {
  const normalized = String(level || "").toLowerCase();
  if (normalized.includes("high") || normalized.includes("critical") || normalized === "p1") return COLORS.red;
  if (normalized.includes("medium") || normalized === "p2") return COLORS.amber;
  return COLORS.green;
}

function riskLevelFromScore(score) {
  const value = Number(score || 0);
  if (value >= 70) return "High";
  if (value >= 40) return "Medium";
  return "Low";
}

function sanitizeFilenamePart(value) {
  return String(value || "project")
    .trim()
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "project";
}

function wrapText(text, maxChars) {
  const words = cleanText(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

class PdfBuilder {
  constructor() {
    this.pages = [];
    this.current = null;
    this.y = MARGIN;
  }

  addPage({ cover = false } = {}) {
    this.current = { commands: [], cover };
    this.pages.push(this.current);
    this.y = MARGIN;
    if (!cover) {
      this.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, COLORS.paper, true);
      this.header();
    }
  }

  color(color) {
    this.current.commands.push(`${color[0] / 255} ${color[1] / 255} ${color[2] / 255} rg`);
    this.current.commands.push(`${color[0] / 255} ${color[1] / 255} ${color[2] / 255} RG`);
  }

  rect(x, y, w, h, color, fill = true) {
    this.color(color);
    this.current.commands.push(`${x} ${PAGE_HEIGHT - y - h} ${w} ${h} re ${fill ? "f" : "S"}`);
  }

  line(x1, y1, x2, y2, color = COLORS.line, width = 1) {
    this.color(color);
    this.current.commands.push(`${width} w ${x1} ${PAGE_HEIGHT - y1} m ${x2} ${PAGE_HEIGHT - y2} l S`);
  }

  text(value, x, y, options = {}) {
    const {
      size = 10,
      color = COLORS.text,
      font = "F1",
      maxChars = null,
      lineHeight = Math.round(size * 1.35)
    } = options;
    const lines = maxChars ? wrapText(value, maxChars) : [cleanText(value)];
    this.color(color);
    lines.forEach((line, index) => {
      const yy = PAGE_HEIGHT - y - index * lineHeight;
      this.current.commands.push(`BT /${font} ${size} Tf ${x} ${yy} Td (${esc(line)}) Tj ET`);
    });
    return lines.length * lineHeight;
  }

  ensureSpace(height) {
    if (this.y + height <= PAGE_HEIGHT - 58) return;
    this.footer();
    this.addPage();
  }

  header() {
    this.rect(0, 0, PAGE_WIDTH, 42, COLORS.cover, true);
    this.text("Hybrid Risk Scoring", MARGIN, 26, { size: 12, color: COLORS.white, font: "F2" });
    this.text("Remediation Security Report", PAGE_WIDTH - 220, 26, { size: 10, color: [203, 213, 225] });
    this.y = 64;
  }

  footer() {
    const pageNumber = this.pages.indexOf(this.current) + 1;
    this.line(MARGIN, PAGE_HEIGHT - 42, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 42, COLORS.line, 0.75);
    this.text("Confidential security report", MARGIN, PAGE_HEIGHT - 24, { size: 8, color: COLORS.muted });
    this.text(`Page ${pageNumber}`, PAGE_WIDTH - 90, PAGE_HEIGHT - 24, { size: 8, color: COLORS.muted });
  }

  section(title) {
    this.ensureSpace(48);
    this.text(title, MARGIN, this.y, { size: 16, font: "F2", color: COLORS.text });
    this.line(MARGIN, this.y + 10, PAGE_WIDTH - MARGIN, this.y + 10, COLORS.primary, 1.5);
    this.y += 30;
  }

  paragraph(text, options = {}) {
    this.ensureSpace(60);
    const height = this.text(text, MARGIN, this.y, { size: 10, maxChars: 94, lineHeight: 15, ...options });
    this.y += height + 8;
  }

  kvGrid(items, columns = 2) {
    const colWidth = BODY_WIDTH / columns;
    for (let index = 0; index < items.length; index += columns) {
      const row = items.slice(index, index + columns);
      const rowHeight = Math.max(...row.map((item) => {
        const maxChars = Math.floor((colWidth - 30) / 5);
        return 38 + wrapText(item.value, maxChars).length * 12;
      }));
      this.ensureSpace(rowHeight + 8);
      row.forEach((item, col) => {
        const x = MARGIN + col * colWidth;
        const maxChars = Math.floor((colWidth - 30) / 5);
        this.rect(x, this.y, colWidth - 10, rowHeight, COLORS.pale, true);
        this.rect(x, this.y, colWidth - 10, rowHeight, COLORS.line, false);
        this.text(item.label, x + 10, this.y + 15, { size: 8, color: COLORS.muted, font: "F2" });
        this.text(item.value, x + 10, this.y + 31, { size: 10, color: COLORS.text, font: "F2", maxChars, lineHeight: 12 });
      });
      this.y += rowHeight + 8;
    }
  }

  summaryCards(items) {
    const cols = 4;
    const gap = 10;
    const cardWidth = (BODY_WIDTH - gap * (cols - 1)) / cols;
    for (let index = 0; index < items.length; index += cols) {
      this.ensureSpace(72);
      const row = items.slice(index, index + cols);
      row.forEach((item, col) => {
        const x = MARGIN + col * (cardWidth + gap);
        this.rect(x, this.y, cardWidth, 62, item.color || COLORS.panelSoft, true);
        this.text(item.label, x + 10, this.y + 18, { size: 8, color: [203, 213, 225], font: "F2" });
        this.text(item.value, x + 10, this.y + 44, { size: 20, color: COLORS.white, font: "F2", maxChars: 10 });
      });
      this.y += 76;
    }
  }

  table(headers, rows, widths) {
    const rowHeight = 28;
    const drawHeader = () => {
      this.ensureSpace(rowHeight * 2);
      let x = MARGIN;
      this.rect(MARGIN, this.y, BODY_WIDTH, rowHeight, COLORS.panel, true);
      headers.forEach((header, index) => {
        this.text(header, x + 5, this.y + 18, { size: 7, color: COLORS.white, font: "F2", maxChars: Math.floor((widths[index] - 10) / 4) });
        x += widths[index];
      });
      this.y += rowHeight;
    };

    drawHeader();
    rows.forEach((row, rowIndex) => {
      if (this.y + rowHeight > PAGE_HEIGHT - 58) {
        this.footer();
        this.addPage();
        drawHeader();
      }
      this.rect(MARGIN, this.y, BODY_WIDTH, rowHeight, rowIndex % 2 === 0 ? COLORS.pale : COLORS.paper, true);
      let x = MARGIN;
      row.forEach((cell, index) => {
        const color = index === 4 ? severityColor(cell) : COLORS.text;
        this.text(cell, x + 5, this.y + 17, { size: 7, color, maxChars: Math.floor((widths[index] - 10) / 4.2) });
        x += widths[index];
      });
      this.line(MARGIN, this.y + rowHeight, PAGE_WIDTH - MARGIN, this.y + rowHeight, COLORS.line, 0.5);
      this.y += rowHeight;
    });
    this.y += 10;
  }

  detailCard(title, lines, accent = COLORS.primary) {
    const wrapped = lines.flatMap((line) => wrapText(line, 92));
    const height = 44 + wrapped.length * 13;
    this.ensureSpace(height + 12);
    this.rect(MARGIN, this.y, BODY_WIDTH, height, COLORS.pale, true);
    this.rect(MARGIN, this.y, 5, height, accent, true);
    this.text(title, MARGIN + 16, this.y + 20, { size: 12, font: "F2", color: COLORS.text });
    let offset = 40;
    wrapped.forEach((line) => {
      this.text(line, MARGIN + 16, this.y + offset, { size: 9, color: COLORS.text });
      offset += 13;
    });
    this.y += height + 12;
  }

  build() {
    for (const page of this.pages) {
      this.current = page;
      if (!page.cover) this.footer();
    }

    const objects = [];
    const addObject = (body) => {
      objects.push(body);
      return objects.length;
    };

    const fontRegular = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const fontBold = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
    const pageIds = [];
    const contentIds = [];

    for (const page of this.pages) {
      const stream = page.commands.join("\n");
      contentIds.push(addObject(`<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}\nendstream`));
      pageIds.push(addObject(""));
    }

    const pagesId = addObject("");
    const catalogId = addObject(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

    pageIds.forEach((pageId, index) => {
      objects[pageId - 1] = `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentIds[index]} 0 R >>`;
    });

    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

    let output = "%PDF-1.4\n";
    const offsets = [0];
    objects.forEach((body, index) => {
      offsets.push(Buffer.byteLength(output, "utf8"));
      output += `${index + 1} 0 obj\n${body}\nendobj\n`;
    });

    const xref = Buffer.byteLength(output, "utf8");
    output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let index = 1; index <= objects.length; index += 1) {
      output += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
    }
    output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return Buffer.from(output, "utf8");
  }
}

function normalizeTask(task, dependenciesById, scoresByDependencyId) {
  const dependency = task.dependencyId ? dependenciesById.get(task.dependencyId) : null;
  const score = task.dependencyId ? scoresByDependencyId.get(task.dependencyId) : null;
  return {
    id: task.id,
    packageName: task.packageName || dependency?.name || "-",
    version: task.currentVersion || dependency?.version || "-",
    ecosystem: task.ecosystem || dependency?.ecosystem || "-",
    vulnerabilityId: task.osvId || task.cveId || dependency?.osvId || dependency?.cveId || "-",
    severity: task.riskLevel || riskLevelFromScore(task.hybridRiskScore || score?.finalScore),
    priority: task.priority || "-",
    score: Number(task.hybridRiskScore || score?.finalScore || 0),
    status: task.status || "Open",
    owner: task.owner || "Unassigned",
    recommendedFix: task.recommendedFix || (task.fixVersion ? `Upgrade to ${task.fixVersion}` : "Review advisory and apply vendor fix"),
    remediationPath: task.remediationPath || task.recommendedFix || "Review advisory, update the affected package, regenerate lockfiles, and run a follow-up scan.",
    businessImpact: task.mitigationSummary || dependency?.advisorySummary || "Potential security exposure through a vulnerable dependency.",
    exploitability: dependency?.technicalScore?.exploitProbability != null ? `${Math.round(dependency.technicalScore.exploitProbability * 100)}% exploit probability` : "Use advisory and scanner context",
    dueDate: task.dueDate,
    slaDays: task.slaDays
  };
}

async function loadReportData(projectId, scanId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { orgProfile: true }
  });
  if (!project) return null;

  const scan = await prisma.scanEvent.findFirst({
    where: { id: scanId, projectId }
  });
  if (!scan) return { project, scan: null };

  const [tasks, dependencies, latestScore] = await Promise.all([
    prisma.remediationTask.findMany({
      where: { projectId },
      orderBy: [{ priority: "asc" }, { hybridRiskScore: "desc" }, { dueDate: "asc" }]
    }),
    prisma.dependency.findMany({
      where: { projectId },
      include: { technicalScore: true }
    }),
    prisma.hybridRiskScore.findFirst({
      where: { dependency: { projectId } },
      orderBy: { calculatedAt: "desc" }
    })
  ]);

  const latestScores = latestScore ? await prisma.hybridRiskScore.findMany({
    where: { calculatedAt: latestScore.calculatedAt, dependency: { projectId } }
  }) : [];

  const dependenciesById = new Map(dependencies.map((dependency) => [dependency.id, dependency]));
  const scoresByDependencyId = new Map(latestScores.map((score) => [score.dependencyId, score]));
  const findings = tasks.map((task) => normalizeTask(task, dependenciesById, scoresByDependencyId));
  const scoreValues = findings.map((finding) => finding.score).filter((score) => Number.isFinite(score));
  const maxScore = scoreValues.length ? Math.max(...scoreValues) : 0;
  const avgScore = scoreValues.length ? scoreValues.reduce((sum, score) => sum + score, 0) / scoreValues.length : 0;

  return {
    project,
    scan,
    tasks,
    dependencies,
    findings,
    maxScore,
    avgScore,
    generatedAt: new Date()
  };
}

function statusCounts(findings) {
  return findings.reduce((counts, finding) => {
    counts[finding.status] = (counts[finding.status] || 0) + 1;
    return counts;
  }, {});
}

function severityCounts(findings) {
  return findings.reduce((counts, finding) => {
    const severity = finding.severity || "Low";
    counts[severity] = (counts[severity] || 0) + 1;
    return counts;
  }, {});
}

function addCover(pdf, data) {
  pdf.addPage({ cover: true });
  pdf.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, COLORS.cover, true);
  pdf.rect(0, 0, PAGE_WIDTH, 180, [36, 17, 22], true);
  pdf.rect(MARGIN, 92, 80, 6, COLORS.primary, true);
  pdf.text("Hybrid Risk Scoring Security Scan Report", MARGIN, 150, { size: 27, color: COLORS.white, font: "F2", maxChars: 36, lineHeight: 34 });
  pdf.text("Professional remediation export", MARGIN, 236, { size: 14, color: [203, 213, 225] });
  pdf.y = 292;
  pdf.kvGrid([
    { label: "Project name", value: data.project.name },
    { label: "Application name", value: data.project.description || data.project.name },
    { label: "Environment", value: data.scan.sourceApp || "Application scan" },
    { label: "Generated date", value: safeDate(data.generatedAt) },
    { label: "Report status", value: data.scan.status || "Unknown" },
    { label: "Scan ID", value: String(data.scan.id) }
  ], 2);
  pdf.y = PAGE_HEIGHT - 108;
  pdf.text("Confidential", MARGIN, pdf.y, { size: 12, color: [203, 213, 225], font: "F2" });
  pdf.text("Generated by Hybrid Risk Scoring App", MARGIN, pdf.y + 20, { size: 10, color: [148, 163, 184] });
}

function addExecutiveSummary(pdf, data) {
  const counts = severityCounts(data.findings);
  const statuses = statusCounts(data.findings);
  pdf.addPage();
  pdf.section("Executive Summary");
  pdf.summaryCards([
    { label: "Total findings", value: String(data.findings.length), color: COLORS.panel },
    { label: "High findings", value: String((counts.High || 0) + (counts.Critical || 0)), color: [69, 10, 10] },
    { label: "Medium findings", value: String(counts.Medium || 0), color: [69, 43, 10] },
    { label: "Low findings", value: String(counts.Low || 0), color: [8, 47, 32] },
    { label: "Hybrid score", value: roundScore(data.maxScore), color: [36, 17, 22] },
    { label: "Risk level", value: riskLevelFromScore(data.maxScore), color: severityColor(riskLevelFromScore(data.maxScore)) },
    { label: "Open items", value: String(statuses.Open || 0), color: [69, 43, 10] },
    { label: "Resolved", value: String(statuses.Resolved || 0), color: [8, 47, 32] }
  ]);
  pdf.paragraph(`This remediation report summarizes the security posture for ${data.project.name}. It uses the current remediation-center data for affected packages, recommended fixes, priority, status, and hybrid risk score context.`);
  pdf.kvGrid([
    { label: "Incident status", value: data.scan.status === "completed" ? "Scan completed; remediation required where tasks remain open" : data.scan.status },
    { label: "Average hybrid risk score", value: roundScore(data.avgScore) },
    { label: "Vulnerable findings from scan", value: String(data.scan.vulnerableCount ?? data.findings.length) },
    { label: "Imported findings", value: String(data.scan.importedCount ?? "-") }
  ], 2);
}

function addScanOverview(pdf, data) {
  pdf.section("Scan Overview");
  pdf.kvGrid([
    { label: "Scan ID", value: String(data.scan.id) },
    { label: "Scan type", value: data.scan.inputType || "Dependency scan" },
    { label: "Scan trigger", value: data.scan.sourceApp || "Application" },
    { label: "Affected file", value: data.scan.inputType || "package manifest / SBOM" },
    { label: "Detection source", value: "OSV and Hybrid Risk scoring pipeline" },
    { label: "Source IP", value: "Not available" },
    { label: "Scanner version", value: "Hybrid Risk scanner" },
    { label: "Completed", value: safeDate(data.scan.completedAt || data.scan.createdAt) }
  ], 2);
}

function addFindingsTable(pdf, data) {
  pdf.section("Findings Summary");
  const rows = data.findings.map((finding) => [
    `F-${finding.id}`,
    finding.packageName,
    finding.version,
    finding.vulnerabilityId,
    finding.severity,
    roundScore(finding.score),
    finding.status,
    finding.recommendedFix
  ]);
  pdf.table(
    ["Finding ID", "Package", "Version", "Vulnerability", "Severity", "Score", "Status", "Recommended action"],
    rows,
    [54, 82, 52, 78, 56, 38, 56, 100]
  );
}

function addDetailedRemediation(pdf, data) {
  pdf.section("Detailed Remediation");
  data.findings.forEach((finding) => {
    pdf.detailCard(`${finding.packageName} ${finding.version}`, [
      `Severity: ${finding.priority} / ${finding.severity} | Score: ${roundScore(finding.score)} | Status: ${finding.status}`,
      `Vulnerability: ${finding.vulnerabilityId}`,
      `Description: ${finding.businessImpact}`,
      `Risk reason: Hybrid score combines severity, exploitability, dependency context, organization profile, exposure, and remediation status.`,
      `Exploitability: ${finding.exploitability}`,
      `Business impact: Vulnerable dependency may expose application functionality or increase operational risk until remediated.`,
      `Recommended fix: ${finding.recommendedFix}`,
      `Remediation path: ${finding.remediationPath}`
    ], severityColor(finding.severity));
  });
}

function addMethodAndPlan(pdf, data) {
  pdf.section("Hybrid Risk Scoring Method");
  pdf.paragraph("Hybrid risk scoring combines vulnerability severity, exploitability, external source context, business criticality, exposure, and remediation status. Scores are prioritized into remediation actions using severity, SLA, due date, owner, and current task state.");
  pdf.kvGrid([
    { label: "Vulnerability severity", value: "OSV/CVE advisory context and package impact" },
    { label: "Exploitability", value: "Technical score and exploit probability when available" },
    { label: "External source context", value: "Scanner, advisory, CISA/EPSS enrichment where available" },
    { label: "Business criticality", value: data.project.orgProfile ? "Organization profile available" : "Default project context" },
    { label: "Exposure", value: "Dependency depth, centrality, and exposure duration" },
    { label: "Remediation status", value: "Open, in progress, blocked, accepted, or resolved" }
  ], 2);

  pdf.section("Priority Action Plan");
  const rows = data.findings.slice(0, 20).map((finding) => [
    finding.priority,
    finding.recommendedFix,
    finding.owner,
    finding.status
  ]);
  pdf.table(["Priority", "Action", "Owner", "Target status"], rows, [70, 280, 86, 80]);
}

function addAppendix(pdf, data) {
  pdf.section("Appendix");
  pdf.kvGrid([
    { label: "Raw scan metadata", value: JSON.stringify({
      id: data.scan.id,
      sourceApp: data.scan.sourceApp,
      inputType: data.scan.inputType,
      status: data.scan.status,
      scannedCount: data.scan.scannedCount,
      vulnerableCount: data.scan.vulnerableCount,
      safeCount: data.scan.safeCount,
      importedCount: data.scan.importedCount,
      errorMessage: data.scan.errorMessage
    }) },
    { label: "Report generation time", value: safeDate(data.generatedAt) },
    { label: "Notes", value: "Generated from current remediation-center data. Findings reflect available project-level remediation records linked to the selected scan context." },
    { label: "Project ID", value: String(data.project.id) }
  ], 1);
}

export async function generateRemediationPdfReport(projectId, scanId) {
  const data = await loadReportData(projectId, scanId);
  if (!data) return null;
  if (!data.scan) return { notFound: true };

  const pdf = new PdfBuilder();
  addCover(pdf, data);
  addExecutiveSummary(pdf, data);
  addScanOverview(pdf, data);
  addFindingsTable(pdf, data);
  addDetailedRemediation(pdf, data);
  addMethodAndPlan(pdf, data);
  addAppendix(pdf, data);

  const filename = `hybrid-risk-remediation-report-${sanitizeFilenamePart(data.project.name)}-${data.scan.id}.pdf`;
  return { buffer: pdf.build(), filename };
}
