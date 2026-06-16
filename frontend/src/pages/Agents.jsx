import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Clock,
  CloudOff,
  Copy,
  Eye,
  EyeOff,
  Folder,
  RefreshCw,
  Server,
  Shield,
  Trash2,
  Users,
  Wifi
} from "lucide-react";
import AppShell from "../components/AppShell";
import LiveMonitoringBadge from "../components/LiveMonitoringBadge";
import { api, createAgent, deleteAgent, getAgents } from "../api";
import { useAuth } from "../auth";

const exampleFolderPath = "C:\\Users\\havin\\Downloads\\Vulnerbel-app\\dvna\\dvna-master";

function normalizeAgentsResponse(response) {
  const payload = response?.data ?? response;
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.agents)) return payload.agents;
  if (Array.isArray(payload?.data?.agents)) return payload.data.agents;
  return [];
}

function formatDate(value) {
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

function formatLastScan(value) {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatTime(value) {
  if (!value) return "Waiting";
  return value.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function isOnline(agent) {
  if (!agent.lastSeenAt) return false;
  const lastSeen = new Date(agent.lastSeenAt).getTime();
  return Number.isFinite(lastSeen) && Date.now() - lastSeen <= 60_000;
}

function initialAgentName(projectName) {
  return projectName ? `${projectName} Agent` : "DVNA Windows Agent";
}

export default function Agents() {
  const { token } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [agents, setAgents] = useState([]);
  const [agentName, setAgentName] = useState("");
  const [createdToken, setCreatedToken] = useState("");
  const [tokenVisible, setTokenVisible] = useState(false);
  const [creating, setCreating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [msg, setMsg] = useState("");

  const refreshProjects = useCallback(async () => {
    const response = await api.get("/api/projects");
    const nextProjects = response.data.projects || [];
    setProjects(nextProjects);
    setSelectedId((current) => current || nextProjects[0]?.id || null);
  }, []);

  const loadAgents = useCallback(async (projectId, options = {}) => {
    if (!projectId) return;
    if (!options.silent) setRefreshing(true);

    try {
      const response = await getAgents(projectId);
      setAgents(normalizeAgentsResponse(response));
      setLastUpdated(new Date());
      if (!options.silent) setMsg("");
    } catch (error) {
      if (!options.silent) setMsg(error?.response?.data?.error || "Failed to load agents");
    } finally {
      if (!options.silent) setRefreshing(false);
    }
  }, []);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedId) || null,
    [projects, selectedId]
  );

  const manualRefresh = useCallback(async () => {
    if (!token) return;
    await refreshProjects();
    if (selectedId) await loadAgents(selectedId);
  }, [loadAgents, refreshProjects, selectedId, token]);

  async function submitAgent(event) {
    event.preventDefault();
    if (!selectedId) {
      setMsg("No project selected");
      return;
    }

    const name = agentName.trim();
    if (!name || creating) return;

    setCreating(true);
    setMsg("");
    setCreatedToken("");
    setTokenVisible(false);
    try {
      const response = await createAgent(selectedId, { name });
      const plainToken = response?.data?.token || response?.token || "";
      setCreatedToken(plainToken);
      setTokenVisible(Boolean(plainToken));
      setAgentName("");
      await loadAgents(selectedId, { silent: true });
      setMsg("Agent token created successfully. Save it now.");
    } catch (error) {
      setMsg(error?.response?.data?.error || "Failed to create agent");
    } finally {
      setCreating(false);
    }
  }

  async function copyText(value, successMessage) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setMsg(successMessage);
    } catch {
      setMsg("Could not copy to clipboard");
    }
  }

  async function revokeAgent(agentId) {
    if (!selectedId) return;
    const confirmed = window.confirm("Revoke this agent token? The external agent will stop connecting.");
    if (!confirmed) return;

    setRevokingId(agentId);
    setMsg("");
    try {
      await deleteAgent(selectedId, agentId);
      setAgents((current) => current.filter((agent) => agent.id !== agentId));
      await loadAgents(selectedId, { silent: true });
      setMsg("Agent revoked successfully.");
    } catch (error) {
      setMsg(error?.response?.data?.error || "Failed to revoke agent");
    } finally {
      setRevokingId(null);
    }
  }

  useEffect(() => { if (token) refreshProjects(); }, [refreshProjects, token]);
  useEffect(() => {
    if (!token || !selectedId) return;
    setCreatedToken("");
    setTokenVisible(false);
    loadAgents(selectedId);
  }, [loadAgents, selectedId, token]);
  useEffect(() => {
    if (!token || !selectedId) return undefined;
    const interval = setInterval(() => loadAgents(selectedId, { silent: true }), 10000);
    return () => clearInterval(interval);
  }, [loadAgents, selectedId, token]);

  const summary = useMemo(() => {
    const onlineCount = agents.filter(isOnline).length;
    const latestScan = agents
      .map((agent) => agent.lastScanAt)
      .filter(Boolean)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || null;

    return {
      total: agents.length,
      online: onlineCount,
      offline: agents.length - onlineCount,
      lastScan: latestScan
    };
  }, [agents]);

  return (
    <AppShell projects={projects} selectedId={selectedId} onProjectChange={setSelectedId}>
      <div className="mx-auto w-full max-w-[1800px]">
        <div className="flex flex-col gap-5">
          <AgentsHeader
            projects={projects}
            selectedId={selectedId}
            selectedProject={selectedProject}
            lastUpdated={lastUpdated}
            refreshing={refreshing}
            message={msg}
            onProjectChange={setSelectedId}
            onRefresh={manualRefresh}
          />

          <AgentsStats summary={summary} />

          <section className="grid gap-5 xl:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)]">
            <CreateAgentCard
              agentName={agentName}
              createdToken={createdToken}
              tokenVisible={tokenVisible}
              creating={creating}
              selectedId={selectedId}
              selectedProject={selectedProject}
              onNameChange={setAgentName}
              onSubmit={submitAgent}
              onToggleToken={() => setTokenVisible((current) => !current)}
              onCopyToken={() => copyText(createdToken, "Token copied.")}
            />
            <ConnectionGuideCard onCopyPath={() => copyText(exampleFolderPath, "Folder path copied.")} />
          </section>

          <ConnectedAgentsTable agents={agents} revokingId={revokingId} onRevoke={revokeAgent} />
        </div>
      </div>
    </AppShell>
  );
}

