import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCopy,
  FilterX,
  Flame,
  Gauge,
  GitBranch,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Signal,
  Target,
  Wrench,
  X
} from "lucide-react";
import AppShell from "../components/AppShell";
import LiveMonitoringBadge from "../components/LiveMonitoringBadge";
import { api } from "../api";
import { useAuth } from "../auth";

const exposureOptions = ["Unknown", "Internet-facing", "Internal"];
const criticalityOptions = ["Medium", "High", "Low"];
const priorityOptions = ["All", "P1", "P2", "P3"];
const manualPriorityOptions = ["Calculated", "P1", "P2", "P3"];
const kevOptions = ["All", "Yes", "No"];
const epssOptions = ["All", "High EPSS only"];

function formatNumber(value, digits = 3) {
  if (value === null || value === undefined) return "-";
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : "-";
}

function formatPercent(value) {
  if (value === null || value === undefined) return "-";
  const number = Number(value);
  if (!Number.isFinite(number)) return "-";
  return `${(number * 100).toFixed(1)}%`;
}

function priorityRank(priority) {
  return { P1: 3, P2: 2, P3: 1 }[priority] || 0;
}

function priorityClasses(priority) {
  if (priority === "P1") return "border-red-500/30 bg-red-950/70 text-red-200";
  if (priority === "P2") return "border-amber-500/30 bg-amber-950/70 text-amber-200";
  if (priority === "P3") return "border-emerald-500/30 bg-emerald-950/70 text-emerald-200";
  return "border-slate-700 bg-slate-800 text-slate-300";
}

function kevClasses(isKev) {
  return isKev
    ? "border-red-500/30 bg-red-950/70 text-red-200"
    : "border-slate-700 bg-slate-800 text-slate-300";
}

function statusClasses(status) {
  if (status === "Resolved") return "border-emerald-500/30 bg-emerald-950/60 text-emerald-200";
  if (status === "Accepted") return "border-emerald-500/30 bg-emerald-950/60 text-emerald-200";
  if (status === "In Progress") return "border-blue-500/30 bg-blue-950/60 text-blue-200";
  if (status === "Blocked") return "border-red-500/30 bg-red-950/60 text-red-200";
  return "border-amber-500/30 bg-amber-950/40 text-amber-200";
}

function statusDotClasses(status) {
  if (status === "Resolved" || status === "Accepted") return "bg-emerald-400";
  if (status === "In Progress") return "bg-blue-400";
  if (status === "Blocked") return "bg-red-400";
  return "bg-amber-400";
}

function fieldValue(value) {
  return value === null || value === undefined || value === "" ? "-" : value;
}

