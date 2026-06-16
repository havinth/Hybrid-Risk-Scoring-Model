import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  CheckCircle2,
  ChevronRight,
  Eye,
  Laptop,
  Lock,
  Mail,
  Palette,
  Save,
  Settings as SettingsIcon,
  Shield,
  User
} from "lucide-react";
import AppShell from "../components/AppShell";
import { api } from "../api";
import { useAuth } from "../auth";

const sections = [
  { id: "profile", label: "Profile", icon: User },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "security", label: "Security", icon: Lock },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "preferences", label: "Preferences", icon: SettingsIcon }
];

const themeClasses = ["theme-carbon-red", "theme-midnight", "theme-teal", "theme-purple", "theme-graphite", "theme-amber"];

const themes = [
  {
    id: "carbon-red",
    name: "Carbon Red Defense",
    description: "Graphite cybersecurity theme with red defense accents.",
    swatches: ["#080B0F", "#DC2626", "#F43F5E"]
  },
  {
    id: "midnight",
    name: "Midnight Blue",
    description: "Default deep navy cybersecurity workspace.",
    swatches: ["#080B0F", "#2563eb", "#22d3ee"]
  },
  {
    id: "teal",
    name: "Teal Cyber Defense",
    description: "Teal-focused controls for operations teams.",
    swatches: ["#062321", "#14b8a6", "#67e8f9"]
  },
  {
    id: "purple",
    name: "Purple Intelligence",
    description: "Threat intelligence palette with violet accents.",
    swatches: ["#140c2e", "#7c3aed", "#c084fc"]
  },
  {
    id: "graphite",
    name: "Graphite Blue",
    description: "Neutral graphite base with blue emphasis.",
    swatches: ["#111827", "#334155", "#38bdf8"]
  },
  {
    id: "amber",
    name: "Amber Risk",
    description: "Risk review theme with amber signals.",
    swatches: ["#1f1306", "#f59e0b", "#38bdf8"]
  }
];

const defaultNotifications = {
  emailAlerts: true,
  bellAlerts: true,
  severity: "p1p2",
  dailySummary: false,
  slaReminder: true
};