function AgentsHeader({
  projects,
  selectedId,
  selectedProject,
  lastUpdated,
  refreshing,
  message,
  onProjectChange,
  onRefresh
}) {
  return (
    <section className="relative overflow-hidden rounded-lg border border-red-500/20 bg-gradient-to-br from-[#241116] via-[#111820] to-[#080B0F] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.2)]">
      <Server className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 text-red-400/5" />
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-red-400/40 bg-red-400/10 text-red-200">
            <Box className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-white">Agent Integration Center</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-300">
              Connect external software and systems using lightweight scanning agents.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <LiveMonitoringBadge />
              <span className="text-xs text-slate-400">Last updated: {formatTime(lastUpdated)}</span>
              {selectedProject ? <span className="text-xs text-slate-500">Showing {selectedProject.name}</span> : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-400">
            Project
            <select
              value={selectedId || ""}
              onChange={(event) => onProjectChange(Number(event.target.value))}
              className="theme-select mt-2 h-10 w-56 px-3 text-sm"
            >
              {projects.length ? (
                projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)
              ) : (
                <option value="">No project</option>
              )}
            </select>
          </label>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || !selectedId}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/10 px-4 text-sm font-semibold text-slate-200 transition hover:bg-white/20 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>
      {message ? <div className="relative mt-4 rounded-lg border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-200">{message}</div> : null}
    </section>
  );
}

