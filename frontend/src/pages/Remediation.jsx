import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronRight,
  ClipboardList,
  Download,
  Gauge,
  GitBranch,
  HelpCircle,
  Info,
  RefreshCw,
  Shield,
  ShieldCheck,
  Timer,
  Wrench,
  X
} from "lucide-react";
import AppShell from "../components/AppShell";
import LiveMonitoringBadge from "../components/LiveMonitoringBadge";
import { api } from "../api";
import { useAuth } from "../auth";

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "-";
}

function formatTime(value) {
  return value ? new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "Waiting";
}

function timeAgo(value) {
  if (!value) return "-";
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.max(0, Math.floor(diff / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function isOverdue(task) {
  if (!task.dueDate || task.status === "Resolved" || task.status === "Accepted") return false;
  return new Date(task.dueDate).getTime() < Date.now();
}

function riskTextColor(level) {
  if (level === "High") return "text-red-400";
  if (level === "Medium") return "text-amber-300";
  return "text-emerald-400";
}

function priorityClasses(priority) {
  if (priority === "P1") return "border-red-500/70 bg-red-950/30 text-red-300";
  if (priority === "P2") return "border-amber-500/70 bg-amber-950/30 text-amber-300";
  return "border-emerald-500/60 bg-emerald-950/30 text-emerald-300";
}

function statusClasses(status) {
  if (status === "Resolved") return "border-emerald-500/60 bg-emerald-950/30 text-emerald-300";
  if (status === "Accepted") return "border-emerald-500/60 bg-emerald-950/30 text-emerald-300";
  if (status === "In Progress") return "border-blue-500/60 bg-blue-950/30 text-blue-300";
  if (status === "Blocked") return "border-red-500/60 bg-red-950/30 text-red-300";
  return "border-amber-500/60 bg-amber-950/30 text-amber-300";
}

function fixLabel(task) {
  if (task.fixVersion && task.fixSource === "OSV fixed version") return `Upgrade to ${task.fixVersion}`;
  if (task.fixVersion) return `Upgrade to ${task.fixVersion}`;
  return task.recommendedFix || "Manual review required";
}

function formatScore(value) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return "-";
  return Math.round(numeric * 10) / 10;
}

function formatRisk(task) {
  const parts = [task.priority, task.riskLevel].filter(Boolean);
  return parts.length ? parts.join(" / ") : "-";
}

function formatSla(task) {
  if (task.slaDays === 0) return "0 days";
  return task.slaDays ? `${task.slaDays} days` : "-";
}

function getFirstAdvisory(task) {
  return getAdvisoryList(task)[0] || "No advisory recorded";
}

function remediationPathText(task) {
  return task.remediationPath || task.remediationStrategy || task.recommendedFix || fixLabel(task) || "No remediation path recorded yet.";
}

function mitigationSummaryText(task) {
  return task.mitigationSummary || task.aiMitigationSummary || task.aiStrategy || "No mitigation summary generated yet.";
}

function firstListText(value) {
  const items = asList(value);
  if (!items.length) return "";
  return items.map(displayValue).filter(Boolean).join(" ");
}

const mitigationStepMeta = [
  {
    key: "A",
    title: "Recommended action",
    color: "border-blue-400/50 bg-blue-500/15 text-blue-100",
    fallback: (task) => task.recommendedFix || "Review the advisory and apply the recommended remediation."
  },
  {
    key: "B",
    title: "Upgrade or replacement path",
    color: "border-rose-400/50 bg-red-500/15 text-red-100",
    fallback: (task) => task.upgradeOrReplacementPath || task.remediationPath || "Upgrade the vulnerable dependency or its parent dependency after compatibility review."
  },
  {
    key: "C",
    title: "Testing plan",
    color: "border-teal-400/50 bg-teal-500/15 text-teal-100",
    fallback: (task) => task.testingPlan || "Validate compatibility in staging, run unit and integration tests, and confirm the vulnerable package version is no longer present."
  },
  {
    key: "D",
    title: "Deployment plan",
    color: "border-purple-400/50 bg-purple-500/15 text-purple-100",
    fallback: (task) => task.deploymentPlan || firstListText(task.rolloutPlan) || "Deploy within the assigned SLA using normal change control and monitor release health."
  },
  {
    key: "E",
    title: "Rollback plan",
    color: "border-amber-400/50 bg-amber-500/15 text-amber-100",
    fallback: (task) => task.rollbackPlanText || firstListText(task.rollbackPlan) || "Keep the previous lockfile or build artifact available and roll back if tests, health checks, or user journeys fail."
  },
  {
    key: "F",
    title: "Compensating controls",
    color: "border-orange-400/50 bg-orange-500/15 text-orange-100",
    fallback: (task) => task.compensatingControlsText || firstListText(task.compensatingControls) || "Restrict exposed affected features, increase monitoring, and document temporary risk acceptance if patching is blocked."
  },
  {
    key: "G",
    title: "Verification steps",
    color: "border-emerald-400/50 bg-emerald-500/15 text-emerald-100",
    fallback: (task) => task.verificationStepsText || firstListText(task.verificationSteps) || "Regenerate the lockfile or SBOM, rerun the intake scan, and confirm remediation status in the Remediation Center."
  },
  {
    key: "H",
    title: "Risk acceptance guidance",
    color: "border-red-400/50 bg-red-500/15 text-red-100",
    fallback: (task) => task.riskAcceptanceGuidance || "If remediation cannot complete before SLA expiry, record owner, reason, approval, expiry date, and review cadence."
  }
];

function bestMitigationText(task) {
  return [
    task.mitigationSummary,
    task.aiStrategy,
    task.strategy,
    task.remediationStrategy,
    task.aiMitigation,
    task.aiMitigationSummary
  ].find((value) => typeof value === "string" && value.trim()) || "";
}

function cleanMitigationText(value) {
  return String(value || "")
    .replace(/^\s*[-*]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseMitigationSummary(task) {
  const rawText = bestMitigationText(task);
  const sections = {};
  let evidence = "";

  if (rawText) {
    const markerPattern = /(?:^|\n)\s*([A-H])\.\s*([^:\n]+?)\s*:\s*/gi;
    const matches = [...rawText.matchAll(markerPattern)];

    matches.forEach((match, index) => {
      const start = match.index + match[0].length;
      const end = matches[index + 1]?.index ?? rawText.length;
      const key = match[1].toUpperCase();
      sections[key] = cleanMitigationText(rawText.slice(start, end));
    });

    const evidenceMatch = rawText.match(/(?:^|\n)\s*Evidence\s*:\s*([\s\S]+)$/i);
    if (evidenceMatch) evidence = cleanMitigationText(evidenceMatch[1]);
  }

  const source = task.fixSource;
  const confidence = task.fixConfidence || task.confidence;
  if (!evidence && source && confidence) evidence = `${source} with ${confidence} confidence.`;
  if (!evidence) evidence = confidence || source || "Not available";

  const steps = mitigationStepMeta.map((meta) => ({
    ...meta,
    text: sections[meta.key] || cleanMitigationText(meta.fallback(task))
  }));

  return { evidence, steps };
}

function parseSectionFromMitigationSummary(text, sectionName) {
  if (!text) return "";
  const escaped = sectionName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?:^|\\n)\\s*(?:[A-H]\\.\\s*)?${escaped}\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*(?:[A-H]\\.\\s*)?(?:Recommended action|Upgrade or replacement path|Testing plan|Deployment plan|Rollback plan|Compensating controls|Verification steps|Risk acceptance guidance|Evidence)\\s*:|$)`, "i");
  const match = String(text).match(pattern);
  return match ? cleanMitigationText(match[1]) : "";
}

function extractCommands(text) {
  const commandPattern = /\b(?:npm|yarn|pnpm|pip|poetry|mvn|gradle|docker)\b[^\n.;]*/gi;
  return Array.from(new Set(String(text || "").match(commandPattern) || []))
    .map((command) => command.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function readableStepText(value) {
  if (value == null || value === "") return "";
  if (typeof value === "object") {
    const preferred = value.text || value.description || value.step || value.summary || value.command || value.title;
    if (preferred) return readableStepText(preferred);
    return Object.values(value).map(readableStepText).filter(Boolean).join(" ");
  }
  return String(value).trim();
}

function normalizeStep(value, index, fallbackStep) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const title = readableStepText(value.title || value.label || value.name) || fallbackStep?.title || `Step ${String(index + 1).padStart(2, "0")}`;
    const text = readableStepText(value.text || value.description || value.step || value.summary || value.command) || readableStepText(value);
    return {
      title,
      text: cleanMitigationText(text || fallbackStep?.text),
      commands: extractCommands(`${text} ${value.command || ""}`)
    };
  }

  const text = readableStepText(value);
  const withoutPrefix = text.replace(/^\s*(?:\d+[\).:-]?|[-*])\s*/, "").trim();
  const split = withoutPrefix.match(/^([^:]{3,80}):\s*(.+)$/);
  const title = split?.[1]?.trim() || fallbackStep?.title || `Step ${String(index + 1).padStart(2, "0")}`;
  const description = split?.[2]?.trim() || withoutPrefix || fallbackStep?.text || "";
  return {
    title,
    text: cleanMitigationText(description),
    commands: extractCommands(description)
  };
}

function extractArrayOrTextSteps(value, fallbackSteps) {
  if (!value) return [];
  const items = Array.isArray(value)
    ? value
    : String(value)
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean);

  return items
    .map((item, index) => normalizeStep(item, index, fallbackSteps[index]))
    .filter((step) => step.text && step.text !== "[object Object]");
}

function buildStepsFromSources(sources, fallbackSteps) {
  for (const source of sources) {
    const steps = extractArrayOrTextSteps(source, fallbackSteps);
    if (steps.length) return steps;
  }
  return fallbackSteps.map((step) => ({ ...step, commands: extractCommands(step.text) }));
}

function aiStrategyValue(task, key) {
  const strategy = task.aiStrategy || task.strategy || task.aiMitigation;
  if (strategy && typeof strategy === "object") return strategy[key];
  return null;
}

function buildVerificationSteps(task) {
  const mitigationText = bestMitigationText(task);
  return buildStepsFromSources([
    task.verificationSteps,
    task.verificationPlan,
    aiStrategyValue(task, "verificationSteps"),
    parseSectionFromMitigationSummary(mitigationText, "Verification steps")
  ], [
    { title: "Regenerate package lockfile and SBOM", text: "Regenerate the package lockfile and SBOM after remediation." },
    { title: "Run tests", text: "Run unit, integration, and dependency audit tests." },
    { title: "Run follow up intake scan", text: "Run a follow up intake scan and confirm the vulnerable version is no longer reported." },
    { title: "Verify package installation", text: "Use the package manager command to confirm the fixed package version is installed." },
    { title: "Confirm dependency is updated", text: "Confirm the dependency tree no longer contains the vulnerable version." },
    { title: "All tests pass", text: "Run the final test command and confirm the environment is stable." }
  ]);
}

function buildRolloutSteps(task) {
  const mitigationText = bestMitigationText(task);
  return buildStepsFromSources([
    task.rolloutPlan,
    task.deploymentPlan,
    aiStrategyValue(task, "rolloutPlan"),
    aiStrategyValue(task, "deploymentPlan"),
    parseSectionFromMitigationSummary(mitigationText, "Deployment plan")
  ], [
    { title: "Apply in feature branch", text: "Apply the dependency change in a dedicated feature branch." },
    { title: "Validate in staging", text: "Validate in staging with representative traffic and regression tests." },
    { title: "Deploy within SLA", text: "Deploy within the assigned SLA using normal change approval." },
    { title: "Monitor after release", text: "Monitor application errors, performance, and dependency scan results after release." }
  ]);
}

function buildRollbackSteps(task) {
  const mitigationText = bestMitigationText(task);
  return buildStepsFromSources([
    task.rollbackPlan,
    aiStrategyValue(task, "rollbackPlan"),
    parseSectionFromMitigationSummary(mitigationText, "Rollback plan")
  ], [
    { title: "Keep previous lockfile or build artifact", text: "Keep the previous lockfile, dependency snapshot, or build artifact available before deployment." },
    { title: "Define rollback trigger", text: "Rollback if health checks, tests, application errors, or user journeys fail." },
    { title: "Restore previous dependency state", text: "Revert the dependency change or restore the previous build artifact." },
    { title: "Recheck platform status", text: "Rerun the intake scan and confirm the system returns to a stable state." }
  ]);
}

function buildCompensatingControlSteps(task) {
  const mitigationText = bestMitigationText(task);
  return buildStepsFromSources([
    task.compensatingControls,
    aiStrategyValue(task, "compensatingControls"),
    parseSectionFromMitigationSummary(mitigationText, "Compensating controls"),
    task.riskAcceptanceGuidance
  ], [
    { title: "Restrict exposed features", text: "Limit access to affected functionality until remediation is complete." },
    { title: "Increase monitoring", text: "Increase logging, alerting, and runtime monitoring around affected components." },
    { title: "Apply temporary configuration controls", text: "Use safe configuration changes, dependency overrides, or access restrictions after review." },
    { title: "Document risk acceptance", text: "Record owner, reason, approval, expiry date, and review cadence if the risk must be accepted temporarily." }
  ]);
}

function displayValue(value) {
  if (value == null || value === "") return "-";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function initials(value) {
  const text = String(value || "Unassigned").trim();
  const parts = text.split(/\s+/).filter(Boolean);
  if (!parts.length) return "UN";
  return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function asList(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (!value) return [];
  return [String(value)];
}

function collectAdvisoryValues(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(collectAdvisoryValues);
  if (typeof value === "object") return Object.values(value).flatMap(collectAdvisoryValues);
  return String(value)
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getAdvisoryList(task) {
  const values = [
    task.osvId,
    task.cveId,
    task.aliases,
    task.advisories,
    task.advisoryIds,
    task.vulnerabilityIds,
    task.vulnerabilityAliases,
    task.vulnerabilities,
    task.metadata?.aliases,
    task.metadata?.advisories,
    task.metadata?.advisoryIds,
    task.metadata?.vulnerabilityIds,
    task.metadata?.vulnerabilityAliases
  ].flatMap(collectAdvisoryValues);

  const seen = new Set();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getAdvisoryPreview(task) {
  const list = getAdvisoryList(task);
  return {
    first: list[0] || "No advisory ID",
    count: list.length,
    moreCount: Math.max(0, list.length - 1),
    fullText: list.length ? list.join(", ") : "No advisory ID"
  };
}

function MetricCard({ icon: Icon, title, value, color, accent }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#111820] p-5 shadow-[0_10px_30px_rgba(0,0,0,0.22)]">
      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-lg" style={{ background: `${accent}33`, color }}>
          <Icon className="h-6 w-6" />
        </div>
        <div>
          <div className="text-sm text-slate-200">{title}</div>
          <div className="mt-2 text-3xl font-semibold text-white">{value}</div>
        </div>
      </div>
    </div>
  );
}

function ProgressPanel({ tasks }) {
  const total = Math.max(tasks.length, 1);
  const closed = tasks.filter((task) => task.status === "Resolved").length;
  const inProgress = tasks.filter((task) => task.status === "In Progress").length;
  const open = tasks.filter((task) => task.status === "Open" || task.status === "Blocked").length;
  const accepted = tasks.filter((task) => task.status === "Accepted").length;
  const percent = Math.round((closed / total) * 100);
  const rows = [
    ["Closed", closed, "#3b82f6"],
    ["In Progress", inProgress, "#2563eb"],
    ["Open", open, "#f59e0b"],
    ["Accepted", accepted, "#22c55e"]
  ];

  return (
    <div className="rounded-lg border border-white/10 bg-[#111820] p-5">
      <div className="text-lg font-semibold text-white">Remediation Progress</div>
      <div className="mt-6 flex flex-col items-center gap-8 md:flex-row">
        <div
          className="relative h-44 w-44 rounded-full bg-[conic-gradient(#3b82f6_0deg,#3b82f6_var(--progress),#253449_var(--progress),#253449_360deg)]"
          style={{ "--progress": `${percent * 3.6}deg` }}
        >
          <div className="absolute inset-5 flex flex-col items-center justify-center rounded-full bg-[#111820]">
            <div className="text-4xl font-semibold text-white">{percent}%</div>
            <div className="text-sm text-slate-300">Resolved</div>
          </div>
        </div>
        <div className="flex-1 space-y-4">
          {rows.map(([label, count, color]) => (
            <div key={label} className="flex items-center justify-between gap-8 text-sm text-slate-200">
              <div className="flex items-center gap-3">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
                {label}
              </div>
              <div>{count} <span className="text-slate-400">({Math.round((count / total) * 100)}%)</span></div>
            </div>
          ))}
          <div className="pt-4 text-right">
            <a href="#tasks" className="inline-flex items-center gap-2 text-sm text-blue-400">View all tasks <ChevronRight className="h-4 w-4" /></a>
          </div>
        </div>
      </div>
    </div>
  );
}

function RecentActivity({ tasks }) {
  const items = [...tasks]
    .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
    .slice(0, 4);

  return (
    <div className="rounded-lg border border-white/10 bg-[#111820] p-5">
      <div className="text-lg font-semibold text-white">Recent Activity</div>
      {!items.length ? (
        <div className="mt-4 rounded-lg border border-white/10 bg-[#080B0F] px-4 py-8 text-sm text-slate-500">
          No remediation activity yet.
        </div>
      ) : (
        <div className="mt-4 divide-y divide-white/10">
          {items.map((task) => (
            <div key={task.id} className="flex items-center gap-4 py-3">
              <div className="flex h-7 w-7 items-center justify-center rounded-full border border-blue-400/40 bg-blue-950/50 text-blue-300">
                <Info className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-white">{task.packageName} is {task.status}</div>
                <div className="text-xs text-slate-400">Owner: {task.owner || "Unassigned"}</div>
              </div>
              <div className="text-sm text-slate-400">{timeAgo(task.updatedAt || task.createdAt)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Remediation() {
  const { token } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [latestScan, setLatestScan] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [msg, setMsg] = useState("");

  const refreshProjects = useCallback(async () => {
    const response = await api.get("/api/projects");
    const nextProjects = response.data.projects || [];
    setProjects(nextProjects);
    setSelectedId((current) => current || nextProjects[0]?.id || null);
  }, []);

  const loadTasks = useCallback(async (projectId, options = {}) => {
    if (!projectId) return;
    if (!options.silent) setRefreshing(true);

    try {
      const response = await api.get(`/api/projects/${projectId}/remediation`);
      setTasks(response.data.tasks || []);
      setLastUpdated(new Date());
      if (!options.silent) setMsg("");
    } catch (error) {
      if (!options.silent) setMsg(error?.response?.data?.error || "Could not load remediation tasks");
    } finally {
      if (!options.silent) setRefreshing(false);
    }
  }, []);

  const loadLatestScan = useCallback(async (projectId, options = {}) => {
    if (!projectId) return;

    try {
      const response = await api.get(`/api/projects/${projectId}/scan-events?limit=1`);
      const events = Array.isArray(response.data) ? response.data : [];
      setLatestScan(events[0] || null);
    } catch (error) {
      setLatestScan(null);
      if (!options.silent) setMsg(error?.response?.data?.error || "Could not load latest scan");
    }
  }, []);

  const manualRefresh = useCallback(async () => {
    if (!token || !selectedId) return;
    await refreshProjects();
    await loadTasks(selectedId);
    await loadLatestScan(selectedId);
  }, [loadLatestScan, loadTasks, refreshProjects, selectedId, token]);

  useEffect(() => { if (token) refreshProjects(); }, [refreshProjects, token]);
  useEffect(() => {
    if (token && selectedId) {
      loadTasks(selectedId);
      loadLatestScan(selectedId, { silent: true });
    }
  }, [loadLatestScan, loadTasks, selectedId, token]);
  useEffect(() => {
    if (!token || !selectedId) return undefined;
    const interval = setInterval(() => loadTasks(selectedId, { silent: true }), 5000);
    return () => clearInterval(interval);
  }, [loadTasks, selectedId, token]);

  const summary = useMemo(() => ({
    open: tasks.filter((task) => task.status !== "Resolved" && task.status !== "Accepted").length,
    p1: tasks.filter((task) => task.priority === "P1").length,
    overdue: tasks.filter(isOverdue).length,
    accepted: tasks.filter((task) => task.status === "Accepted").length
  }), [tasks]);

  const selectedTask = useMemo(
    () => tasks.find((task) => task.id === selectedTaskId) || null,
    [selectedTaskId, tasks]
  );
  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedId) || null,
    [projects, selectedId]
  );

  const closeTaskDetails = useCallback(() => setSelectedTaskId(null), []);

  useEffect(() => {
    if (selectedTaskId && tasks.length && !selectedTask) setSelectedTaskId(null);
  }, [selectedTask, selectedTaskId, tasks]);

  useEffect(() => {
    if (!selectedTask) return undefined;

    function handleKeyDown(event) {
      if (event.key === "Escape") closeTaskDetails();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeTaskDetails, selectedTask]);

  async function generateTasks() {
    if (!selectedId || generating) return;
    setGenerating(true);
    setMsg("");
    try {
      const response = await api.post(`/api/projects/${selectedId}/remediation/generate`, {});
      await loadTasks(selectedId);
      setMsg(`Generated ${response.data.generated || 0}, updated ${response.data.updated || 0}`);
    } catch (error) {
      setMsg(error?.response?.data?.error || "Could not generate remediation tasks");
    } finally {
      setGenerating(false);
    }
  }

  async function updateTask(taskId, data) {
    await api.patch(`/api/projects/${selectedId}/remediation/${taskId}`, data);
    await loadTasks(selectedId, { silent: true });
  }

  async function generateStrategy(taskId) {
    setMsg("");
    try {
      await api.post(`/api/projects/${selectedId}/remediation/${taskId}/ai-mitigation`, {});
      await loadTasks(selectedId, { silent: true });
      setMsg("Mitigation strategy updated");
    } catch (error) {
      setMsg(error?.response?.data?.error || "Could not generate mitigation strategy");
    }
  }

  async function acceptRisk(task) {
    const acceptedUntil = new Date();
    acceptedUntil.setDate(acceptedUntil.getDate() + 30);
    await updateTask(task.id, {
      status: "Accepted",
      acceptedUntil: acceptedUntil.toISOString(),
      acceptedReason: task.notes || "Accepted for temporary business reasons pending review.",
      approvedBy: task.owner || "Unassigned"
    });
  }

  function reportFileName() {
    const projectName = String(selectedProject?.name || `project-${selectedId}`)
      .trim()
      .replace(/[^a-z0-9._-]+/gi, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    return `hybrid-risk-remediation-report-${projectName || "project"}-${latestScan?.id}.pdf`;
  }

  async function exportPdf() {
    if (!selectedId || exporting) return;
    if (!latestScan?.id) {
      setMsg("Unable to generate report. Please try again.");
      return;
    }
    setExporting(true);
    setMsg("");
    try {
      const response = await api.get(`/api/projects/${selectedId}/scans/${latestScan.id}/remediation/report/pdf`, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = reportFileName();
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setMsg("Unable to generate report. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <AppShell projects={projects} selectedId={selectedId} onProjectChange={setSelectedId}>
      <div className="mx-auto w-full max-w-[1800px]">
        <section className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex items-center gap-4">
              <div className="h-6 w-px bg-blue-500/60" />
              <h1 className="text-3xl font-semibold tracking-tight text-white">Remediation Center</h1>
            </div>
            <p className="mt-2 text-slate-300">Track and prioritise vulnerable dependency fixes</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <LiveMonitoringBadge />
              <span className="text-xs text-slate-400">Last updated: {formatTime(lastUpdated)}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div>
              <div className="text-xs text-slate-400">Project</div>
              <select
                value={selectedId || ""}
                onChange={(event) => setSelectedId(Number(event.target.value))}
                className="theme-select mt-2 h-12 w-64 px-4 text-sm"
              >
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </div>
            <button onClick={generateTasks} disabled={generating || !selectedId} className="rounded-lg bg-red-600 px-10 py-3 text-sm font-semibold text-white shadow-lg shadow-red-950/50 hover:bg-red-500 disabled:opacity-60">
              {generating ? "Generating..." : "Generate Tasks"}
            </button>
            <button onClick={manualRefresh} disabled={refreshing || !selectedId} className="inline-flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-7 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-60">
              <RefreshCw className="h-4 w-4" />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
            <button onClick={exportPdf} disabled={exporting || !selectedId || !tasks.length} className="inline-flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-7 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-60">
              <Download className="h-4 w-4" />
              {exporting ? "Generating PDF..." : "Export"}
            </button>
          </div>
        </section>

        {msg ? <div className="mt-5 rounded-lg border border-red-900 bg-red-950 px-4 py-3 text-sm text-red-200">{msg}</div> : null}

        <section className="mt-6 grid gap-4 xl:grid-cols-4">
          <MetricCard icon={ClipboardList} title="Open Tasks" value={summary.open} color="#3b82f6" accent="#2563eb" />
          <MetricCard icon={Shield} title="Critical / High" value={summary.p1} color="#ef4444" accent="#ef4444" />
          <MetricCard icon={Timer} title="Overdue" value={summary.overdue} color="#f59e0b" accent="#f59e0b" />
          <MetricCard icon={Check} title="Accepted Risks" value={summary.accepted} color="#22c55e" accent="#22c55e" />
        </section>

        <section className="mt-4 grid gap-4 xl:grid-cols-[0.9fr_1.05fr]">
          <ProgressPanel tasks={tasks} />
          <RecentActivity tasks={tasks} />
        </section>

        <section id="tasks" className="mt-4 rounded-lg border border-white/10 bg-[#111820]">
          <div className="border-b border-white/10 px-5 py-4 text-lg font-semibold text-white">Remediation Tasks</div>
          {!tasks.length ? (
            <div className="px-5 py-10 text-sm text-slate-500">No remediation tasks yet. Generate remediation tasks after running a vulnerability scan.</div>
          ) : (
            <div className="overflow-hidden">
              <table className="w-full table-fixed text-left text-sm">
                <colgroup>
                  <col className="w-[15%]" />
                  <col className="w-[6%]" />
                  <col className="w-[5%]" />
                  <col className="w-[6%]" />
                  <col className="w-[9%]" />
                  <col className="w-[16%]" />
                  <col className="w-[13%]" />
                  <col className="w-[9%]" />
                  <col className="w-[10%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <thead className="border-b border-white/10 text-xs text-slate-300">
                  <tr>
                    <th className="px-4 py-4 font-semibold">Package</th>
                    <th className="px-2 py-4 font-semibold">Version</th>
                    <th className="px-2 py-4 font-semibold">Eco</th>
                    <th className="px-2 py-4 font-semibold">HRS <Info className="ml-1 inline h-4 w-4 text-slate-500" /></th>
                    <th className="px-2 py-4 font-semibold">Risk</th>
                    <th className="px-2 py-4 font-semibold">Recommended Fix</th>
                    <th className="px-2 py-4 font-semibold">Owner</th>
                    <th className="px-2 py-4 font-semibold">Due</th>
                    <th className="px-2 py-4 font-semibold">Status</th>
                    <th className="px-3 py-4 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {tasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      onUpdate={updateTask}
                      onAccept={acceptRisk}
                      onDetails={setSelectedTaskId}
                    />
                  ))}
                </tbody>
              </table>
              <div className="border-t border-white/10 px-5 py-4 text-sm text-slate-400">
                Showing {tasks.length} of {tasks.length} results
              </div>
            </div>
          )}
        </section>

        {selectedTask ? (
          <TaskDetailsDrawer task={selectedTask} onClose={closeTaskDetails} />
        ) : null}
      </div>
    </AppShell>
  );
}

function TaskDetailsDrawer({ task, onClose }) {
  const advisories = getAdvisoryList(task);
  const references = asList(task.references);

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close remediation details"
        className="fixed inset-0 cursor-default bg-[#020817]/75"
        onClick={onClose}
      />

      <aside className="fixed bottom-0 right-0 top-0 z-10 flex w-full translate-x-0 flex-col rounded-l-2xl border-l border-t border-red-400/70 bg-[#080B0F] shadow-[-12px_0_32px_rgba(0,0,0,0.35)] ring-1 ring-red-400/25 transition-transform duration-200 ease-out sm:w-[620px] lg:w-[680px] xl:w-[720px]">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-5 rounded-tl-2xl bg-gradient-to-b from-[#241116] to-[#080B0F] px-9 pb-5 pt-8">
          <div>
            <div className="text-2xl font-semibold tracking-tight text-white">{task.packageName} details</div>
            <div className="mt-2 text-base text-slate-300">
              {[task.currentVersion, task.ecosystem, getFirstAdvisory(task)].filter(Boolean).join(" - ")}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-blue-400/60 bg-blue-950/50 p-3 text-white shadow-[0_0_24px_rgba(37,99,235,0.2)] transition hover:bg-blue-900/70"
            title="Close details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-9 pb-8 pt-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <DetailStat label="HRS" value={formatScore(task.hybridRiskScore ?? task.hrs ?? task.score)} tone="score" icon={HelpCircle} />
            <DetailStat label="Risk" value={formatRisk(task)} tone={task.priority} icon={Shield} />
            <DetailStat label="SLA" value={formatSla(task)} tone="sla" icon={Gauge} />
          </div>

          <div className="mt-5 space-y-4">
          <DetailBlock title="Advisories" icon={ShieldCheck} tone="advisory">
            {advisories.length ? (
              <div className="max-h-36 overflow-y-auto pr-1">
                <div className="flex flex-wrap gap-2">
                  {advisories.map((advisory) => (
                    <span
                      key={advisory}
                      className="rounded-lg border border-blue-300/30 bg-blue-500/15 px-3.5 py-2 font-mono text-xs font-semibold text-blue-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    >
                      {advisory}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <p>No advisory ID available</p>
            )}
          </DetailBlock>

          <DetailBlock title="Recommended Fix" icon={Wrench} tone="fix">
            <p className="text-base text-slate-100">{fixLabel(task)}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-300">
              {task.fixVersion ? <span>Version: {task.fixVersion}</span> : null}
              {task.fixSource ? <span>Source: {task.fixSource}</span> : null}
              {task.fixConfidence ? <span>Confidence: {task.fixConfidence}</span> : null}
            </div>
          </DetailBlock>

          <DetailBlock title="Remediation Path" icon={GitBranch} tone="path">
            <p className="whitespace-pre-wrap">{remediationPathText(task)}</p>
          </DetailBlock>

          <MitigationTimeline task={task} />

          <div className="grid gap-4">
            <StepperPanel
              title="Verification Steps"
              subtitle="Confirm the vulnerability is fully remediated."
              accent="cyan"
              icon={ShieldCheck}
              steps={buildVerificationSteps(task)}
            />
            <StepperPanel
              title="Rollout Plan"
              subtitle="Safely release the remediation to production."
              accent="purple"
              icon={GitBranch}
              steps={buildRolloutSteps(task)}
              footer={task.slaDays || task.adjustedSla ? `Planned SLA: ${task.slaDays || task.adjustedSla} days` : "Follow the standard change management process for production deployment."}
            />
            <StepperPanel
              title="Rollback Plan"
              subtitle="Prepare a safe recovery path if the release fails."
              accent="amber"
              icon={RefreshCw}
              steps={buildRollbackSteps(task)}
            />
            <StepperPanel
              title="Compensating Controls"
              subtitle="Temporary controls if patching is blocked or delayed."
              accent="green"
              icon={Shield}
              steps={buildCompensatingControlSteps(task)}
            />
          </div>

          <ListBlock title="References" items={references} empty="No references recorded yet." />

          {task.status === "Accepted" ? (
            <DetailBlock title="Risk Acceptance" icon={Shield} tone="advisory">
              <p>Accepted until: {formatDate(task.acceptedUntil)}</p>
              <p className="mt-1">Approved by: {task.approvedBy || "-"}</p>
              <p className="mt-1">Reason: {task.acceptedReason || "-"}</p>
            </DetailBlock>
          ) : null}
        </div>
        </div>
      </aside>
    </div>
  );
}

function DetailStat({ label, value, tone, icon: Icon }) {
  const toneClasses = {
    score: "border-blue-300/15 bg-[#151E29] text-white",
    P1: "border-red-400/20 bg-[#151E29] text-red-400",
    P2: "border-amber-400/20 bg-[#151E29] text-amber-300",
    P3: "border-emerald-400/20 bg-[#151E29] text-emerald-300",
    sla: "border-blue-300/15 bg-[#151E29] text-blue-400"
  };
  const iconClasses = {
    score: "bg-blue-500/15 text-blue-300",
    P1: "bg-red-500/20 text-red-300",
    P2: "bg-amber-500/20 text-amber-300",
    P3: "bg-emerald-500/20 text-emerald-300",
    sla: "bg-blue-500/20 text-blue-300"
  };

  return (
    <div className={`relative min-h-[118px] rounded-lg border p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] ${toneClasses[tone] || "border-white/10 bg-[#151E29] text-white"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-medium uppercase tracking-wide text-slate-300">{label}</div>
        {Icon ? (
          <span className={`flex h-8 w-8 items-center justify-center rounded-full ${iconClasses[tone] || "bg-white/10 text-slate-300"}`}>
            <Icon className="h-4 w-4" />
          </span>
        ) : null}
      </div>
      <div className="mt-4 text-2xl font-semibold">{value}</div>
      {tone === "score" ? (
        <svg className="mt-2 h-7 w-full text-violet-400" viewBox="0 0 160 28" fill="none" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 21L14 18L24 21L38 17L50 20L64 16L78 17L90 22L104 18L116 21L132 14L144 20L160 17" stroke="currentColor" strokeWidth="2" />
        </svg>
      ) : null}
    </div>
  );
}

function MitigationTimeline({ task }) {
  const { evidence, steps } = parseMitigationSummary(task);

  return (
    <section className="rounded-lg border border-blue-200/10 bg-[#151E29] p-5 text-sm text-slate-300 shadow-[0_14px_36px_rgba(0,0,0,0.2)]">
      <div className="mb-5 flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-500/20 text-violet-100">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-semibold text-white">Mitigation Summary</h3>
            <p className="mt-1 text-xs text-slate-400">Step-by-step guidance to remediate this vulnerability</p>
          </div>
        </div>
        <span className="inline-flex max-w-full items-center rounded-full border border-violet-300/20 bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-100">
          Evidence: {evidence}
        </span>
      </div>

      <div className="space-y-0">
        {steps.map((step, index) => (
          <div key={step.key} className="relative flex gap-4 pb-5 last:pb-0">
            <div className="relative flex w-9 shrink-0 justify-center">
              <span className={`z-10 flex h-9 w-9 items-center justify-center rounded-full border ${step.color}`}>
                <Check className="h-4 w-4" />
              </span>
              {index < steps.length - 1 ? <span className="absolute bottom-0 top-9 w-px bg-slate-700/70" /> : null}
            </div>
            <div className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/20 px-4 py-3">
              <div className="font-semibold text-white">{step.title}</div>
              <p className="mt-1 text-sm leading-6 text-slate-400">{step.text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function StepperPanel({ title, subtitle, accent, icon: Icon, steps, footer }) {
  const accentClasses = {
    cyan: {
      icon: "border-red-300/30 bg-red-500/15 text-red-100 shadow-red-950/40",
      badge: "border-red-300/40 bg-red-500/15 text-red-100",
      line: "bg-red-400/20",
      glow: "shadow-[0_0_28px_rgba(34,211,238,0.08)]"
    },
    purple: {
      icon: "border-purple-300/30 bg-purple-500/15 text-purple-100 shadow-purple-950/40",
      badge: "border-purple-300/40 bg-purple-500/15 text-purple-100",
      line: "bg-purple-400/20",
      glow: "shadow-[0_0_28px_rgba(168,85,247,0.08)]"
    },
    amber: {
      icon: "border-amber-300/30 bg-amber-500/15 text-amber-100 shadow-amber-950/40",
      badge: "border-amber-300/40 bg-amber-500/15 text-amber-100",
      line: "bg-amber-400/20",
      glow: "shadow-[0_0_28px_rgba(245,158,11,0.08)]"
    },
    green: {
      icon: "border-emerald-300/30 bg-emerald-500/15 text-emerald-100 shadow-emerald-950/40",
      badge: "border-emerald-300/40 bg-emerald-500/15 text-emerald-100",
      line: "bg-emerald-400/20",
      glow: "shadow-[0_0_28px_rgba(16,185,129,0.08)]"
    }
  };
  const classes = accentClasses[accent] || accentClasses.cyan;

  return (
    <section className={`rounded-xl border border-blue-200/10 bg-[#151E29] p-5 ${classes.glow}`}>
      <div className="mb-5 flex items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-start gap-4">
          <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl border ${classes.icon}`}>
            <Icon className="h-6 w-6" />
          </span>
          <div>
            <h3 className="text-lg font-semibold text-white">{title}</h3>
            <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
          </div>
        </div>
        <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${classes.badge}`}>
          {String(steps.length).padStart(2, "0")} steps
        </span>
      </div>

      <div>
        {steps.map((step, index) => (
          <StepperItem key={`${title}-${index}`} step={step} index={index} isLast={index === steps.length - 1} classes={classes} />
        ))}
      </div>

      {footer ? (
        <div className="mt-5 rounded-lg border border-white/10 bg-slate-950/30 px-4 py-3 text-sm text-slate-300">
          {footer}
        </div>
      ) : null}
    </section>
  );
}

function StepperItem({ step, index, isLast, classes }) {
  return (
    <div className="relative flex gap-4 pb-5 last:pb-0">
      <div className="relative flex w-12 shrink-0 justify-center">
        <span className={`z-10 flex h-10 w-10 items-center justify-center rounded-full border text-xs font-bold ${classes.badge}`}>
          {String(index + 1).padStart(2, "0")}
        </span>
        {!isLast ? <span className={`absolute bottom-0 top-10 w-px ${classes.line}`} /> : null}
      </div>
      <div className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/25 p-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300">
            <Check className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-white">{step.title}</div>
            <p className="mt-1 text-sm leading-6 text-slate-400">{step.text}</p>
            {step.commands?.length ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {step.commands.map((command) => (
                  <code key={command} className="rounded-md border border-red-300/20 bg-red-500/10 px-2.5 py-1 font-mono text-xs text-red-100">
                    {command}
                  </code>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function DetailBlock({ title, children, icon: Icon, tone = "advisory" }) {
  const toneClasses = {
    advisory: "bg-blue-500/20 text-blue-200",
    fix: "bg-emerald-500/20 text-emerald-200",
    path: "bg-sky-500/20 text-sky-100",
    summary: "bg-violet-500/20 text-violet-100"
  };

  return (
    <div className="rounded-lg border border-blue-200/10 bg-[#151E29] p-5 text-sm leading-6 text-slate-300 shadow-[0_14px_36px_rgba(0,0,0,0.2)]">
      <div className="mb-4 flex items-center gap-3">
        {Icon ? (
          <span className={`flex h-9 w-9 items-center justify-center rounded-full ${toneClasses[tone] || "bg-blue-500/20 text-blue-200"}`}>
            <Icon className="h-5 w-5" />
          </span>
        ) : null}
        <div className="text-base font-semibold text-white">{title}</div>
      </div>
      <div className="pl-0 sm:pl-12">{children}</div>
    </div>
  );
}

function ListBlock({ title, items, empty }) {
  return (
    <DetailBlock title={title}>
      {items.length ? (
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={`${title}-${index}`} className="rounded border border-white/10 bg-white/[0.03] px-3 py-2">
              {displayValue(item)}
            </li>
          ))}
        </ul>
      ) : (
        <p>{empty}</p>
      )}
    </DetailBlock>
  );
}

function AdvisoryPreview({ task }) {
  const preview = getAdvisoryPreview(task);
  return (
    <div className="mt-1 space-y-1">
      <div className="max-w-full truncate text-xs text-slate-400" title={preview.fullText}>
        {preview.first}
      </div>
      {preview.moreCount ? (
        <span
          className="inline-flex rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold text-slate-400"
          title={preview.fullText}
        >
          + {preview.moreCount} more
        </span>
      ) : null}
    </div>
  );
}

function TaskRow({ task, onUpdate, onAccept, onDetails }) {
  const [owner, setOwner] = useState(task.owner || "");
  const [status, setStatus] = useState(task.status || "Open");
  const [saving, setSaving] = useState(false);
  const recommendedFix = fixLabel(task);

  useEffect(() => {
    setOwner(task.owner || "");
    setStatus(task.status || "Open");
  }, [task]);

  async function saveOwner() {
    if ((task.owner || "") === owner) return;
    setSaving(true);
    try {
      await onUpdate(task.id, { owner });
    } finally {
      setSaving(false);
    }
  }

  async function saveStatus(nextStatus) {
    setStatus(nextStatus);
    setSaving(true);
    try {
      await onUpdate(task.id, { status: nextStatus });
    } finally {
      setSaving(false);
    }
  }

  return (
    <tr className="hover:bg-white/[0.03]">
      <td className="px-4 py-4 align-middle">
        <div className="truncate font-semibold text-white" title={task.packageName}>
          {task.packageName}
        </div>
        <AdvisoryPreview task={task} />
      </td>
      <td className="truncate px-2 py-4 align-middle text-slate-300" title={task.currentVersion}>{task.currentVersion}</td>
      <td className="truncate px-2 py-4 align-middle text-slate-300" title={task.ecosystem}>{task.ecosystem}</td>
      <td className="px-2 py-4 align-middle text-lg font-semibold text-slate-100">{Math.round((task.hybridRiskScore || 0) * 10) / 10}</td>
      <td className="px-2 py-4 align-middle">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${priorityClasses(task.priority)}`}>{task.priority}</span>
          <span className={`text-xs font-semibold ${riskTextColor(task.riskLevel)}`}>{task.riskLevel}</span>
        </div>
      </td>
      <td className="px-2 py-4 align-middle text-slate-300">
        <div className="line-clamp-2 text-sm leading-5" title={recommendedFix}>
          {recommendedFix}
        </div>
      </td>
      <td className="px-2 py-4 align-middle">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-500/70 text-[11px] font-semibold text-white">{initials(owner)}</div>
          <input
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
            onBlur={saveOwner}
            placeholder="Owner"
            className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-1 text-sm text-slate-200 outline-none focus:border-slate-600 focus:bg-slate-900"
          />
        </div>
      </td>
      <td className={`whitespace-nowrap px-2 py-4 align-middle text-xs font-semibold ${isOverdue(task) ? "text-red-400" : "text-slate-300"}`}>{formatDate(task.dueDate)}</td>
      <td className="px-2 py-4 align-middle">
        <select
          value={status}
          onChange={(event) => saveStatus(event.target.value)}
          disabled={saving}
          className={`theme-select theme-select-status h-9 w-full px-2 pr-6 text-xs font-semibold ${statusClasses(status)}`}
        >
          {["Open", "In Progress", "Blocked", "Resolved", "Accepted"].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </td>
      <td className="px-3 py-4 align-middle">
        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onDetails(task.id);
            }}
            className="rounded-md border border-red-500/40 bg-red-950/30 px-2 py-2 text-xs font-semibold text-red-100 hover:bg-red-900/40"
          >
            Details
          </button>
          <button type="button" onClick={(event) => { event.stopPropagation(); onAccept(task); }} title="Accept risk" className="rounded-md border border-emerald-500/30 bg-emerald-950/30 p-1.5 text-emerald-300 hover:bg-emerald-900/40">
            <Check className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}