const defaultPreferences = {
  defaultProjectId: "",
  liveMonitoring: true,
  refreshInterval: "10",
  tableRows: "25"
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function initials(value) {
  const text = String(value || "User").trim();
  const parts = text.split(/\s+/).filter(Boolean);
  return (parts.length ? parts.slice(0, 2).map((part) => part[0]).join("") : "U").toUpperCase();
}

function applyTheme(themeId) {
  document.documentElement.classList.remove(...themeClasses);
  document.documentElement.classList.add(`theme-${themeId}`);
  localStorage.setItem("hybridRiskTheme", themeId);
}

export default function Settings() {
  const { user, token } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [activeSection, setActiveSection] = useState("profile");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(false);

  const storedProfile = useMemo(() => readJson("hybridRiskProfile", {}), []);
  const [profile, setProfile] = useState({
    name: storedProfile.name || user?.name || "",
    email: storedProfile.email || user?.email || "",
    role: storedProfile.role || user?.role || "Security Team"
  });
  const [notifications, setNotifications] = useState(() => readJson("hybridRiskNotificationSettings", defaultNotifications));
  const [preferences, setPreferences] = useState(() => readJson("hybridRiskPlatformPreferences", defaultPreferences));
  const [theme, setTheme] = useState(() => localStorage.getItem("hybridRiskTheme") || "carbon-red");

  const loadProjects = useCallback(async () => {
    if (!token) return;
    setLoadingProjects(true);
    try {
      const response = await api.get("/api/projects");
      const nextProjects = response.data.projects || [];
      setProjects(nextProjects);
      const preferredId = Number(preferences.defaultProjectId);
      setSelectedId((current) => current || (Number.isFinite(preferredId) && preferredId ? preferredId : nextProjects[0]?.id || null));
    } catch (requestError) {
      setError(requestError?.response?.data?.error || "Could not load projects");
    } finally {
      setLoadingProjects(false);
    }
  }, [preferences.defaultProjectId, token]);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  useEffect(() => {
    if (!user) return;
    setProfile((current) => ({
      name: current.name || user.name || "",
      email: current.email || user.email || "",
      role: current.role || user.role || "Security Team"
    }));
  }, [user]);

  function flash(text) {
    setError("");
    setMessage(text);
    window.setTimeout(() => setMessage(""), 2600);
  }

  function saveProfile() {
    // TODO: Replace localStorage with a backend profile settings endpoint when available.
    localStorage.setItem("hybridRiskProfile", JSON.stringify(profile));
    flash("Profile settings saved.");
  }

  function saveNotifications() {
    // TODO: Replace localStorage with a backend user notification preferences endpoint when available.
    localStorage.setItem("hybridRiskNotificationSettings", JSON.stringify(notifications));
    flash("Notification preferences saved.");
  }

  function savePreferences() {
    // TODO: Replace localStorage with a backend platform preferences endpoint when available.
    localStorage.setItem("hybridRiskPlatformPreferences", JSON.stringify(preferences));
    flash("Platform preferences saved.");
  }

  function selectTheme(themeId) {
    setTheme(themeId);
    applyTheme(themeId);
    flash("Appearance preference saved.");
  }

  const displayName = profile.name || user?.name || "Account User";
  const displayEmail = profile.email || user?.email || "Email not available";
  const displayRole = profile.role || user?.role || "Security Team";

  return (
    <AppShell projects={projects} selectedId={selectedId} onProjectChange={setSelectedId} hideSidebar>
      <div className="mx-auto w-full max-w-[1500px] space-y-5">
        <section className="rounded-xl border border-red-400/10 bg-gradient-to-br from-[#241116] via-[#151E29] to-[#080B0F] p-6 shadow-[0_18px_48px_rgba(0,0,0,0.18)]">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <div className="grid h-11 w-11 place-items-center rounded-xl border border-red-400/40 bg-red-400/10 text-red-200">
                  <SettingsIcon className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-3xl font-semibold tracking-tight text-white">User Settings</h1>
                  <p className="mt-1 text-sm text-slate-300">Manage your account, alerts, appearance, and platform preferences.</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3">
              <div className="grid h-11 w-11 place-items-center rounded-full bg-red-700 text-sm font-semibold text-white">
                {initials(displayName || displayEmail)}
              </div>
              <div>
                <div className="font-semibold text-white">{displayName}</div>
                <div className="text-xs text-slate-400">{displayRole}</div>
              </div>
            </div>
          </div>
        </section>

        {message ? <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">{message}</div> : null}
        {error ? <div className="rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200">{error}</div> : null}

        <section className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <nav className="rounded-xl border border-white/10 bg-[#111820] p-3 shadow-[0_18px_48px_rgba(0,0,0,0.14)]">
            {sections.map((section) => {
              const Icon = section.icon;
              const active = activeSection === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setActiveSection(section.id)}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-3 text-left text-sm font-semibold transition ${
                    active ? "border border-red-500/40 bg-red-600/25 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    {section.label}
                  </span>
                  <ChevronRight className={`h-4 w-4 ${active ? "text-red-300" : "text-slate-600"}`} />
                </button>
              );
            })}
          </nav>

          <div className="rounded-xl border border-white/10 bg-[#111820] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.14)]">
            {activeSection === "profile" ? (
              <ProfileSection profile={profile} setProfile={setProfile} emailReadonly={Boolean(user?.email)} onSave={saveProfile} />
            ) : null}
            {activeSection === "notifications" ? (
              <NotificationsSection settings={notifications} setSettings={setNotifications} onSave={saveNotifications} />
            ) : null}
            {activeSection === "security" ? (
              <SecuritySection email={displayEmail} />
            ) : null}
            {activeSection === "appearance" ? (
              <AppearanceSection theme={theme} onSelect={selectTheme} />
            ) : null}
            {activeSection === "preferences" ? (
              <PreferencesSection
                projects={projects}
                loadingProjects={loadingProjects}
                preferences={preferences}
                setPreferences={setPreferences}
                onSave={savePreferences}
              />
            ) : null}
          </div>
        </section>
      </div>
    </AppShell>
  );
}

function SectionHeading({ icon: Icon, title, description }) {
  return (
    <div className="mb-5 flex items-start gap-3 border-b border-white/10 pb-5">
      <div className="grid h-10 w-10 place-items-center rounded-xl border border-red-400/20 bg-red-400/10 text-red-200">
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <h2 className="text-xl font-semibold text-white">{title}</h2>
        <p className="mt-1 text-sm text-slate-400">{description}</p>
      </div>
    </div>
  );
}

function TextField({ label, value, onChange, readOnly, type = "text", placeholder }) {
  return (
    <label className="block text-sm font-medium text-slate-300">
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        readOnly={readOnly}
        placeholder={placeholder}
        className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-slate-950/50 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-red-500/70 read-only:cursor-not-allowed read-only:text-slate-400"
      />
    </label>
  );
}

function ProfileSection({ profile, setProfile, emailReadonly, onSave }) {
  return (
    <div>
      <SectionHeading icon={User} title="Profile" description="Manage the display information used across the platform." />
      <div className="grid gap-4 md:grid-cols-2">
        <TextField label="Full Name" value={profile.name} onChange={(name) => setProfile((current) => ({ ...current, name }))} placeholder="Your name" />
        <TextField label="Email Address" value={profile.email} onChange={(email) => setProfile((current) => ({ ...current, email }))} readOnly={emailReadonly} placeholder="name@company.com" />
        <TextField label="Team / Role" value={profile.role} onChange={(role) => setProfile((current) => ({ ...current, role }))} placeholder="Security Team" />
      </div>
      <div className="mt-6 flex justify-end">
        <button type="button" onClick={onSave} className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500">
          <Save className="h-4 w-4" />
          Save Profile
        </button>
      </div>
    </div>
  );
}

function Toggle({ label, description, checked, onChange }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-left hover:bg-white/[0.05]">
      <span>
        <span className="block text-sm font-semibold text-white">{label}</span>
        <span className="mt-1 block text-xs text-slate-400">{description}</span>
      </span>
      <span className={`flex h-6 w-11 items-center rounded-full p-1 transition ${checked ? "bg-emerald-500" : "bg-slate-700"}`}>
        <span className={`h-4 w-4 rounded-full bg-white transition ${checked ? "translate-x-5" : "translate-x-0"}`} />
      </span>
    </button>
  );
}