function AgentsStats({ summary }) {
  const cards = [
    { label: "Total Agents", value: summary.total, icon: Users, accent: "text-red-200", bg: "bg-red-500/10" },
    { label: "Online Agents", value: summary.online, icon: Wifi, accent: "text-emerald-200", bg: "bg-emerald-500/10" },
    { label: "Offline Agents", value: summary.offline, icon: CloudOff, accent: "text-amber-200", bg: "bg-amber-500/10" },
    { label: "Last Agent Scan", value: formatLastScan(summary.lastScan), icon: Clock, accent: "text-blue-200", bg: "bg-blue-500/10", compact: true }
  ];

  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.label} className="rounded-lg border border-white/10 bg-[#111820] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.16)]">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{card.label}</div>
              <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${card.bg} ${card.accent}`}>
                <Icon className="h-5 w-5" />
              </div>
            </div>
            <div className={`mt-3 font-semibold text-white ${card.compact ? "text-xl" : "text-3xl"}`}>{card.value}</div>
          </div>
        );
      })}
    </section>
  );
}

function CreateAgentCard({
  agentName,
  createdToken,
  tokenVisible,
  creating,
  selectedId,
  selectedProject,
  onNameChange,
  onSubmit,
  onToggleToken,
  onCopyToken
}) {
  return (
    <section className="rounded-lg border border-white/10 bg-[#111820] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.16)]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Create Agent</h2>
          <p className="mt-1 text-sm text-slate-400">Enter a name for the new agent.</p>
        </div>
        <div className="grid h-10 w-10 place-items-center rounded-lg border border-blue-400/30 bg-blue-500/10 text-blue-200">
          <Server className="h-5 w-5" />
        </div>
      </div>

      <form onSubmit={onSubmit} className="mt-5 space-y-3">
        <input
          value={agentName}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder={initialAgentName(selectedProject?.name)}
          className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70"
        />
        <button
          disabled={creating || !selectedId || !agentName.trim()}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-red-700 to-rose-600 px-4 text-sm font-semibold text-white shadow-lg shadow-red-950/30 transition hover:from-red-600 hover:to-rose-500 disabled:opacity-60"
        >
          <Shield className="h-4 w-4" />
          {creating ? "Creating..." : "Create Agent"}
        </button>
      </form>

      {createdToken ? (
        <div className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <div>
              <div className="font-semibold text-emerald-100">Agent token created successfully</div>
              <div className="mt-1 text-sm text-emerald-200/80">Copy this token and use it in the agent setup.</div>
            </div>
          </div>
          <div className="mt-4 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100">
            <div className="break-all">{tokenVisible ? createdToken : "••••••••••••••••••••••••••••••••"}</div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onToggleToken}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/20"
            >
              {tokenVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {tokenVisible ? "Hide token" : "View token"}
            </button>
            <button
              type="button"
              onClick={onCopyToken}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/20"
            >
              <Copy className="h-4 w-4" />
              Copy token
            </button>
          </div>
          <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">
            <AlertCircle className="h-4 w-4" />
            This token is shown only once. Save it now.
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ConnectionGuideCard({ onCopyPath }) {
  const steps = [
    "Create an agent token.",
    "Open the local Risk Agent setup UI.",
    "Paste the token.",
    "Select the software source folder, for example:",
    "Click Connect.",
    "The agent will send heartbeat and dependency scans automatically."
  ];

  return (
    <section className="rounded-lg border border-white/10 bg-[#111820] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.16)]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">How to connect external software</h2>
          <p className="mt-1 text-sm text-slate-400">Use the local Risk Agent to send heartbeat and dependency scans.</p>
        </div>
        <div className="grid h-10 w-10 place-items-center rounded-lg border border-red-400/30 bg-red-500/10 text-red-200">
          <Wifi className="h-5 w-5" />
        </div>
      </div>

      <ol className="mt-5 space-y-3">
        {steps.map((step, index) => (
          <li key={step} className="flex gap-3 text-sm text-slate-300">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-blue-400/30 bg-blue-500/10 text-xs font-semibold text-blue-200">
              {index + 1}
            </span>
            <span className="pt-1">{step}</span>
          </li>
        ))}
      </ol>

      <div className="mt-4 flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2">
        <Folder className="h-4 w-4 shrink-0 text-red-300" />
        <code className="min-w-0 flex-1 truncate text-xs text-slate-200" title={exampleFolderPath}>{exampleFolderPath}</code>
        <button
          type="button"
          onClick={onCopyPath}
          className="rounded-md border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10"
          title="Copy folder path"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Do not use the DVNA browser URL. Select the software source folder that contains package.json.</span>
      </div>
    </section>
  );
}

function ConnectedAgentsTable({ agents, revokingId, onRevoke }) {
  return (
    <section className="rounded-lg border border-white/10 bg-[#111820] shadow-[0_18px_48px_rgba(0,0,0,0.16)]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Connected Agents</h2>
          <p className="mt-1 text-xs text-slate-500">Agent tokens, heartbeat status, and scan activity for this project.</p>
        </div>
      </div>

      {!agents.length ? (
        <div className="m-5 rounded-lg border border-white/10 bg-slate-950/50 px-4 py-10 text-sm text-slate-500">
          No agents connected yet. Create an agent token to connect external software such as DVNA.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] text-left text-sm">
            <thead className="border-b border-white/10 bg-slate-950/40 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Token Prefix</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Machine Name</th>
                <th className="px-5 py-3">Source App</th>
                <th className="px-5 py-3">Last Seen</th>
                <th className="px-5 py-3">Last Scan</th>
                <th className="px-5 py-3">Scan Count</th>
                <th className="px-5 py-3">Created At</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-slate-100">
              {agents.map((agent) => (
                <AgentRow key={agent.id} agent={agent} revoking={revokingId === agent.id} onRevoke={onRevoke} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AgentRow({ agent, revoking, onRevoke }) {
  const online = isOnline(agent);

  return (
    <tr className="hover:bg-white/[0.03]">
      <td className="px-5 py-4 align-top">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-red-400/20 bg-red-500/10 text-red-200">
            <Shield className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-semibold text-white" title={agent.name}>{agent.name || "Unnamed Agent"}</div>
            <div className="text-xs text-slate-500">ID {agent.id}</div>
          </div>
        </div>
      </td>
      <td className="px-5 py-4 align-top">
        <span className="rounded-md border border-white/10 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-300">
          {agent.tokenPrefix || "-"}
        </span>
      </td>
      <td className="px-5 py-4 align-top">
        <span className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold ${
          online
            ? "border-emerald-500/30 bg-emerald-950/50 text-emerald-200"
            : "border-amber-500/30 bg-amber-950/30 text-amber-200"
        }`}>
          <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-400" : "bg-amber-400"}`} />
          {online ? "Online" : "Offline"}
        </span>
      </td>
      <td className="px-5 py-4 align-top text-slate-300">{agent.machineName || "-"}</td>
      <td className="px-5 py-4 align-top text-slate-300">{agent.sourceApp || "-"}</td>
      <td className="px-5 py-4 align-top text-slate-300">{formatDate(agent.lastSeenAt)}</td>
      <td className="px-5 py-4 align-top text-slate-300">{formatDate(agent.lastScanAt)}</td>
      <td className="px-5 py-4 align-top text-slate-300">{agent.scanCount || 0}</td>
      <td className="px-5 py-4 align-top text-slate-300">{formatDate(agent.createdAt)}</td>
      <td className="px-5 py-4 align-top">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onRevoke(agent.id)}
            disabled={revoking}
            className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/20 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-950/40 disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4" />
            {revoking ? "Revoking..." : "Revoke"}
          </button>
        </div>
      </td>
    </tr>
  );
}
