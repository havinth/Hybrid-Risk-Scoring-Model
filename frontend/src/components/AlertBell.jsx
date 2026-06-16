import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, Trash2 } from "lucide-react";
import {
  addAlertRecipient,
  api,
  deleteAlertRecipient,
  getAlertEmailStatus,
  getAlertEvents,
  getAlertRecipients,
  getUnreadAlertCount,
  markAlertRead,
  markAllAlertsRead,
  sendTestAlert
} from "../api";
import { useAuth } from "../auth";

function timeAgo(value) {
  if (!value) return "";
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.max(0, Math.floor(diff / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function severityClasses(severity) {
  if (severity === "High") return "bg-red-950/70 text-red-200";
  if (severity === "Medium") return "bg-amber-950/70 text-amber-200";
  return "bg-slate-800 text-slate-300";
}

export default function AlertBell() {
  const { token } = useAuth();
  const [projectId, setProjectId] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [events, setEvents] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [email, setEmail] = useState("");
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [emailStatus, setEmailStatus] = useState(null);
  const closeTimer = useRef(null);

  const badgeText = useMemo(() => (unreadCount > 99 ? "99+" : String(unreadCount)), [unreadCount]);

  const loadProject = useCallback(async () => {
    if (!token) return;
    const response = await api.get("/api/projects");
    const projects = response.data.projects || [];
    setProjectId((current) => current || projects[0]?.id || null);
  }, [token]);

  const loadUnread = useCallback(async (id = projectId) => {
    if (!token || !id) return;
    const response = await getUnreadAlertCount(id);
    setUnreadCount(response.data.unreadCount || 0);
  }, [projectId, token]);

  const loadDropdownData = useCallback(async (id = projectId) => {
    if (!token || !id) return;
    setLoading(true);
    try {
      const [eventResponse, recipientResponse, countResponse] = await Promise.all([
        getAlertEvents(id),
        getAlertRecipients(id),
        getUnreadAlertCount(id)
      ]);
      const emailStatusResponse = await getAlertEmailStatus(id);
      setEvents(eventResponse.data.events || []);
      setRecipients(recipientResponse.data.recipients || []);
      setUnreadCount(countResponse.data.unreadCount || 0);
      setEmailStatus(emailStatusResponse.data || null);
      setMsg("");
    } catch (error) {
      setMsg(error?.response?.data?.error || "Could not load alerts");
    } finally {
      setLoading(false);
    }
  }, [projectId, token]);

  useEffect(() => { loadProject().catch(() => {}); }, [loadProject]);
  useEffect(() => { if (projectId) loadUnread(projectId).catch(() => {}); }, [loadUnread, projectId]);
  useEffect(() => {
    if (!token || !projectId) return undefined;
    const interval = setInterval(() => loadUnread(projectId).catch(() => {}), 10000);
    return () => clearInterval(interval);
  }, [loadUnread, projectId, token]);

  function openDropdown(nextPinned = pinned) {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
    setPinned(nextPinned);
    loadDropdownData().catch(() => {});
  }

  function scheduleClose() {
    if (pinned) return;
    closeTimer.current = setTimeout(() => setOpen(false), 180);
  }

  async function readAlert(alertId) {
    if (!projectId) return;
    await markAlertRead(projectId, alertId);
    await loadDropdownData(projectId);
  }

  async function readAll() {
    if (!projectId) return;
    await markAllAlertsRead(projectId);
    await loadDropdownData(projectId);
  }

  async function addRecipient(event) {
    event.preventDefault();
    if (!projectId || !email.trim()) return;
    setMsg("");
    try {
      await addAlertRecipient(projectId, { email: email.trim() });
      setEmail("");
      await loadDropdownData(projectId);
    } catch (error) {
      setMsg(error?.response?.data?.error || "Could not add recipient");
    }
  }

  async function removeRecipient(recipientId) {
    if (!projectId) return;
    await deleteAlertRecipient(projectId, recipientId);
    await loadDropdownData(projectId);
  }

  async function sendTest() {
    if (!projectId) return;
    setMsg("");
    try {
      const response = await sendTestAlert(projectId);
      setMsg(`Test alert: ${response.data.alertStatus}`);
      await loadDropdownData(projectId);
    } catch (error) {
      const data = error?.response?.data;
      setMsg(data?.error || data?.errorMessage || data?.alertStatus || "Test alert failed");
      await loadDropdownData(projectId);
    }
  }

  if (!token) return null;

  return (
    <div
      className="relative"
      onMouseEnter={() => openDropdown(false)}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        aria-label="Alerts"
        onClick={() => {
          const nextOpen = !open || !pinned;
          if (nextOpen) openDropdown(true);
          else {
            setPinned(false);
            setOpen(false);
          }
        }}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/10 bg-white/10 text-slate-200 hover:bg-white/20"
      >
        <Bell className="h-4 w-4" />
        {unreadCount ? (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-5 text-white">
            {badgeText}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className="absolute right-0 top-11 z-50 w-[380px] rounded-lg border border-white/10 bg-slate-950 p-3 text-sm shadow-2xl shadow-black/40"
          onMouseEnter={() => openDropdown(pinned)}
          onMouseLeave={scheduleClose}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-white">Alerts</div>
              <div className="text-xs text-emerald-200">Live alerts: ON</div>
              {emailStatus ? (
                <div className="text-xs text-slate-400">
                  Email: {emailStatus.mode === "mailpit" ? "Mailpit local inbox" : emailStatus.configured ? "SMTP configured" : "SMTP missing"}
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={readAll} className="rounded border border-white/10 bg-white/10 px-2 py-1 text-xs text-slate-200 hover:bg-white/20">
                Mark all as read
              </button>
              <button onClick={sendTest} className="rounded border border-red-500/30 bg-red-950/40 px-2 py-1 text-xs text-red-100 hover:bg-red-900/50">
                Send test alert
              </button>
            </div>
          </div>

          {msg ? <div className="mt-2 rounded border border-red-900 bg-red-950 px-2 py-1 text-xs text-red-200">{msg}</div> : null}

          <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            {loading ? <div className="text-xs text-slate-500">Loading alerts...</div> : null}
            {!loading && !events.length ? (
              <div className="rounded border border-white/10 bg-slate-900/70 px-3 py-4 text-xs text-slate-500">
                No alerts yet.
              </div>
            ) : null}
            {events.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => readAlert(event.id)}
                className="w-full rounded border border-white/10 bg-slate-900/70 p-2 text-left hover:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${severityClasses(event.severity)}`}>
                    {event.severity}
                  </span>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    {!event.read ? <span className="h-2 w-2 rounded-full bg-red-400" /> : null}
                    <span>{timeAgo(event.createdAt)}</span>
                  </div>
                </div>
                <div className="mt-2 font-medium text-slate-100">
                  {event.packageName} {event.currentVersion || ""}
                </div>
                <div className="text-xs text-slate-400">
                  {event.ecosystem || "-"} · {event.alertType} · {event.status}
                </div>
                <div className="mt-1 line-clamp-2 text-xs text-slate-300">
                  {event.message}
                </div>
              </button>
            ))}
          </div>

          <div className="mt-3 border-t border-white/10 pt-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Alert email</div>
            <div className="mt-1 text-xs text-slate-500">Project owner registered email is always included.</div>
            <form onSubmit={addRecipient} className="mt-2 flex gap-2">
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="security@example.com"
                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
              />
              <button className="rounded bg-white px-2 py-1 text-xs font-semibold text-slate-900 hover:bg-slate-200">
                Add recipient
              </button>
            </form>

            <div className="mt-2 max-h-24 space-y-1 overflow-y-auto">
              {recipients.map((recipient) => (
                <div key={recipient.id} className="flex items-center justify-between gap-2 rounded border border-white/10 bg-slate-900/60 px-2 py-1">
                  <span className="truncate text-xs text-slate-300">{recipient.email}</span>
                  <button
                    type="button"
                    title="Delete recipient"
                    onClick={() => removeRecipient(recipient.id)}
                    className="rounded p-1 text-slate-400 hover:bg-red-950/60 hover:text-red-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {!recipients.length ? <div className="text-xs text-slate-500">No extra recipients configured.</div> : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
