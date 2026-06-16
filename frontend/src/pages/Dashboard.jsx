
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Building2,
  Boxes,
  Calendar,
  Clock,
  Folder,
  Info,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Zap
} from "lucide-react";
import AppShell from "../components/AppShell";
import LiveMonitoringBadge from "../components/LiveMonitoringBadge";
import { api } from "../api";
import { useAuth } from "../auth";
import OSVImporter from "../components/OSVImporter";

function Panel({ children, className = "" }) {
  return (
    <div className={`rounded-lg border border-white/10 bg-[#111820] shadow-[0_18px_48px_rgba(0,0,0,0.18)] ${className}`}>
      {children}
    </div>
  );
}

function Sparkline() {
  return (
    <svg viewBox="0 0 150 48" className="h-12 w-40 text-blue-400" aria-hidden="true">
      <path
        d="M3 34 L12 31 L21 33 L30 25 L40 28 L50 16 L61 20 L72 12 L83 17 L94 7 L104 11 L113 26 L123 18 L133 23 L146 13"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ScoreCard({ title, children }) {
  return (
    <Panel className="p-5">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
        {title}
        <Info className="h-3.5 w-3.5 text-slate-500" />
      </div>
      <div className="mt-8">{children}</div>
    </Panel>
  );
}

function levelFromScore(score) {
  if (score >= 70) return "high";
  if (score >= 40) return "medium";
  return "low";
}

export default function Dashboard() {
  const { token } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [projectDetail, setProjectDetail] = useState(null);

  const [deps, setDeps] = useState([]);
  const [latestAt, setLatestAt] = useState(null);
  const [org, setOrg] = useState(null);

  const [scoresLatest, setScoresLatest] = useState([]);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [msg, setMsg] = useState("");

  const selectedProject = useMemo(() => projects.find((p) => p.id === selectedId) || null, [projects, selectedId]);

  const refreshProjects = useCallback(async () => {
    const r = await api.get("/api/projects");
    const nextProjects = r.data.projects || [];
    setProjects(nextProjects);
    setSelectedId((current) => current || nextProjects[0]?.id || null);
  }, []);

  const refreshProject = useCallback(async (projectId, options = {}) => {
    if (!projectId) return;
    if (!options.silent) setRefreshing(true);

    try {
      const [p, d, o, s] = await Promise.all([
        api.get(`/api/projects/${projectId}`),
        api.get(`/api/projects/${projectId}/dependencies`),
        api.get(`/api/projects/${projectId}/org-profile`),
        api.get(`/api/projects/${projectId}/score`)
      ]);
      setProjectDetail(p.data.project);
      setDeps(d.data.dependencies || []);
      setLatestAt(d.data.latestCalculatedAt || s.data.latestCalculatedAt || null);
      setOrg(o.data.orgProfile || null);
      setScoresLatest(s.data.latest || []);
      setLastUpdated(new Date());
      if (!options.silent) setMsg("");
    } catch (e) {
      if (!options.silent) {
        setMsg(e?.response?.data?.error || "Refresh failed");
      }
    } finally {
      if (!options.silent) setRefreshing(false);
    }
  }, []);

  const loadDashboardData = useCallback(async (projectId, options = {}) => {
    await refreshProject(projectId, options);
  }, [refreshProject]);

  const manualRefresh = useCallback(async () => {
    if (!token || !selectedId) return;
    await refreshProjects();
    await loadDashboardData(selectedId);
  }, [loadDashboardData, refreshProjects, selectedId, token]);

  useEffect(() => { if (token) refreshProjects(); }, [refreshProjects, token]);
  useEffect(() => { if (token && selectedId) loadDashboardData(selectedId); }, [loadDashboardData, selectedId, token]);
  useEffect(() => {
    if (!token || !selectedId) return undefined;

    const interval = setInterval(() => {
      loadDashboardData(selectedId, { silent: true });
    }, 5000);

    return () => clearInterval(interval);
  }, [loadDashboardData, selectedId, token]);
  async function createProject(e) {
    e.preventDefault();
    const name = e.target.name.value.trim();
    const description = e.target.description.value.trim();
    if (!name) return;

    setMsg("");
    try {
      const r = await api.post("/api/projects", { name, description });
      await refreshProjects();
      setSelectedId(r.data.project.id);
      e.target.reset();
    } catch (e2) {
      setMsg(e2?.response?.data?.error || "Create failed");
    }
  }


  async function saveOrgProfile(payload) {
    await api.post(`/api/projects/${selectedId}/org-profile`, payload);
    await loadDashboardData(selectedId);
  }

  async function runScoring() {
    setLoading(true);
    setMsg("");
    try {
      await api.post(`/api/projects/${selectedId}/score`, {});
      await loadDashboardData(selectedId);
    } catch (e2) {
      setMsg(e2?.response?.data?.error || "Scoring failed");
    } finally {
      setLoading(false);
    }
  }

  async function clearDependencies() {
    if (!selectedId || clearing) return;

    const confirmed = window.confirm(
      "Clear all imported dependencies and risk scores for this project? Scan history will be kept."
    );
    if (!confirmed) return;

    setClearing(true);
    setMsg("");
    try {
      const response = await api.delete(`/api/projects/${selectedId}/dependencies`);
      await loadDashboardData(selectedId);
      setMsg(`Cleared ${response.data.deletedDependencies || 0} dependencies`);
    } catch (e2) {
      setMsg(e2?.response?.data?.error || "Clear dependencies failed");
    } finally {
      setClearing(false);
    }
  }

  async function deleteProject() {
    if (!selectedId || deletingProject) return;

    setDeletingProject(true);
    setDeleteError("");
    setMsg("");
    try {
      await api.delete(`/api/projects/${selectedId}`);
      const r = await api.get("/api/projects");
      const nextProjects = r.data.projects || [];
      setProjects(nextProjects);
      const nextSelectedId = nextProjects[0]?.id || null;
      setSelectedId(nextSelectedId);
      if (!nextSelectedId) {
        setProjectDetail(null);
        setDeps([]);
        setLatestAt(null);
        setOrg(null);
        setScoresLatest([]);
      }
      setDeleteModalOpen(false);
      setDeleteConfirmText("");
      setMsg("Project deleted");
    } catch (e2) {
      setDeleteError(e2?.response?.data?.error || "Delete project failed");
    } finally {
      setDeletingProject(false);
    }
  }

  const summary = useMemo(() => {
    const rows = scoresLatest;
    if (!rows.length) return { avg: null, high: 0, medium: 0, low: 0 };
    const sum = rows.reduce((a, r) => a + (r.score?.finalScore || 0), 0);
    const avg = Math.round((sum / rows.length) * 100) / 100;
    const dist = { high: 0, medium: 0, low: 0 };
    for (const r of rows) dist[levelFromScore(r.score.finalScore)] += 1;
    return { avg, ...dist };
  }, [scoresLatest]);

  return (
    <AppShell projects={projects} selectedId={selectedId} onProjectChange={setSelectedId}>
      <div className="mx-auto w-full max-w-[1500px]">
        <div className="flex flex-col gap-5">
          <DashboardControlPanel
            projects={projects}
            selectedId={selectedId}
            deps={deps}
            latestAt={latestAt}
            lastUpdated={lastUpdated}
            loading={loading}
            refreshing={refreshing}
            clearing={clearing}
            deletingProject={deletingProject}
            message={msg}
            onProjectChange={setSelectedId}
            onRunScoring={runScoring}
            onRefresh={manualRefresh}
            onClearDependencies={clearDependencies}
            onOpenDeleteModal={() => {
              setDeleteError("");
              setDeleteConfirmText("");
              setDeleteModalOpen(true);
            }}
            onCreateProject={createProject}
          />

          <div className="grid gap-5 lg:grid-cols-3">
            <ScoreCard title="Overall average HRS">
              <div className="flex min-h-[72px] items-end justify-between gap-4">
                {summary.avg === null ? (
                  <span className="pb-2 text-sm text-slate-500">No run yet</span>
                ) : (
                  <span className="text-4xl font-semibold text-white">{summary.avg}</span>
                )}
                <Sparkline />
              </div>
            </ScoreCard>
            <ScoreCard title="Risk counts">
              <div className="grid min-h-[72px] grid-cols-3 divide-x divide-white/10 text-center">
                <div>
                  <div className="text-sm font-semibold text-red-400">High</div>
                  <div className="mt-2 text-3xl font-semibold text-white">{summary.high}</div>
                </div>
                <div>
                  <div className="text-sm font-semibold text-amber-300">Medium</div>
                  <div className="mt-2 text-3xl font-semibold text-white">{summary.medium}</div>
                </div>
                <div>
                  <div className="text-sm font-semibold text-emerald-300">Low</div>
                  <div className="mt-2 text-3xl font-semibold text-white">{summary.low}</div>
                </div>
              </div>
            </ScoreCard>
            <ScoreCard title="Dependencies imported">
              <div className="flex min-h-[72px] items-center gap-5">
                <Boxes className="h-12 w-12 text-red-300" />
                <span className="text-4xl font-semibold text-white">{deps.length}</span>
              </div>
            </ScoreCard>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-[0.9fr_1.1fr]">
            <OSVImporter projectId={selectedId} onDone={() => loadDashboardData(selectedId)} />
            <OrgProfileForm org={org} onSave={saveOrgProfile} onRecalc={runScoring} />
          </div>

          <Panel className="p-5">
            <div className="flex flex-col gap-1">
              <div className="text-lg font-semibold text-white">Ranked dependencies</div>
              <div className="text-sm text-slate-400">Sortable table from the latest scoring run.</div>
            </div>
            <DependencyTable rows={scoresLatest} />
          </Panel>
        </div>
      </div>
      {deleteModalOpen ? (
        <DeleteProjectModal
          projectName={selectedProject?.name || "this project"}
          confirmText={deleteConfirmText}
          error={deleteError}
          deleting={deletingProject}
          onConfirmTextChange={setDeleteConfirmText}
          onCancel={() => {
            if (deletingProject) return;
            setDeleteModalOpen(false);
            setDeleteConfirmText("");
            setDeleteError("");
          }}
          onDelete={deleteProject}
        />
      ) : null}
    </AppShell>
  );
}

function DashboardControlPanel({
  projects,
  selectedId,
  deps,
  latestAt,
  lastUpdated,
  loading,
  refreshing,
  clearing,
  deletingProject,
  message,
  onProjectChange,
  onRunScoring,
  onRefresh,
  onClearDependencies,
  onOpenDeleteModal,
  onCreateProject
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-blue-500/20 bg-gradient-to-br from-[#241116] via-[#111820] to-[#080B0F] p-5 shadow-[0_18px_52px_rgba(0,0,0,0.22)]">
      <div className="grid gap-4 xl:grid-cols-[0.95fr_0.85fr_1.2fr]">
        <ControlSection
          icon={Folder}
          title="Active Project"
          helper="Select the project you want to work on"
        >
          <select
            value={selectedId || ""}
            onChange={(event) => onProjectChange(Number(event.target.value))}
            className="theme-select h-11 w-full px-3 text-sm font-medium"
          >
            {projects.length ? (
              projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)
            ) : (
              <option value="">No project</option>
            )}
          </select>
        </ControlSection>

        <ControlSection
          icon={Zap}
          title="Actions"
          helper="Run scoring and refresh latest data"
        >
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onRunScoring}
              disabled={loading || !selectedId}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-red-700 to-rose-600 px-4 text-sm font-semibold text-white shadow-lg shadow-red-950/40 hover:from-red-600 hover:to-rose-500 disabled:opacity-60"
            >
              <Play className="h-4 w-4" />
              {loading ? "Running..." : "Run scoring"}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing || !selectedId}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-4 text-sm font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </ControlSection>

        <ControlSection
          icon={Plus}
          title="New Project"
          helper="Create a new project"
        >
          <form onSubmit={onCreateProject} className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
            <input
              name="name"
              placeholder="Project name"
              className="h-11 rounded-lg border border-white/10 bg-[#080B0F] px-4 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
            />
            <input
              name="description"
              placeholder="Description"
              className="h-11 rounded-lg border border-white/10 bg-[#080B0F] px-4 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
            />
            <button className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-500">
              <Plus className="h-4 w-4" />
              Create
            </button>
          </form>
        </ControlSection>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.35fr_0.85fr_0.85fr_0.85fr]">
        <div className="rounded-xl border border-red-500/20 bg-red-950/15 p-4">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-red-500/30 bg-red-500/10 text-red-200">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white">Danger Zone</div>
              <div className="mt-1 text-xs leading-5 text-slate-400">These actions are destructive and cannot be undone.</div>
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onClearDependencies}
                  disabled={clearing || !selectedId || !deps.length}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/20 px-4 text-sm font-semibold text-red-100 hover:bg-red-950/40 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  {clearing ? "Clearing..." : "Clear dependencies"}
                </button>
                <button
                  type="button"
                  onClick={onOpenDeleteModal}
                  disabled={deletingProject || !selectedId}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete project
                </button>
              </div>
            </div>
          </div>
        </div>

        <StatusCard
          icon={Activity}
          title="System Status"
          value={<LiveMonitoringBadge />}
        />
        <StatusCard
          icon={Clock}
          title="Last updated"
          value={lastUpdated ? lastUpdated.toLocaleTimeString() : "Never"}
        />
        <StatusCard
          icon={Calendar}
          title="Latest run"
          value={latestAt ? new Date(latestAt).toLocaleString() : "Never"}
        />
      </div>

      {message ? <div className="mt-4 rounded-lg border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-200">{message}</div> : null}
    </section>
  );
}

