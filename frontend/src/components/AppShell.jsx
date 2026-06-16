import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Gauge,
  LayoutDashboard,
  LogOut,
  Settings,
  Shield,
  ShieldQuestion
} from "lucide-react";
import { useAuth } from "../auth";
import AlertBell from "./AlertBell";

const navItems = [
  { label: "Dashboard", to: "/app", icon: LayoutDashboard, exact: true },
  { label: "Remediation Center", to: "/app/remediation", icon: ClipboardList },
  { label: "Threat Intel", to: "/app/threat-intelligence", icon: ShieldQuestion },
  { label: "Agents", to: "/app/agents", icon: Briefcase },
  { label: "Scan History", to: "/app/scan-history", icon: Gauge }
];

export default function AppShell({ projects = [], selectedId, onProjectChange, hideSidebar = false, children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);
  const selectedProject = projects.find((project) => project.id === selectedId) || null;

  function isActive(item) {
    if (item.exact) return location.pathname === item.to;
    return location.pathname.startsWith(item.to);
  }

  function handleProjectChange(event) {
    const nextId = Number(event.target.value);
    if (Number.isFinite(nextId)) onProjectChange?.(nextId);
  }

  function handleLogout() {
    logout();
    setAccountMenuOpen(false);
    navigate("/");
  }

  useEffect(() => {
    function handlePointerDown(event) {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    }

    function handleEscape(event) {
      if (event.key === "Escape") setAccountMenuOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#080B0F] text-slate-100">
      {!hideSidebar ? (
        <aside
          className={`fixed inset-y-0 left-0 z-30 hidden border-r border-white/10 bg-[#080B0F] shadow-[12px_0_40px_rgba(0,0,0,0.22)] transition-[width] duration-200 xl:flex xl:flex-col ${
            sidebarCollapsed ? "w-[84px]" : "w-[292px]"
          }`}
        >
        <div className={`flex h-20 items-center border-b border-white/10 ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-8"}`}>
          <div className="grid h-10 w-10 place-items-center rounded-lg border border-red-400/60 bg-red-400/10 text-red-200">
            <Shield className="h-6 w-6" />
          </div>
          {!sidebarCollapsed ? (
            <div>
              <div className="max-w-[190px] text-base font-semibold leading-tight text-white">
                Hybrid Risk Scoring Framework
              </div>
            </div>
          ) : null}
        </div>

        {!sidebarCollapsed ? (
          <div className="px-5 py-6">
            <div className="mb-2 px-3 text-[11px] font-medium uppercase tracking-wide text-slate-500">Product</div>
            <div className="relative">
              <select
                value={selectedId || ""}
                onChange={handleProjectChange}
                className="theme-select h-11 w-full px-4 text-sm font-medium"
              >
                {projects.length ? (
                  projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)
                ) : (
                  <option value="">No project</option>
                )}
              </select>
            </div>
          </div>
        ) : (
          <div className="px-4 py-6">
            <button
              type="button"
              title={selectedProject ? `Project: ${selectedProject.name}` : "Project"}
              className="grid h-11 w-full place-items-center rounded-lg border border-white/10 bg-[#151E29] text-slate-300"
            >
              <Shield className="h-5 w-5" />
            </button>
          </div>
        )}

        <nav className={`flex-1 space-y-1 ${sidebarCollapsed ? "px-3" : "px-4"}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={`${item.label}-${item.to}`}
                to={item.to}
                title={sidebarCollapsed ? item.label : undefined}
                className={`flex h-11 items-center rounded-md text-sm font-medium transition ${
                  active
                    ? "border border-red-500/40 bg-red-600/30 text-white shadow-[inset_3px_0_0_rgba(239,68,68,0.9)]"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                } ${sidebarCollapsed ? "justify-center px-0" : "gap-4 px-4"}`}
              >
                <Icon className="h-5 w-5" />
                {!sidebarCollapsed ? item.label : null}
              </Link>
            );
          })}
        </nav>
        <div className={sidebarCollapsed ? "p-3" : "p-5"}>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((current) => !current)}
            className={`flex h-12 w-full items-center rounded-lg border border-white/10 bg-white/[0.02] text-sm text-slate-300 hover:bg-white/5 ${
              sidebarCollapsed ? "justify-center" : "gap-4 px-4"
            }`}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
            {!sidebarCollapsed ? "Collapse" : null}
          </button>
          {!sidebarCollapsed ? <div className="mt-4 text-xs text-slate-500">Project-scoped risk monitoring</div> : null}
        </div>
        </aside>
      ) : null}

      <div className={`min-h-screen transition-[padding] duration-200 ${hideSidebar ? "" : sidebarCollapsed ? "xl:pl-[84px]" : "xl:pl-[292px]"}`}>
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-white/10 bg-[#080B0F]/95 px-4 backdrop-blur md:px-8">
          <Link
            to="/app"
            className="flex min-w-0 items-center gap-3 rounded-lg pr-3 transition hover:bg-white/5"
            title="Go to dashboard"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-red-400/60 bg-red-400/10 text-red-200">
              <Shield className="h-6 w-6" />
            </span>
            <span className="hidden min-w-0 sm:block">
              <span className="block truncate text-sm font-semibold text-white">Hybrid Risk Scoring Framework</span>
              <span className="block truncate text-xs text-slate-400">
                {selectedProject ? selectedProject.name : "Dashboard"}
              </span>
            </span>
          </Link>
          <div className="ml-auto flex items-center gap-5">
            <div className="relative">
              <AlertBell />
            </div>
            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((current) => !current)}
                className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/5"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                title="Account menu"
              >
                <div className="grid h-9 w-9 place-items-center rounded-full bg-red-700 text-sm font-semibold text-white">
                  {(user?.name || user?.email || "TH").slice(0, 2).toUpperCase()}
                </div>
                <div className="hidden md:block">
                  <div className="text-sm font-semibold text-white">{user?.name || "Thashinthan H."}</div>
                  <div className="text-xs text-slate-400">Security Team</div>
                </div>
                <ChevronRight className={`h-4 w-4 text-slate-400 transition-transform ${accountMenuOpen ? "rotate-90" : ""}`} />
              </button>

              {accountMenuOpen ? (
                <div className="absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-xl border border-white/10 bg-[#151E29] py-2 shadow-2xl shadow-black/40" role="menu">
                  <Link
                    to="/app/settings"
                    onClick={() => setAccountMenuOpen(false)}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/5 hover:text-white"
                    role="menuitem"
                  >
                    <Settings className="h-4 w-4 text-red-300" />
                    Settings
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-red-200 transition hover:bg-red-500/10 hover:text-red-100"
                    role="menuitem"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="w-full px-4 py-6 md:px-8 xl:px-10">
          {children}
        </main>
      </div>
    </div>
  );
}