export default function ThreatIntelligence() {
  const { token } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [findings, setFindings] = useState([]);
  const [selectedFindingId, setSelectedFindingId] = useState(null);
  const [summary, setSummary] = useState({
    total: 0,
    kevCount: 0,
    highEpssCount: 0,
    escalatedCount: 0,
    internetFacingCount: 0
  });
  const [filters, setFilters] = useState({
    search: "",
    priority: "All",
    kev: "All",
    epss: "All",
    ecosystem: "All"
  });
  const [refreshing, setRefreshing] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [msg, setMsg] = useState("");

  const refreshProjects = useCallback(async () => {
    const response = await api.get("/api/projects");
    const nextProjects = response.data.projects || [];
    setProjects(nextProjects);
    setSelectedId((current) => current || nextProjects[0]?.id || null);
  }, []);

  const loadFindings = useCallback(async (projectId, options = {}) => {
    if (!projectId) return;
    if (!options.silent) setRefreshing(true);

    try {
      const response = await api.get(`/api/projects/${projectId}/threat-intelligence`);
      const nextFindings = response.data.findings || [];
      setFindings(nextFindings);
      setSummary(response.data.summary || {});
      setLastUpdated(new Date());
      setSelectedFindingId((current) => {
        if (!current) return null;
        return nextFindings.some((finding) => finding.id === current) ? current : null;
      });
      if (!options.silent) setMsg("");
    } catch (error) {
      if (!options.silent) setMsg(error?.response?.data?.error || "Could not load threat intelligence findings");
    } finally {
      if (!options.silent) setRefreshing(false);
    }
  }, []);

  const manualRefresh = useCallback(async () => {
    if (!token || !selectedId) return;
    await refreshProjects();
    await loadFindings(selectedId);
  }, [loadFindings, refreshProjects, selectedId, token]);

  async function enrichThreatIntel() {
    if (!selectedId || enriching) return;
    setEnriching(true);
    setMsg("");

    try {
      const response = await api.post(`/api/projects/${selectedId}/threat-intelligence/enrich`, {});
      await loadFindings(selectedId, { silent: true });
      setMsg(`Enriched ${response.data.total || 0}; KEV ${response.data.kevCount || 0}; high EPSS ${response.data.highEpssCount || 0}; escalated ${response.data.escalatedCount || 0}`);
    } catch (error) {
      setMsg(error?.response?.data?.error || "Threat intelligence enrichment failed");
    } finally {
      setEnriching(false);
    }
  }

  async function updateContext(findingId, context) {
    const response = await api.patch(`/api/projects/${selectedId}/threat-intelligence/${findingId}/context`, context);
    const updatedFinding = response.data.finding;
    setFindings((current) => current.map((finding) => finding.id === findingId ? { ...finding, ...updatedFinding } : finding));
    await loadFindings(selectedId, { silent: true });
    return updatedFinding;
  }

  useEffect(() => { if (token) refreshProjects(); }, [refreshProjects, token]);
  useEffect(() => { if (token && selectedId) loadFindings(selectedId); }, [loadFindings, selectedId, token]);
  useEffect(() => {
    if (!token || !selectedId) return undefined;
    const interval = setInterval(() => loadFindings(selectedId, { silent: true }), 10000);
    return () => clearInterval(interval);
  }, [loadFindings, selectedId, token]);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedId) || null,
    [projects, selectedId]
  );

  const ecosystemOptions = useMemo(() => {
    const ecosystems = findings.map((finding) => finding.ecosystem).filter(Boolean);
    return ["All", ...Array.from(new Set(ecosystems)).sort()];
  }, [findings]);

  const filteredFindings = useMemo(() => {
    const search = filters.search.trim().toLowerCase();
    return findings.filter((finding) => {
      const matchesSearch = !search || [finding.packageName, finding.cveId, finding.osvId]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search));
      const matchesPriority = filters.priority === "All" || finding.adjustedPriority === filters.priority;
      const matchesKev = filters.kev === "All" || (filters.kev === "Yes" ? finding.isKev : !finding.isKev);
      const matchesEpss = filters.epss === "All" || (finding.epssScore ?? 0) >= 0.7;
      const matchesEcosystem = filters.ecosystem === "All" || finding.ecosystem === filters.ecosystem;
      return matchesSearch && matchesPriority && matchesKev && matchesEpss && matchesEcosystem;
    });
  }, [filters, findings]);

  const selectedFinding = useMemo(
    () => findings.find((finding) => finding.id === selectedFindingId) || null,
    [findings, selectedFindingId]
  );

  return (
    <AppShell projects={projects} selectedId={selectedId} onProjectChange={setSelectedId}>
      <div className="mx-auto w-full max-w-[1800px]">
        <div className="flex flex-col gap-5">
          <ThreatIntelHeader
            projects={projects}
            selectedId={selectedId}
            selectedProject={selectedProject}
            lastUpdated={lastUpdated}
            message={msg}
            enriching={enriching}
            refreshing={refreshing}
            onProjectChange={setSelectedId}
            onEnrich={enrichThreatIntel}
            onRefresh={manualRefresh}
          />

          <ThreatIntelStats summary={summary} />

          <ThreatIntelFilters
            filters={filters}
            ecosystemOptions={ecosystemOptions}
            resultCount={filteredFindings.length}
            totalCount={findings.length}
            onChange={setFilters}
          />

          <ThreatIntelTable
            findings={filteredFindings}
            selectedFindingId={selectedFindingId}
            onSelect={setSelectedFindingId}
            isFiltered={filteredFindings.length !== findings.length}
          />

          {selectedFinding ? (
            <ThreatIntelDetailsDrawer
              finding={selectedFinding}
              onClose={() => setSelectedFindingId(null)}
              onSave={updateContext}
            />
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}

function ThreatIntelHeader({
  projects,
  selectedId,
  selectedProject,
  lastUpdated,
  message,
  enriching,
  refreshing,
  onProjectChange,
  onEnrich,
  onRefresh
}) {
  return (
    <section className="rounded-lg border border-white/10 bg-gradient-to-br from-[#241116] via-[#151E29] to-[#080B0F] px-5 py-5 shadow-[0_18px_48px_rgba(0,0,0,0.18)]">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Threat Intelligence Center</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-300">
            Exploit aware prioritisation using CISA KEV, EPSS, exposure, and business criticality
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <LiveMonitoringBadge />
            <span className="text-xs text-slate-400">
              Last updated: {lastUpdated ? lastUpdated.toLocaleTimeString() : "Waiting"}
            </span>
            {selectedProject ? <span className="text-xs text-slate-500">Showing {selectedProject.name}</span> : null}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <div className="text-xs font-medium text-slate-400">Project</div>
            <select
              value={selectedId || ""}
              onChange={(event) => onProjectChange(Number(event.target.value))}
              className="theme-select mt-2 h-10 w-56 px-3 text-sm"
            >
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </div>
          <button
            onClick={onEnrich}
            disabled={enriching || !selectedId}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white transition hover:bg-red-500 disabled:opacity-60"
          >
            <ShieldAlert className="h-4 w-4" />
            {enriching ? "Enriching..." : "Enrich Threat Intel"}
          </button>
          <button
            onClick={onRefresh}
            disabled={refreshing || !selectedId}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/10 px-4 text-sm font-semibold text-slate-200 transition hover:bg-white/20 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>
      {message ? <div className="mt-4 rounded-lg border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-200">{message}</div> : null}
    </section>
  );
}

function ThreatIntelStats({ summary }) {
  const cards = [
    { title: "Total Enriched Findings", value: summary.total || 0, icon: BarChart3, accent: "text-red-200", bg: "bg-red-500/10" },
    { title: "CISA KEV Findings", value: summary.kevCount || 0, icon: ShieldAlert, accent: "text-red-200", bg: "bg-red-500/10" },
    { title: "High EPSS Findings", value: summary.highEpssCount || 0, icon: Target, accent: "text-amber-200", bg: "bg-amber-500/10" },
    { title: "Escalated to P1", value: summary.escalatedCount || 0, icon: Flame, accent: "text-orange-200", bg: "bg-orange-500/10" },
    { title: "Internet Facing Findings", value: summary.internetFacingCount || 0, icon: Signal, accent: "text-emerald-200", bg: "bg-emerald-500/10" }
  ];

  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.title} className="rounded-lg border border-white/10 bg-[#111820] p-4 shadow-[0_18px_48px_rgba(0,0,0,0.14)]">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{card.title}</div>
              <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${card.bg} ${card.accent}`}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 text-3xl font-semibold text-white">{card.value}</div>
          </div>
        );
      })}
    </section>
  );
}

function ThreatIntelFilters({ filters, ecosystemOptions, resultCount, totalCount, onChange }) {
  function updateFilter(key, value) {
    onChange((current) => ({ ...current, [key]: value }));
  }

  function resetFilters() {
    onChange({ search: "", priority: "All", kev: "All", epss: "All", ecosystem: "All" });
  }

  return (
    <section className="rounded-lg border border-white/10 bg-[#111820] p-4 shadow-[0_18px_48px_rgba(0,0,0,0.14)]">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={filters.search}
            onChange={(event) => updateFilter("search", event.target.value)}
            placeholder="Search package or CVE..."
            className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950/60 pl-10 pr-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
          />
        </div>
        <FilterSelect label="Adjusted Priority" value={filters.priority} options={priorityOptions} onChange={(value) => updateFilter("priority", value)} />
        <FilterSelect label="KEV" value={filters.kev} options={kevOptions} onChange={(value) => updateFilter("kev", value)} />
        <FilterSelect label="High EPSS" value={filters.epss} options={epssOptions} onChange={(value) => updateFilter("epss", value)} />
        <FilterSelect label="Ecosystem" value={filters.ecosystem} options={ecosystemOptions} onChange={(value) => updateFilter("ecosystem", value)} />
        <button
          type="button"
          onClick={resetFilters}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/10 px-3 text-sm font-semibold text-slate-200 hover:bg-white/20"
        >
          <FilterX className="h-4 w-4" />
          Reset Filters
        </button>
      </div>
      <div className="mt-3 text-xs text-slate-500">Showing {resultCount} of {totalCount} findings</div>
    </section>
  );
}

function FilterSelect({ label, value, options, onChange }) {
  return (
    <label className="min-w-[138px] text-xs font-medium text-slate-400">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="theme-select mt-1 h-10 w-full px-3 text-sm"
      >
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
}

function ThreatIntelTable({ findings, selectedFindingId, onSelect, isFiltered }) {
  return (
    <section className="min-w-0 rounded-lg border border-white/10 bg-[#111820] p-4 shadow-[0_18px_48px_rgba(0,0,0,0.14)]">
      {!findings.length ? (
        <div className="rounded-lg border border-white/10 bg-slate-950/50 px-4 py-8 text-sm text-slate-500">
          {isFiltered ? "No findings match the active filters." : "No threat intelligence findings yet. Run vulnerability scans first, then click Enrich Threat Intel."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-white/10">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="bg-slate-950/50 text-[11px] uppercase tracking-wide text-slate-400">
              <tr>
                <th className="w-[20%] px-3 py-3">Package</th>
                <th className="w-[10%] px-3 py-3">Version</th>
                <th className="w-[14%] px-3 py-3">CVE</th>
                <th className="w-[10%] px-3 py-3">EPSS</th>
                <th className="w-[8%] px-3 py-3">KEV</th>
                <th className="w-[10%] px-3 py-3">Original</th>
                <th className="w-[10%] px-3 py-3">Adjusted</th>
                <th className="w-[9%] px-3 py-3">SLA</th>
                <th className="w-[9%] px-3 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-slate-100">
              {findings.map((finding) => (
                <tr
                  key={finding.id}
                  onClick={() => onSelect(finding.id)}
                  className={`cursor-pointer transition hover:bg-white/5 ${selectedFindingId === finding.id ? "bg-red-500/10 outline outline-1 outline-red-500/40" : ""}`}
                >
                  <td className="px-3 py-3 align-top">
                    <div className="truncate font-semibold text-white" title={finding.packageName}>{finding.packageName}</div>
                    {finding.ecosystem ? <div className="mt-1 inline-flex rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-slate-400">{finding.ecosystem}</div> : null}
                  </td>
                  <td className="px-3 py-3 align-top text-slate-300">
                    <span className="block truncate" title={finding.currentVersion || ""}>{fieldValue(finding.currentVersion)}</span>
                  </td>
                  <td className="px-3 py-3 align-top text-slate-300">
                    <span className="block truncate" title={finding.cveId || ""}>{fieldValue(finding.cveId)}</span>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="font-medium text-slate-100">{formatNumber(finding.epssScore)}</div>
                    <div className="text-xs text-slate-500">{formatPercent(finding.epssPercentile)}</div>
                  </td>
                  <td className="px-3 py-3 align-top"><KevBadge isKev={finding.isKev} /></td>
                  <td className="px-3 py-3 align-top"><PriorityBadge priority={finding.originalPriority} /></td>
                  <td className="px-3 py-3 align-top"><PriorityBadge priority={finding.adjustedPriority} /></td>
                  <td className="px-3 py-3 align-top">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200">
                      {finding.adjustedSlaDays ? `${finding.adjustedSlaDays} days` : "-"}
                    </span>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <StatusBadge status={finding.remediationStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ThreatIntelDetailsDrawer({ finding, onClose, onSave }) {
  const [exposureLevel, setExposureLevel] = useState(finding.exposureLevel || "Unknown");
  const [businessCriticality, setBusinessCriticality] = useState(finding.businessCriticality || "Medium");
  const [manualPriority, setManualPriority] = useState(finding.manualPriority || "Calculated");
  const [manualSlaDays, setManualSlaDays] = useState(finding.manualSlaDays ? String(finding.manualSlaDays) : "");
  const [manualEscalationReason, setManualEscalationReason] = useState(finding.manualEscalationReason || "");
  const [analystNote, setAnalystNote] = useState(finding.analystNote || "");
  const [saving, setSaving] = useState(false);
  const [drawerMsg, setDrawerMsg] = useState("");

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleEscape(event) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [onClose]);

  useEffect(() => {
    setExposureLevel(finding.exposureLevel || "Unknown");
    setBusinessCriticality(finding.businessCriticality || "Medium");
    setManualPriority(finding.manualPriority || "Calculated");
    setManualSlaDays(finding.manualSlaDays ? String(finding.manualSlaDays) : "");
    setManualEscalationReason(finding.manualEscalationReason || "");
    setAnalystNote(finding.analystNote || "");
    setDrawerMsg("");
  }, [finding]);

  async function saveChanges() {
    setSaving(true);
    setDrawerMsg("");
    try {
      await onSave(finding.id, {
        exposureLevel,
        businessCriticality,
        analystNote,
        manualPriority: manualPriority === "Calculated" ? null : manualPriority,
        manualSlaDays: manualSlaDays ? Number(manualSlaDays) : null,
        manualEscalationReason: manualEscalationReason || null
      });
      setDrawerMsg("Changes saved.");
    } catch (error) {
      setDrawerMsg(error?.response?.data?.error || "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  async function copyOsvId() {
    if (!finding.osvId || !navigator?.clipboard) return;
    await navigator.clipboard.writeText(finding.osvId);
    setDrawerMsg("OSV ID copied.");
  }

  return (
    <>
      <button
        type="button"
        aria-label="Close finding details backdrop"
        onClick={onClose}
        className="fixed inset-0 z-40 cursor-default bg-[#020817]/75"
      />
      <aside className="fixed bottom-0 right-0 top-0 z-50 flex w-full translate-x-0 flex-col rounded-l-2xl border-l border-t border-red-400/70 bg-[#080B0F] shadow-[-12px_0_32px_rgba(0,0,0,0.35)] ring-1 ring-red-400/25 transition-transform duration-200 ease-out sm:w-[620px] lg:w-[680px] xl:w-[720px]">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-5 rounded-tl-2xl bg-gradient-to-b from-[#241116] to-[#080B0F] px-9 pb-5 pt-8">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">{finding.packageName} details</h2>
            <p className="mt-2 text-base text-slate-300">
              {[finding.currentVersion, finding.ecosystem, finding.cveId || finding.osvId].filter(Boolean).join(" - ")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-blue-400/60 bg-blue-950/50 text-white shadow-[0_0_24px_rgba(37,99,235,0.2)] transition hover:bg-blue-900/70"
            aria-label="Close finding details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-9 pb-8 pt-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <ThreatDetailStat label="EPSS" value={formatNumber(finding.epssScore)} tone="score" icon={Gauge} />
            <ThreatDetailStat label="Priority" value={finding.adjustedPriority || "-"} tone={finding.adjustedPriority} icon={ShieldAlert} />
            <ThreatDetailStat label="SLA" value={finding.adjustedSlaDays ? `${finding.adjustedSlaDays} days` : "-"} tone="sla" icon={Target} />
          </div>

          <div className="mt-5 space-y-4">
          <DrawerSection title="Vulnerability Details" icon={ShieldCheck} tone="advisory">
            <DetailRow label="OSV ID">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1 break-words font-mono text-xs text-slate-200">{fieldValue(finding.osvId)}</span>
                {finding.osvId ? (
                  <button type="button" onClick={copyOsvId} className="rounded border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10" title="Copy OSV ID">
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </DetailRow>
            <DetailRow label="CVE" value={fieldValue(finding.cveId)} />
            <DetailRow label="Package" value={fieldValue(finding.packageName)} />
            <DetailRow label="Version" value={fieldValue(finding.currentVersion)} />
            <DetailRow label="Ecosystem" value={fieldValue(finding.ecosystem)} />
            <DetailRow label="EPSS Score" value={formatNumber(finding.epssScore)} />
            <DetailRow label="EPSS Percentile" value={formatPercent(finding.epssPercentile)} />
            <DetailRow label="KEV"><KevBadge isKev={finding.isKev} /></DetailRow>
            <label className="block text-xs font-medium text-slate-400">
              Exposure
              <select
                value={exposureLevel}
                onChange={(event) => setExposureLevel(event.target.value)}
                className="theme-select mt-1 h-10 w-full px-3 text-sm"
              >
                {exposureOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </DrawerSection>

          <DrawerSection title="Business Context" icon={Signal} tone="path">
            <label className="block text-xs font-medium text-slate-400">
              Business Criticality
              <select
                value={businessCriticality}
                onChange={(event) => setBusinessCriticality(event.target.value)}
                className="theme-select mt-1 h-10 w-full px-3 text-sm"
              >
                {criticalityOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <DetailRow label="Internet Facing" value={finding.exposureLevel === "Internet-facing" ? "Yes" : "No"} />
            <DetailRow label="Exposure Status" value={fieldValue(exposureLevel)} />
          </DrawerSection>

          <DrawerSection title="Priority Decision" icon={GitBranch} tone="summary">
            <DetailRow label="Original Priority"><PriorityBadge priority={finding.originalPriority} /></DetailRow>
            <DetailRow label="Adjusted Priority"><PriorityBadge priority={finding.adjustedPriority} /></DetailRow>
            <DetailRow label="Adjusted SLA" value={finding.adjustedSlaDays ? `${finding.adjustedSlaDays} days` : "-"} />
            <label className="block text-xs font-medium text-slate-400">
              Manual Priority Override
              <select
                value={manualPriority}
                onChange={(event) => setManualPriority(event.target.value)}
                className="theme-select mt-1 h-10 w-full px-3 text-sm"
              >
                {manualPriorityOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-400">
              Manual SLA Days
              <input
                type="number"
                min="1"
                max="365"
                value={manualSlaDays}
                onChange={(event) => setManualSlaDays(event.target.value)}
                placeholder={finding.adjustedSlaDays ? String(finding.adjustedSlaDays) : "Days"}
                className="mt-1 h-10 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
              />
            </label>
            <label className="block text-xs font-medium text-slate-400">
              Escalation Reason
              <textarea
                value={manualEscalationReason}
                maxLength={1000}
                onChange={(event) => setManualEscalationReason(event.target.value)}
                placeholder="Explain why this vulnerability should be escalated..."
                className="mt-1 min-h-24 w-full resize-none rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
              />
            </label>
            <DetailRow label="Remediation Status"><StatusBadge status={finding.remediationStatus} /></DetailRow>
            <DetailRow label="Remediation Owner" value={fieldValue(finding.remediationOwner)} />
            <div>
              <div className="text-xs font-medium text-slate-400">Escalation Reason</div>
              <div className="mt-1 rounded-lg border border-white/10 bg-slate-950/50 p-3 text-sm leading-6 text-slate-300">
                {fieldValue(finding.escalationReason)}
              </div>
            </div>
            {priorityRank(finding.adjustedPriority) > priorityRank(finding.originalPriority) ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">
                <AlertTriangle className="h-4 w-4" />
                Priority escalated by threat intelligence.
              </div>
            ) : null}
          </DrawerSection>

          <DrawerSection title="Analyst Actions" icon={Wrench} tone="fix">
            <label className="block text-xs font-medium text-slate-400">
              Analyst note
              <textarea
                value={analystNote}
                maxLength={500}
                onChange={(event) => setAnalystNote(event.target.value)}
                placeholder="Add local analyst context..."
                className="mt-1 min-h-28 w-full resize-none rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
              />
            </label>
          <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
              <span>Notes are saved with this finding.</span>
              <span>{analystNote.length}/500</span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setExposureLevel(finding.exposureLevel || "Unknown");
                  setBusinessCriticality(finding.businessCriticality || "Medium");
                  setManualPriority(finding.manualPriority || "Calculated");
                  setManualSlaDays(finding.manualSlaDays ? String(finding.manualSlaDays) : "");
                  setManualEscalationReason(finding.manualEscalationReason || "");
                  setAnalystNote(finding.analystNote || "");
                  setDrawerMsg("");
                }}
                className="rounded-lg border border-white/10 bg-white/10 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-white/20"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveChanges}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
            {drawerMsg ? <div className="rounded-lg border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-200">{drawerMsg}</div> : null}
          </DrawerSection>
        </div>
        </div>
      </aside>
    </>
  );
}

function ThreatDetailStat({ label, value, tone, icon: Icon }) {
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

function DrawerSection({ title, children, icon: Icon, tone = "advisory" }) {
  const toneClasses = {
    advisory: "bg-blue-500/20 text-blue-200",
    fix: "bg-emerald-500/20 text-emerald-200",
    path: "bg-sky-500/20 text-sky-100",
    summary: "bg-violet-500/20 text-violet-100"
  };

  return (
    <section className="rounded-lg border border-blue-200/10 bg-[#151E29] p-5 text-sm leading-6 text-slate-300 shadow-[0_14px_36px_rgba(0,0,0,0.2)]">
      <div className="mb-4 flex items-center gap-3">
        {Icon ? (
          <span className={`flex h-9 w-9 items-center justify-center rounded-full ${toneClasses[tone] || "bg-blue-500/20 text-blue-200"}`}>
            <Icon className="h-5 w-5" />
          </span>
        ) : null}
        <h3 className="text-base font-semibold text-white">{title}</h3>
      </div>
      <div className="space-y-3 pl-0 sm:pl-12">{children}</div>
    </section>
  );
}

function DetailRow({ label, value, children }) {
  return (
    <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-3 text-sm">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="min-w-0 text-slate-200">{children || value}</div>
    </div>
  );
}

function PriorityBadge({ priority }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${priorityClasses(priority)}`}>
      {priority || "-"}
    </span>
  );
}

function KevBadge({ isKev }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${kevClasses(isKev)}`}>
      {isKev ? "Yes" : "No"}
    </span>
  );
}

function StatusBadge({ status }) {
  const value = status || "Open";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${statusClasses(value)}`}>
      <span className={`h-2 w-2 rounded-full ${statusDotClasses(value)}`} />
      {value}
    </span>
  );
}