function ControlSection({ icon: Icon, title, helper, children }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.035] p-4">
      <div className="mb-4 flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-red-400/30 bg-red-400/10 text-red-200">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <div className="text-sm font-semibold text-white">{title}</div>
          <div className="mt-1 text-xs leading-5 text-slate-400">{helper}</div>
        </div>
      </div>
      {children}
    </div>
  );
}

function StatusCard({ icon: Icon, title, value }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.035] p-4">
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-blue-400/25 bg-blue-500/10 text-blue-200">
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</div>
          <div className="mt-2 min-w-0 break-words text-sm font-semibold text-slate-100">{value}</div>
        </div>
      </div>
    </div>
  );
}

function DeleteProjectModal({
  projectName,
  confirmText,
  error,
  deleting,
  onConfirmTextChange,
  onCancel,
  onDelete
}) {
  const canDelete = confirmText === "DELETE";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 py-6">
      <div className="w-full max-w-lg rounded-2xl border border-red-500/30 bg-[#111820] p-5 shadow-2xl shadow-black/50">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-red-500/40 bg-red-500/10 text-red-200">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-white">Delete project?</h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              This will permanently delete the project &ldquo;{projectName}&rdquo; and its related dependencies,
              scores, scan history, agents, remediation tasks, threat intelligence findings, and alerts.
            </p>
          </div>
        </div>

        <label className="mt-5 block text-xs font-medium text-slate-400">
          Type DELETE to confirm
          <input
            value={confirmText}
            onChange={(event) => onConfirmTextChange(event.target.value)}
            className="mt-2 h-11 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
            placeholder="DELETE"
          />
        </label>

        {error ? <div className="mt-4 rounded-lg border border-red-500/30 bg-red-950/50 px-3 py-2 text-sm text-red-100">{error}</div> : null}

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="rounded-lg border border-white/10 bg-white/10 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-white/20 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={!canDelete || deleting}
            className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
          >
            {deleting ? "Deleting..." : "Delete project"}
          </button>
        </div>
      </div>
    </div>
  );
}