function NotificationsSection({ settings, setSettings, onSave }) {
  return (
    <div>
      <SectionHeading icon={Bell} title="Notifications" description="Control alert delivery and vulnerability severity preferences." />
      <div className="grid gap-3 md:grid-cols-2">
        <Toggle label="Email alerts" description="Send security alerts by email when enabled." checked={settings.emailAlerts} onChange={(emailAlerts) => setSettings((current) => ({ ...current, emailAlerts }))} />
        <Toggle label="Bell alerts" description="Show alerts in the platform notification bell." checked={settings.bellAlerts} onChange={(bellAlerts) => setSettings((current) => ({ ...current, bellAlerts }))} />
        <Toggle label="Daily summary" description="Prepare a daily digest of security activity." checked={settings.dailySummary} onChange={(dailySummary) => setSettings((current) => ({ ...current, dailySummary }))} />
        <Toggle label="Remediation SLA reminder" description="Highlight tasks approaching SLA due dates." checked={settings.slaReminder} onChange={(slaReminder) => setSettings((current) => ({ ...current, slaReminder }))} />
      </div>
      <label className="mt-4 block text-sm font-medium text-slate-300">
        Alert severity
        <select value={settings.severity} onChange={(event) => setSettings((current) => ({ ...current, severity: event.target.value }))} className="theme-select mt-2 h-11 w-full px-3 text-sm md:w-80">
          <option value="p1">P1 only</option>
          <option value="p1p2">P1 and P2</option>
          <option value="all">All vulnerabilities</option>
        </select>
      </label>
      <div className="mt-6 flex justify-end">
        <button type="button" onClick={onSave} className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500">
          <Save className="h-4 w-4" />
          Save Notifications
        </button>
      </div>
    </div>
  );
}

