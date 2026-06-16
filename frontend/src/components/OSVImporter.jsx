import { useState } from "react";
import { FileJson } from "lucide-react";
import { api } from "../api";

function extractFromOSV(osvJson) {
  const deps = [];

  const affected = osvJson.affected || [];

  affected.forEach((a) => {
    const pkg = a.package || {};
    const severity = osvJson.severity?.[0];

    // Extract CVSS if present
    let cvss = 0;
    if (severity?.type === "CVSS_V3") {
      const match = severity.score.match(/CVSS:3\.[01]\/.*\/([0-9.]+)$/);
      cvss = match ? Number(match[1]) : 0;
    }

    deps.push({
      name: pkg.name || "unknown",
      version: a.versions?.[0] || "unknown",
      ecosystem: pkg.ecosystem || "unknown",

      // Hybrid model fields
      cvss_score: cvss || 8.0,               // fallback
      exploit_probability: cvss >= 9 ? 0.9 : 0.5,
      exposure_days: 30,
      depth: 1,
      centrality: 0.7,
      release_recency_days: osvJson.published
        ? Math.floor(
            (Date.now() - new Date(osvJson.published)) / (1000 * 60 * 60 * 24)
          )
        : 180
    });
  });

  return deps;
}

export default function OSVImporter({ projectId, onDone }) {
  const [raw, setRaw] = useState("");
  const [error, setError] = useState("");

  async function handleImport() {
    setError("");
    try {
      const parsed = JSON.parse(raw);
      const deps = extractFromOSV(parsed);

      if (!deps.length) {
        throw new Error("No dependencies extracted");
      }

      await api.post(
        `/api/projects/${projectId}/dependencies/import`,
        { dependencies: deps }
      );

      onDone?.();
      setRaw("");
    } catch (e) {
      setError(e.message || "Invalid OSV JSON");
    }
  }

  return (
    <div className="rounded-lg border border-white/10 bg-[#111820] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.18)]">
      <div className="flex items-center gap-2">
        <FileJson className="h-4 w-4 text-red-400" />
        <div className="text-sm font-semibold text-white">Import OSV Vulnerability</div>
      </div>
      <div className="mt-1 text-xs text-slate-400">
        Paste raw OSV JSON. The system will automatically extract and normalise data.
      </div>

      {error && (
        <div className="mt-2 rounded bg-red-950 p-2 text-xs text-red-200">
          {error}
        </div>
      )}

      <textarea
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        placeholder="Paste OSV JSON here"
        className="mt-4 h-52 w-full rounded-lg border border-white/10 bg-[#080B0F] p-4 font-mono text-xs text-slate-100 placeholder:text-slate-500 transition focus:border-red-500/70 focus:outline-none"
      />

      <button
        onClick={handleImport}
        className="mt-4 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-500 active:scale-[0.98]"
      >
        Import OSV vulnerability
      </button>
    </div>
  );
}