function OrgProfileForm({ org, onSave, onRecalc }) {
  const [patch, setPatch] = useState(org?.patchLatencyDays ?? 30);
  const [gov, setGov] = useState(org?.governanceMaturity ?? 3);
  const [sbom, setSbom] = useState(org?.sbomCoveragePercent ?? 75);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (org) {
      setPatch(org.patchLatencyDays);
      setGov(org.governanceMaturity);
      setSbom(org.sbomCoveragePercent);
    }
  }, [org]);

  async function save() {
    setMsg("");
    try {
      await onSave({
        patch_latency_days: Number(patch),
        governance_maturity: Number(gov),
        sbom_coverage_percent: Number(sbom)
      });
      setMsg("Saved");
    } catch (e) {
      setMsg(e?.response?.data?.error || "Save failed");
    }
  }

  return (
    <Panel className="p-5">
      <div className="flex items-center gap-2">
        <Building2 className="h-4 w-4 text-red-400" />
        <div className="text-sm font-semibold text-white">Organisational profile</div>
      </div>
      <div className="mt-2 text-xs text-slate-400">These values affect OS for every dependency in the project.</div>

      <div className="mt-7 space-y-7">
        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">Patch latency days</span>
            <span className="font-semibold text-red-300">{patch}</span>
          </div>
          <input type="range" min="0" max="365" value={patch} onChange={(e) => setPatch(e.target.value)} className="mt-3 w-full accent-red-500" />
        </div>
        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">Governance maturity (1 to 5)</span>
            <span className="font-semibold text-red-300">{gov}</span>
          </div>
          <input type="range" min="1" max="5" value={gov} onChange={(e) => setGov(e.target.value)} className="mt-3 w-full accent-red-500" />
        </div>
        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">SBOM coverage percent</span>
            <span className="font-semibold text-red-300">{sbom}%</span>
          </div>
          <input type="range" min="0" max="100" value={sbom} onChange={(e) => setSbom(e.target.value)} className="mt-3 w-full accent-red-500" />
        </div>
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <button onClick={save} className="rounded-lg bg-red-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-red-500">Save</button>
        <button onClick={onRecalc} className="rounded-lg border border-white/10 bg-white/[0.03] px-6 py-2.5 text-sm font-semibold text-slate-300 hover:bg-white/10">Save and recalc</button>
        {msg ? <span className="self-center text-xs text-slate-400">{msg}</span> : null}
      </div>
    </Panel>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function DependencyTable({ rows }) {
  const [sortKey, setSortKey] = useState("final");
  const [sortDir, setSortDir] = useState("desc");

  const sorted = useMemo(() => {
    const copy = [...rows];
    const dir = sortDir === "asc" ? 1 : -1;

    copy.sort((a, b) => {
      const sa = a.score;
      const sb = b.score;
      if (!sa || !sb) return 0;

      const keyMap = {
        final: sa.finalScore - sb.finalScore,
        cvss: (a.cvssScore ?? 0) - (b.cvssScore ?? 0),
        ts: sa.technicalSubscore - sb.technicalSubscore,
        ds: sa.dependencySubscore - sb.dependencySubscore,
        os: sa.orgSubscore - sb.orgSubscore,
        depth: a.depth - b.depth
      };
      return (keyMap[sortKey] ?? 0) * dir;
    });
    return copy;
  }, [rows, sortKey, sortDir]);

  function toggle(key) {
    if (sortKey === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("desc"); }
  }

  function badgeClasses(level) {
    if (level === "high") return "bg-red-950/60 text-red-200";
    if (level === "medium") return "bg-amber-950/60 text-amber-200";
    return "bg-emerald-950/60 text-emerald-200";
  }

  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
          <tr>
            <Th onClick={() => toggle("final")}>Final</Th>
            <Th>Name</Th>
            <Th>Version</Th>
            <Th>Eco</Th>
            <Th onClick={() => toggle("cvss")}>CVSS</Th>
            <Th onClick={() => toggle("depth")}>Depth</Th>
            <Th onClick={() => toggle("ts")}>TS</Th>
            <Th onClick={() => toggle("ds")}>DS</Th>
            <Th onClick={() => toggle("os")}>OS</Th>
            <Th>Risk</Th>
          </tr>
        </thead>
        <tbody className="text-slate-100">
          {sorted.map((r) => {
            const s = r.score;
            const final = s?.finalScore ?? 0;
            const lvl = levelFromScore(final);
            return (
              <tr key={r.dependencyId} className="border-t border-white/10 text-sm text-slate-100 hover:bg-white/5">
                <td className="py-2.5 pr-3">
                  <span className={`rounded-md px-3 py-1 text-xs font-semibold ${badgeClasses(lvl)}`}>
                    {Math.round(final * 100) / 100}
                  </span>
                </td>
                <td className="py-2.5 pr-3 font-medium">{r.name}</td>
                <td className="py-2.5 pr-3 text-slate-300">{r.version}</td>
                <td className="py-2.5 pr-3 text-slate-300">{r.ecosystem}</td>
                <td className="py-2.5 pr-3 text-slate-300">{r.cvssScore ?? ""}</td>
                <td className="py-2.5 pr-3 text-slate-300">{r.depth}</td>
                <td className="py-2.5 pr-3 text-slate-300">{s?.technicalSubscore}</td>
                <td className="py-2.5 pr-3 text-slate-300">{s?.dependencySubscore}</td>
                <td className="py-2.5 pr-3 text-slate-300">{s?.orgSubscore}</td>
                <td className="py-2.5 pr-3">
                  <span className={`rounded-md px-3 py-1 text-xs font-semibold ${badgeClasses(lvl)}`}>
                    {lvl}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
        <Info className="h-4 w-4" />
        Click a score column header to sort. Sorting is client side for simplicity.
      </div>
    </div>
  );
}

function Th({ children, onClick }) {
  return (
    <th onClick={onClick} className={"cursor-pointer select-none py-3 pr-3 font-medium text-slate-400 hover:text-slate-200"}>
      {children}
    </th>
  );
}

function AssistantPanel({ projectId }) {
  const [message, setMessage] = useState("");
  const [chat, setChat] = useState([
    { from: "assistant", text: "Ask: Which dependency should I fix first? Or: How did this score get calculated?" }
  ]);
  const [loading, setLoading] = useState(false);

  async function send() {
    const m = message.trim();
    if (!m || !projectId) return;
    setMessage("");
    setChat((c) => [...c, { from: "user", text: m }]);
    setLoading(true);
    try {
      const r = await api.post(`/api/projects/${projectId}/assistant`, { message: m });
      setChat((c) => [...c, { from: "assistant", text: r.data.answer }]);
    } catch (e) {
      setChat((c) => [...c, { from: "assistant", text: "Assistant failed. Make sure scoring ran at least once." }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
      <div className="text-xs text-slate-400">AI helper</div>
      <div className="mt-1 text-sm text-slate-300">Rule based assistant over stored scores. No external API calls.</div>

      <div className="mt-3 rounded border border-slate-800 bg-slate-900 p-3 text-sm">
        {chat.map((c, i) => (
          <div key={i} className={c.from === "user" ? "mb-3 text-right" : "mb-3 text-left"}>
            <div className="text-xs text-slate-500">{c.from}</div>
            <div className="whitespace-pre-wrap text-slate-100">{c.text}</div>
          </div>
        ))}
        {loading ? <div className="text-xs text-slate-500">Thinking...</div> : null}
      </div>

      <div className="mt-3 flex gap-2">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") send(); }}
          placeholder="Type a question..."
          className="flex-1 rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
        />
        <button onClick={send} className="rounded bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-200">Send</button>
      </div>
    </div>
  );
}
