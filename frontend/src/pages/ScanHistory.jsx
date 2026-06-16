import React, { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileInput,
  FilterX,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Timer,
  XCircle
} from "lucide-react";
import AppShell from "../components/AppShell";
import LiveMonitoringBadge from "../components/LiveMonitoringBadge";
import { api } from "../api";
import { useAuth } from "../auth";

const pageSizeOptions = [10, 20, 50];

function normalizeScanEventsResponse(response) {
  const payload = response?.data ?? response;
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.scanEvents)) return payload.scanEvents;
  if (Array.isArray(payload?.events)) return payload.events;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.scanEvents)) return payload.data.scanEvents;
  if (Array.isArray(payload?.data?.events)) return payload.data.events;
  return [];
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function formatFullDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function latestTimestamp(event) {
  const completed = event?.completedAt ? new Date(event.completedAt).getTime() : 0;
  const created = event?.createdAt ? new Date(event.createdAt).getTime() : 0;
  return Math.max(completed || 0, created || 0);
}

function statusClasses(status) {
  if (status === "completed") return "border-emerald-500/30 bg-emerald-950/60 text-emerald-200";
  if (status === "failed") return "border-red-500/30 bg-red-950/60 text-red-200";
  if (status === "running") return "border-blue-500/30 bg-blue-950/60 text-blue-200";
  if (status === "skipped" || status === "duplicate") return "border-amber-500/30 bg-amber-950/40 text-amber-200";
  return "border-slate-700 bg-slate-800 text-slate-300";
}

function statusIcon(status) {
  if (status === "completed") return CheckCircle2;
  if (status === "failed") return XCircle;
  if (status === "running") return Activity;
  return Timer;
}