function SecuritySection({ email }) {
  return (
    <div>
      <SectionHeading icon={Lock} title="Security" description="Review session state and password management readiness." />
      <div className="grid gap-4 xl:grid-cols-[1fr_0.9fr]">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="mb-4 flex items-center gap-2 text-base font-semibold text-white">
            <Shield className="h-5 w-5 text-red-300" />
            Change Password
          </div>
          <div className="grid gap-4">
            <TextField label="Current Password" value="" readOnly type="password" placeholder="Password update API is not available yet" />
            <TextField label="New Password" value="" readOnly type="password" placeholder="Password update API is not available yet" />
            <TextField label="Confirm Password" value="" readOnly type="password" placeholder="Password update API is not available yet" />
          </div>
          <button type="button" disabled className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-slate-700 px-4 text-sm font-semibold text-slate-400 opacity-70">
            <Lock className="h-4 w-4" />
            Update Password
          </button>
          <p className="mt-3 text-xs text-amber-200">Password update requires backend support.</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="mb-4 text-base font-semibold text-white">Account Security</div>
          <div className="space-y-3 text-sm">
            <InfoRow icon={Mail} label="Account email" value={email} />
            <InfoRow icon={CheckCircle2} label="Session status" value="Active" valueClassName="text-emerald-300" />
            <InfoRow icon={Eye} label="Last login" value="Not available" />
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value, valueClassName = "text-slate-200" }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950/30 px-3 py-3">
      <Icon className="h-4 w-4 text-red-300" />
      <div className="min-w-0">
        <div className="text-xs text-slate-500">{label}</div>
        <div className={`truncate text-sm font-medium ${valueClassName}`}>{value}</div>
      </div>
    </div>
  );
}

function AppearanceSection({ theme, onSelect }) {
  return (
    <div>
      <SectionHeading icon={Palette} title="Appearance" description="Choose a saved theme profile for this browser." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {themes.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`rounded-xl border p-4 text-left transition hover:bg-white/[0.05] ${
              theme === item.id ? "border-red-400/60 bg-red-500/10" : "border-white/10 bg-white/[0.03]"
            }`}
          >
            <div className="flex items-center gap-2">
              {item.swatches.map((color) => <span key={color} className="h-5 w-5 rounded-full border border-white/20" style={{ backgroundColor: color }} />)}
            </div>
            <div className="mt-4 font-semibold text-white">{item.name}</div>
            <div className="mt-1 text-sm text-slate-400">{item.description}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

function PreferencesSection({ projects, loadingProjects, preferences, setPreferences, onSave }) {
  return (
    <div>
      <SectionHeading icon={Laptop} title="Preferences" description="Set project defaults, monitoring cadence, and table density." />
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm font-medium text-slate-300">
          Default project
          <select
            value={preferences.defaultProjectId}
            onChange={(event) => setPreferences((current) => ({ ...current, defaultProjectId: event.target.value }))}
            className="theme-select mt-2 h-11 w-full px-3 text-sm"
          >
            <option value="">{loadingProjects ? "Loading projects..." : "No default project"}</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-300">
          Dashboard refresh interval
          <select value={preferences.refreshInterval} onChange={(event) => setPreferences((current) => ({ ...current, refreshInterval: event.target.value }))} className="theme-select mt-2 h-11 w-full px-3 text-sm">
            <option value="5">5 seconds</option>
            <option value="10">10 seconds</option>
            <option value="30">30 seconds</option>
            <option value="60">60 seconds</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-300">
          Default table rows
          <select value={preferences.tableRows} onChange={(event) => setPreferences((current) => ({ ...current, tableRows: event.target.value }))} className="theme-select mt-2 h-11 w-full px-3 text-sm">
            <option value="10">10</option>
            <option value="25">25</option>
            <option value="50">50</option>
          </select>
        </label>
        <Toggle label="Live monitoring" description="Keep live monitoring badges and polling behavior enabled." checked={preferences.liveMonitoring} onChange={(liveMonitoring) => setPreferences((current) => ({ ...current, liveMonitoring }))} />
      </div>
      <div className="mt-6 flex justify-end">
        <button type="button" onClick={onSave} className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500">
          <Save className="h-4 w-4" />
          Save Preferences
        </button>
      </div>
    </div>
  );
}
