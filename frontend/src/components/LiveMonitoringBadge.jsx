import React from "react";
import { Activity } from "lucide-react";

export default function LiveMonitoringBadge({ label = "Live monitoring: ON", className = "" }) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200 shadow-[0_0_18px_rgba(16,185,129,0.12)] ${className}`}
    >
      <span className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-40" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-300" />
      </span>
      <Activity className="h-3.5 w-3.5 text-red-200" />
      {label}
    </span>
  );
}