function csvEscape(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildCsv(events) {
  const headers = ["Source App", "Input Type", "Status", "Scanned", "Vulnerable", "Safe", "Imported", "Error", "Created", "Completed"];
  const rows = events.map((event) => [
    event.sourceApp,
    event.inputType,
    event.status,
    toNumber(event.scannedCount),
    toNumber(event.vulnerableCount),
    toNumber(event.safeCount),
    toNumber(event.importedCount),
    event.errorMessage || "",
    event.createdAt || "",
    event.completedAt || ""
  ]);
  return [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
}

function uniqueOptions(events, key) {
  return ["All", ...Array.from(new Set(events.map((event) => event[key]).filter(Boolean))).sort()];
}

export default function ScanHistory() {
  const { token } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [events, setEvents] = useState([]);
  const [selectedScanId, setSelectedScanId] = useState(null);
  const [filters, setFilters] = useState({ search: "", sourceApp: "All", status: "All", inputType: "All" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedId) || null,
    [projects, selectedId]
  );

  const refreshProjects = useCallback(async () => {
    const response = await api.get("/api/projects");
    const nextProjects = response.data.projects || [];
    setProjects(nextProjects);
    setSelectedId((current) => current || nextProjects[0]?.id || null);
  }, []);

  const loadScanEvents = useCallback(async (projectId, options = {}) => {
    if (!projectId) return;
    if (!options.silent) {
      setRefreshing(true);
      setLoading(true);
    }
    try {
      const response = await api.get(`/api/projects/${projectId}/scan-events?limit=100`);
      const nextEvents = normalizeScanEventsResponse(response).sort((a, b) => latestTimestamp(b) - latestTimestamp(a));
      setEvents(nextEvents);
      setLastUpdated(new Date());
      setSelectedScanId((current) => current && nextEvents.some((event) => event.id === current) ? current : null);
      if (!options.silent) setMsg("");
    } catch (error) {
      if (!options.silent) setMsg(error?.response?.data?.error || "Failed to load scan history");
    } finally {
      if (!options.silent) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, []);

  const manualRefresh = useCallback(async () => {
    if (!token || !selectedId) return;
    await refreshProjects();
    await loadScanEvents(selectedId);
  }, [loadScanEvents, refreshProjects, selectedId, token]);

  useEffect(() => { if (token) refreshProjects(); }, [refreshProjects, token]);
  useEffect(() => {
    if (!token || !selectedId) return;
    setSelectedScanId(null);
    setPage(1);
    loadScanEvents(selectedId);
  }, [loadScanEvents, selectedId, token]);
  useEffect(() => {
    if (!token || !selectedId) return undefined;
    const interval = setInterval(() => loadScanEvents(selectedId, { silent: true }), 10000);
    return () => clearInterval(interval);
  }, [loadScanEvents, selectedId, token]);

  const summary = useMemo(() => {
    const completed = events.filter((event) => event.status === "completed").length;
    const imported = events.reduce((sum, event) => sum + toNumber(event.importedCount), 0);
    const vulnerable = events.reduce((sum, event) => sum + toNumber(event.vulnerableCount), 0);
    const latest = events.reduce((current, event) => Math.max(current, latestTimestamp(event)), 0);
    return { total: events.length, completed, imported, vulnerable, latest: latest ? new Date(latest).toISOString() : null };
  }, [events]);

  const sourceOptions = useMemo(() => uniqueOptions(events, "sourceApp"), [events]);
  const statusOptions = useMemo(() => uniqueOptions(events, "status"), [events]);
  const inputTypeOptions = useMemo(() => uniqueOptions(events, "inputType"), [events]);

  const filteredEvents = useMemo(() => {
    const search = filters.search.trim().toLowerCase();
    return events.filter((event) => {
      const matchesSearch = !search || [event.sourceApp, event.inputType, event.status, event.errorMessage]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search));
      return matchesSearch &&
        (filters.sourceApp === "All" || event.sourceApp === filters.sourceApp) &&
        (filters.status === "All" || event.status === filters.status) &&
        (filters.inputType === "All" || event.inputType === filters.inputType);
    });
  }, [events, filters]);

  useEffect(() => { setPage(1); }, [filters, pageSize]);

  const pageCount = Math.max(1, Math.ceil(filteredEvents.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageStart = filteredEvents.length ? (safePage - 1) * pageSize : 0;
  const paginatedEvents = filteredEvents.slice(pageStart, pageStart + pageSize);

  function updateFilter(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function resetFilters() {
    setFilters({ search: "", sourceApp: "All", status: "All", inputType: "All" });
  }

  function toggleScan(scanId) {
    setSelectedScanId((current) => current === scanId ? null : scanId);
  }

  function exportFilteredCsv() {
    const blob = new Blob([buildCsv(filteredEvents)], { type: "text/csv;charset=utf-8" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "scan-history.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  return (
    <AppShell projects={projects} selectedId={selectedId} onProjectChange={setSelectedId}>
      <div className="mx-auto w-full max-w-[1800px]">
        <div className="flex flex-col gap-5">
          <ScanHistoryHeader
            projects={projects}
            selectedId={selectedId}
            selectedProject={selectedProject}
            lastUpdated={lastUpdated}
            refreshing={refreshing}
            message={msg}
            onProjectChange={setSelectedId}
            onRefresh={manualRefresh}
          />
          <ScanKpis summary={summary} />
          <RecentScansCard
            events={events}
            filteredEvents={filteredEvents}
            paginatedEvents={paginatedEvents}
            selectedScanId={selectedScanId}
            loading={loading}
            filters={filters}
            page={safePage}
            pageCount={pageCount}
            pageSize={pageSize}
            pageStart={pageStart}
            sourceOptions={sourceOptions}
            statusOptions={statusOptions}
            inputTypeOptions={inputTypeOptions}
            onFilterChange={updateFilter}
            onResetFilters={resetFilters}
            onExport={exportFilteredCsv}
            onSelect={toggleScan}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>
    </AppShell>
  );
}

function ScanHistoryHeader({ projects, selectedId, selectedProject, lastUpdated, refreshing, message, onProjectChange, onRefresh }) {
  return (
    <section className="relative overflow-hidden rounded-lg border border-red-500/20 bg-gradient-to-br from-[#241116] via-[#111820] to-[#080B0F] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.2)]">
      <Radar className="pointer-events-none absolute -right-8 -top-10 h-44 w-44 text-red-400/5" />
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-red-400/40 bg-red-400/10 text-red-200">
            <Radar className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-white">Scan History</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-300">Real time intake scans received from external applications</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <LiveMonitoringBadge />
              <span className="text-xs text-slate-400">Last updated: {lastUpdated ? lastUpdated.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "Waiting"}</span>
              {selectedProject ? <span className="text-xs text-slate-500">Showing {selectedProject.name}</span> : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-400">
            Project
            <select value={selectedId || ""} onChange={(event) => onProjectChange(Number(event.target.value))} className="theme-select mt-2 h-10 w-56 px-3 text-sm">
              {projects.length ? projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>) : <option value="">No project</option>}
            </select>
          </label>
          <button type="button" onClick={onRefresh} disabled={refreshing || !selectedId} className="inline-flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-red-700 to-rose-600 px-4 text-sm font-semibold text-white shadow-lg shadow-red-950/30 transition hover:from-red-600 hover:to-rose-500 disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>
      {message ? <div className="relative mt-4 rounded-lg border border-red-500/30 bg-red-950/60 px-3 py-2 text-sm text-red-200">{message}</div> : null}
    </section>
  );
}

function ScanKpis({ summary }) {
  const cards = [
    { label: "Total Scans", value: summary.total, helper: "Loaded intake events", icon: FileInput, bg: "bg-red-500/10", text: "text-red-200" },
    { label: "Completed Scans", value: summary.completed, helper: "Status completed", icon: ShieldCheck, bg: "bg-emerald-500/10", text: "text-emerald-200" },
    { label: "Imported Dependencies", value: summary.imported, helper: "Sum importedCount", icon: Download, bg: "bg-blue-500/10", text: "text-blue-200" },
    { label: "Vulnerable Findings", value: summary.vulnerable, helper: "Sum vulnerableCount", icon: AlertTriangle, bg: "bg-red-500/10", text: "text-red-200" },
    { label: "Last Intake Event", value: formatDate(summary.latest).replace(`, ${new Date().getFullYear()}`, ""), helper: "Latest created/completed", icon: Timer, bg: "bg-amber-500/10", text: "text-amber-200", compact: true }
  ];
  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.label} className="rounded-lg border border-white/10 bg-[#111820] p-4 shadow-[0_18px_48px_rgba(0,0,0,0.16)]">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{card.label}</div>
              <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${card.bg} ${card.text}`}><Icon className="h-5 w-5" /></div>
            </div>
            <div className={`mt-3 font-semibold text-white ${card.compact ? "text-lg" : "text-3xl"}`}>{card.value}</div>
            <div className="mt-1 text-xs text-slate-500">{card.helper}</div>
          </div>
        );
      })}
    </section>
  );
}

function RecentScansCard({
  events,
  filteredEvents,
  paginatedEvents,
  selectedScanId,
  loading,
  filters,
  page,
  pageCount,
  pageSize,
  pageStart,
  sourceOptions,
  statusOptions,
  inputTypeOptions,
  onFilterChange,
  onResetFilters,
  onExport,
  onSelect,
  onPageChange,
  onPageSizeChange
}) {
  const showingStart = filteredEvents.length ? pageStart + 1 : 0;
  const showingEnd = Math.min(pageStart + pageSize, filteredEvents.length);

  return (
    <section className="rounded-lg border border-white/10 bg-[#111820] shadow-[0_18px_48px_rgba(0,0,0,0.16)]">
      <div className="border-b border-white/10 px-5 py-4">
        <h2 className="text-lg font-semibold text-white">Recent Intake Scans</h2>
        <p className="mt-1 text-xs text-slate-500">Newest external package intake events for the selected project.</p>
      </div>
      <div className="border-b border-white/10 px-5 py-4">
        <div className="grid gap-3 lg:grid-cols-[minmax(180px,1fr)_150px_130px_150px_auto_auto] lg:items-end">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={filters.search} onChange={(event) => onFilterChange("search", event.target.value)} placeholder="Search scans..." className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950/60 pl-10 pr-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70" />
          </div>
          <FilterSelect label="Source App" value={filters.sourceApp} options={sourceOptions} onChange={(value) => onFilterChange("sourceApp", value)} />
          <FilterSelect label="Status" value={filters.status} options={statusOptions} onChange={(value) => onFilterChange("status", value)} />
          <FilterSelect label="Input Type" value={filters.inputType} options={inputTypeOptions} onChange={(value) => onFilterChange("inputType", value)} />
          <button type="button" onClick={onResetFilters} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/10 px-3 text-sm font-semibold text-slate-200 hover:bg-white/20">
            <FilterX className="h-4 w-4" /> Reset
          </button>
          <button type="button" onClick={onExport} disabled={!filteredEvents.length} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-red-500/30 bg-red-950/40 px-3 text-sm font-semibold text-red-100 hover:bg-red-900/50 disabled:opacity-60">
            <Download className="h-4 w-4" /> Export CSV
          </button>
        </div>
      </div>

      {loading ? <EmptyState text="Loading scan history..." /> : !events.length ? <EmptyState text="No scan events yet." /> : !filteredEvents.length ? <EmptyState text="No results match your filters." /> : (
        <>
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b border-white/10 bg-slate-950/40 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-[16%] px-3 py-3">Source App</th>
                <th className="w-[12%] px-3 py-3">Input Type</th>
                <th className="w-[10%] px-3 py-3">Status</th>
                <th className="w-[7%] px-3 py-3 text-right">Scanned</th>
                <th className="w-[8%] px-3 py-3 text-right">Vuln</th>
                <th className="w-[7%] px-3 py-3 text-right">Safe</th>
                <th className="w-[8%] px-3 py-3 text-right">Imported</th>
                <th className="w-[12%] px-3 py-3">Created</th>
                <th className="w-[12%] px-3 py-3">Completed</th>
                <th className="w-[8%] px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-slate-100">
              {paginatedEvents.map((event) => (
                <Fragment key={event.id}>
                  <ScanRow event={event} selected={selectedScanId === event.id} onSelect={onSelect} />
                  {selectedScanId === event.id ? <ExpandedScanDetails event={event} /> : null}
                </Fragment>
              ))}
            </tbody>
          </table>
          <div className="flex flex-col gap-3 border-t border-white/10 px-5 py-4 text-sm text-slate-400 md:flex-row md:items-center md:justify-between">
            <div>Showing {showingStart} to {showingEnd} of {filteredEvents.length} scans</div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))} className="theme-select h-9 px-3 text-sm">
                {pageSizeOptions.map((option) => <option key={option} value={option}>{option} / page</option>)}
              </select>
              <button type="button" onClick={() => onPageChange(Math.max(1, page - 1))} disabled={page <= 1} className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/10 text-slate-200 hover:bg-white/20 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
              <span className="px-2 text-slate-300">Page {page} of {pageCount}</span>
              <button type="button" onClick={() => onPageChange(Math.min(pageCount, page + 1))} disabled={page >= pageCount} className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/10 text-slate-200 hover:bg-white/20 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function FilterSelect({ label, value, options, onChange }) {
  return (
    <label className="text-xs font-medium text-slate-400">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)} className="theme-select mt-1 h-10 w-full px-3 text-sm">
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
}

function ScanRow({ event, selected, onSelect }) {
  return (
    <tr onClick={() => onSelect(event.id)} className={`cursor-pointer transition hover:bg-white/[0.03] ${selected ? "bg-red-500/10 outline outline-1 outline-red-500/40" : ""}`}>
      <td className="px-3 py-3 align-top"><div className="truncate font-semibold text-white" title={event.sourceApp || "-"}>{event.sourceApp || "-"}</div></td>
      <td className="px-3 py-3 align-top text-slate-300"><div className="truncate" title={event.inputType || "-"}>{event.inputType || "-"}</div></td>
      <td className="px-3 py-3 align-top"><StatusBadge status={event.status} /></td>
      <td className="px-3 py-3 text-right align-top text-slate-300">{toNumber(event.scannedCount)}</td>
      <td className="px-3 py-3 text-right align-top text-red-200">{toNumber(event.vulnerableCount)}</td>
      <td className="px-3 py-3 text-right align-top text-emerald-200">{toNumber(event.safeCount)}</td>
      <td className="px-3 py-3 text-right align-top text-slate-300">{toNumber(event.importedCount)}</td>
      <td className="px-3 py-3 align-top text-slate-300">{formatDate(event.createdAt)}</td>
      <td className="px-3 py-3 align-top text-slate-300">{formatDate(event.completedAt)}</td>
      <td className="px-3 py-3 align-top">
        <div className="flex justify-end">
          <button type="button" onClick={(clickEvent) => { clickEvent.stopPropagation(); onSelect(event.id); }} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/20">
            <Eye className="h-3.5 w-3.5" /> View
          </button>
        </div>
      </td>
    </tr>
  );
}

function ExpandedScanDetails({ event }) {
  const scanned = toNumber(event.scannedCount);
  const vulnerable = toNumber(event.vulnerableCount);
  const safe = toNumber(event.safeCount);
  const vulnerablePct = scanned ? Math.round((vulnerable / scanned) * 100) : 0;
  const safePct = scanned ? Math.round((safe / scanned) * 100) : 0;

  return (
    <tr className="bg-slate-950/25">
      <td colSpan={10} className="px-4 py-4">
        <div className="grid gap-4 rounded-lg border border-red-500/20 bg-[#080B0F]/80 p-4 lg:grid-cols-[1.1fr_0.8fr_1fr]">
          <section>
            <h3 className="text-sm font-semibold text-white">Scan Details</h3>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <Detail label="Source App" value={event.sourceApp || "-"} />
              <Detail label="Input Type" value={event.inputType || "-"} />
              <Detail label="Status"><StatusBadge status={event.status} /></Detail>
              <Detail label="Scanned" value={scanned} />
              <Detail label="Vulnerable" value={vulnerable} />
              <Detail label="Safe" value={safe} />
              <Detail label="Imported" value={toNumber(event.importedCount)} />
              <Detail label="Created At" value={formatFullDate(event.createdAt)} />
              <Detail label="Completed At" value={formatFullDate(event.completedAt)} />
              <Detail label="Error" value={event.errorMessage || "-"} />
            </div>
            {event.errorMessage ? <div className="mt-3 rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-xs text-red-100">{event.errorMessage}</div> : null}
          </section>

          <section>
            <h3 className="text-sm font-semibold text-white">Scan Summary</h3>
            <div className="mt-3 space-y-3">
              <SummaryBar label="Vulnerable" value={vulnerable} pct={vulnerablePct} color="bg-red-400" text="text-red-200" />
              <SummaryBar label="Safe" value={safe} pct={safePct} color="bg-emerald-400" text="text-emerald-200" />
              <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-400">
                Total scanned: <span className="font-semibold text-slate-100">{scanned}</span>
              </div>
            </div>
          </section>

          <section>
            <h3 className="text-sm font-semibold text-white">Intake Activity</h3>
            <Timeline event={event} />
          </section>
        </div>
      </td>
    </tr>
  );
}

function SummaryBar({ label, value, pct, color, text }) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-400">{label}</span>
        <span className={`font-semibold ${text}`}>{value} ({pct}%)</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
    </div>
  );
}

function Timeline({ event }) {
  const failed = event.status === "failed";
  const completed = event.status === "completed";
  const steps = [
    { label: "Scan received", time: event.createdAt, state: "done" },
    { label: "Parsed", time: event.completedAt || event.createdAt, state: failed ? "failed" : "done" },
    { label: "Vulnerabilities imported", time: completed ? event.completedAt : null, state: failed ? "failed" : completed ? "done" : "pending" },
    { label: "Scoring triggered", time: completed ? event.completedAt : null, state: failed ? "failed" : completed ? "done" : "pending" }
  ];
  return (
    <div className="mt-3 grid gap-2">
      {steps.map((step) => (
        <div key={step.label} className="flex gap-2">
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${step.state === "failed" ? "bg-red-400" : step.state === "pending" ? "bg-slate-600" : "bg-emerald-400"}`} />
          <div>
            <div className={`text-xs font-semibold ${step.state === "failed" ? "text-red-200" : "text-slate-200"}`}>{step.label}</div>
            <div className="text-xs text-slate-500">{step.time ? formatDate(step.time) : "-"}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function StatusBadge({ status }) {
  const Icon = statusIcon(status);
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-semibold ${statusClasses(status)}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{status || "unknown"}</span>
    </span>
  );
}

function Detail({ label, value, children }) {
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 min-w-0 break-words text-slate-200">{children || value}</div>
    </div>
  );
}

function EmptyState({ text }) {
  return <div className="m-5 rounded-lg border border-white/10 bg-slate-950/50 px-4 py-10 text-sm text-slate-500">{text}</div>;
}
