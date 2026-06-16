import express from "express";
import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const configPath = path.join(__dirname, "config.json");
const app = express();
const port = Number.parseInt(process.env.PORT || "7788", 10);

let heartbeatTimer = null;
let scanTimer = null;
let currentConfig = null;
let status = {
  connectionStatus: "Not configured",
  lastHeartbeatAt: null,
  lastScanAt: null,
  lastScanSubmittedAt: null,
  lastScanSkippedAt: null,
  lastFileHash: null,
  lastScanReason: null,
  lastScanResult: null,
  errorMessage: null,
  supportedFile: null,
  supportedFiles: [],
  logs: []
};

app.use(express.json({ limit: "2mb" }));

function addLog(message) {
  const entry = { at: new Date().toISOString(), message };
  status.logs = [entry, ...status.logs].slice(0, 50);
}

function maskToken(token) {
  if (!token) return "";
  if (!token.startsWith("risk_agent_")) return "********";
  return `${token.slice(0, 16)}********`;
}

function publicConfig(config) {
  if (!config) {
    return {
      riskApiBase: "http://localhost:8080",
      agentToken: "",
      sourceApp: "DVNA",
      machineName: os.hostname(),
      watchFolder: "",
      scanIntervalSeconds: 60,
      skipUnchangedScheduledScans: false,
      lastFilePath: null,
      lastFileHash: null,
      lastSubmittedAt: null,
      lastScanFiles: {},
      tokenMasked: ""
    };
  }

  return {
    ...config,
    agentToken: "",
    tokenMasked: maskToken(config.agentToken)
  };
}

function normaliseConfig(input) {
  const riskApiBase = String(input?.riskApiBase || "http://localhost:8080").trim().replace(/\/+$/, "");
  const agentToken = String(input?.agentToken || currentConfig?.agentToken || "").trim();
  const sourceApp = String(input?.sourceApp || "DVNA").trim();
  const machineName = String(input?.machineName || os.hostname()).trim();
  const watchFolder = String(input?.watchFolder || "").trim();
  const scanIntervalSeconds = Math.max(10, Number.parseInt(input?.scanIntervalSeconds || "60", 10) || 60);
  const skipUnchangedScheduledScans = input?.skipUnchangedScheduledScans === true;
  const lastFilePath = input?.lastFilePath || currentConfig?.lastFilePath || null;
  const lastFileHash = input?.lastFileHash || currentConfig?.lastFileHash || null;
  const lastSubmittedAt = input?.lastSubmittedAt || currentConfig?.lastSubmittedAt || null;
  const lastScanFiles = {
    ...(currentConfig?.lastScanFiles || {}),
    ...(input?.lastScanFiles && typeof input.lastScanFiles === "object" ? input.lastScanFiles : {})
  };

  if (lastFilePath && lastFileHash && !lastScanFiles[lastFilePath]) {
    lastScanFiles[lastFilePath] = {
      hash: lastFileHash,
      submittedAt: lastSubmittedAt
    };
  }

  return {
    riskApiBase,
    agentToken,
    sourceApp,
    machineName,
    watchFolder,
    scanIntervalSeconds,
    skipUnchangedScheduledScans,
    lastFilePath,
    lastFileHash,
    lastSubmittedAt,
    lastScanFiles
  };
}

async function readConfig() {
  try {
    const text = await fs.readFile(configPath, "utf8");
    return normaliseConfig(JSON.parse(text));
  } catch {
    return null;
  }
}

async function writeConfig(config) {
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

function authHeaders(config) {
  return {
    Authorization: `Bearer ${config.agentToken}`,
    "Content-Type": "application/json"
  };
}

function assertConfigured(config) {
  if (!config) throw new Error("Agent is not configured");
  if (!config.agentToken.startsWith("risk_agent_")) throw new Error("Agent token must start with risk_agent_");
  if (!config.watchFolder) throw new Error("Watch Folder is required");
}

async function sendHeartbeat() {
  assertConfigured(currentConfig);

  const response = await fetch(`${currentConfig.riskApiBase}/api/agent/heartbeat`, {
    method: "POST",
    headers: authHeaders(currentConfig),
    body: JSON.stringify({
      machineName: currentConfig.machineName,
      sourceApp: currentConfig.sourceApp
    })
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || `Heartbeat failed with ${response.status}`);
  }

  status.connectionStatus = "Connected";
  status.lastHeartbeatAt = new Date().toISOString();
  status.errorMessage = null;
  addLog("Heartbeat accepted by platform");
  return body;
}

const dependencyCandidates = [
  { fileName: "package.json", inputType: "package_json", parse: "json" },
  { fileName: "package-lock.json", inputType: "cyclonedx_json", parse: "package_lock_json" },
  { fileName: "npm-shrinkwrap.json", inputType: "cyclonedx_json", parse: "package_lock_json" },
  { fileName: "requirements.txt", inputType: "requirements_txt", parse: "text" },
  { fileName: "bom.json", inputType: "cyclonedx_json", parse: "json" },
  { fileName: "cyclonedx.json", inputType: "cyclonedx_json", parse: "json" },
  { fileName: "osv.json", inputType: "osv_json", parse: "json" },
  { fileName: "advisory.json", inputType: "osv_json", parse: "json" },
  { fileName: "ghsa.json", inputType: "osv_json", parse: "json" }
];
const dependencyCandidateByName = new Map(dependencyCandidates.map((candidate) => [candidate.fileName.toLowerCase(), candidate]));
const ignoredScanDirs = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  "coverage"
]);

async function findDependencyFiles(folder) {
  const root = path.resolve(folder);
  const files = [];

  async function detectJsonCandidate(fullPath) {
    try {
      const text = await fs.readFile(fullPath, "utf8");
      const parsed = JSON.parse(text.replace(/^\uFEFF/, "").trim());
      if (isOsvAdvisoryJson(parsed)) {
        return { inputType: "osv_json", parse: "json" };
      }
    } catch {
      // Unknown JSON files are ignored unless they are one of the explicit supported filenames.
    }

    return null;
  }

  async function walk(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        if (ignoredScanDirs.has(entry.name.toLowerCase())) continue;
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;

      const lowerName = entry.name.toLowerCase();
      const candidate = dependencyCandidateByName.get(lowerName) ||
        (lowerName.endsWith(".json") ? await detectJsonCandidate(fullPath) : null);
      if (!candidate) continue;

      const relativePath = path.relative(root, fullPath);
      files.push({
        ...candidate,
        fullPath,
        fileName: relativePath || candidate.fileName
      });
    }
  }

  await walk(root);
  return files;
}

function encodePurlName(name) {
  return String(name || "")
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function packageLockToCycloneDx(packageLock) {
  const components = [];
  const seen = new Set();

  function addComponent(name, version) {
    const cleanName = String(name || "").trim();
    const cleanVersion = String(version || "").trim();
    if (!cleanName || !cleanVersion) return;

    const key = `${cleanName}\0${cleanVersion}`;
    if (seen.has(key)) return;
    seen.add(key);
    components.push({
      type: "library",
      name: cleanName,
      version: cleanVersion,
      purl: `pkg:npm/${encodePurlName(cleanName)}@${encodeURIComponent(cleanVersion)}`
    });
  }

  if (packageLock?.packages && typeof packageLock.packages === "object") {
    for (const [packagePath, metadata] of Object.entries(packageLock.packages)) {
      if (!packagePath || !metadata || typeof metadata !== "object") continue;
      const marker = "node_modules/";
      const markerIndex = packagePath.lastIndexOf(marker);
      const name = markerIndex >= 0 ? packagePath.slice(markerIndex + marker.length) : metadata.name;
      addComponent(name, metadata.version);
    }
  }

  if (packageLock?.dependencies && typeof packageLock.dependencies === "object") {
    for (const [name, metadata] of Object.entries(packageLock.dependencies)) {
      if (!metadata || typeof metadata !== "object") continue;
      addComponent(name, metadata.version);
    }
  }

  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    components
  };
}

function isOsvAdvisoryJson(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Array.isArray(value.affected) &&
    (
      value.id ||
      value.schema_version ||
      value.summary ||
      value.details ||
      value.aliases
    )
  );
}

async function readDependencyContent(file) {
  const text = await fs.readFile(file.fullPath, "utf8");
  const contentHash = crypto.createHash("sha256").update(text).digest("hex");
  const jsonText = text.replace(/^\uFEFF/, "").trim();
  const parsedJson = file.parse === "text" ? null : JSON.parse(jsonText);
  const inputType = file.parse === "text"
    ? file.inputType
    : file.parse === "package_lock_json"
      ? file.inputType
      : isOsvAdvisoryJson(parsedJson)
        ? "osv_json"
        : file.inputType;
  const content = file.parse === "text"
    ? text
    : file.parse === "package_lock_json"
      ? packageLockToCycloneDx(parsedJson)
      : parsedJson;
  return { text, content, contentHash, inputType };
}

async function persistSubmittedHash(file, contentHash) {
  currentConfig = {
    ...currentConfig,
    lastFilePath: file.fullPath,
    lastFileHash: contentHash,
    lastSubmittedAt: new Date().toISOString(),
    lastScanFiles: {
      ...(currentConfig.lastScanFiles || {}),
      [file.fullPath]: {
        hash: contentHash,
        submittedAt: new Date().toISOString(),
        fileName: file.fileName,
        inputType: file.inputType
      }
    }
  };
  await writeConfig(currentConfig);
}

function summarizeFileResults(results) {
  const totals = results.reduce((acc, result) => ({
    scannedCount: acc.scannedCount + (Number(result.scannedCount) || 0),
    vulnerableCount: acc.vulnerableCount + (Number(result.vulnerableCount) || 0),
    safeCount: acc.safeCount + (Number(result.safeCount) || 0),
    submittedCount: acc.submittedCount + (result.submitted ? 1 : 0),
    skippedCount: acc.skippedCount + (result.skipped ? 1 : 0),
    failedCount: acc.failedCount + (result.failed ? 1 : 0)
  }), {
    scannedCount: 0,
    vulnerableCount: 0,
    safeCount: 0,
    submittedCount: 0,
    skippedCount: 0,
    failedCount: 0
  });

  return {
    ...totals,
    skipped: totals.submittedCount === 0 && totals.failedCount === 0,
    files: results
  };
}

async function runScan(options = {}) {
  assertConfigured(currentConfig);
  const manual = Boolean(options.manual);
  const skipUnchangedScheduledScans = currentConfig.skipUnchangedScheduledScans === true;

  const files = await findDependencyFiles(currentConfig.watchFolder);
  if (!files.length) {
    throw new Error("No supported dependency metadata file found. Expected package.json, package-lock.json, requirements.txt, bom.json, cyclonedx.json, osv.json, advisory.json, or ghsa.json.");
  }

  status.supportedFiles = files.map((file) => file.fileName);
  status.supportedFile = status.supportedFiles.join(", ");

  const results = [];

  for (const file of files) {
    try {
      const { content, contentHash, inputType } = await readDependencyContent(file);
      const submitFile = { ...file, inputType };
      const previous = currentConfig.lastScanFiles?.[file.fullPath];
      const unchanged = previous?.hash === contentHash || (
        currentConfig.lastFilePath === file.fullPath && currentConfig.lastFileHash === contentHash
      );
      const contentHashShort = contentHash.slice(0, 12);

      status.lastFileHash = contentHashShort;

      if (!manual && skipUnchangedScheduledScans && unchanged) {
        results.push({
          skipped: true,
          submitted: false,
          inputType,
          fileName: file.fileName,
          contentHash: contentHashShort,
          reason: "No dependency changes detected. Scan skipped."
        });
        addLog(`No dependency changes detected in ${file.fileName}. Scan skipped.`);
        continue;
      }

      const response = await fetch(`${currentConfig.riskApiBase}/api/agent/intake-scan`, {
        method: "POST",
        headers: authHeaders(currentConfig),
        body: JSON.stringify({
          sourceApp: currentConfig.sourceApp,
          inputType,
          contentHash,
          triggeredBy: manual ? "manual" : skipUnchangedScheduledScans ? "scheduled" : "agent",
          content
        })
      });

      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || `Scan failed with ${response.status}`);
      }

      await persistSubmittedHash(submitFile, contentHash);
      const fileResult = {
        skipped: Boolean(body.skipped),
        submitted: !body.skipped,
        inputType,
        fileName: file.fileName,
        contentHash: contentHashShort,
        scannedCount: body.scannedCount,
        vulnerableCount: body.vulnerableCount,
        safeCount: body.safeCount,
        scanEventId: body.scanEventId,
        alertStatus: body.alertStatus,
        scoringStatus: body.scoringStatus
      };
      results.push(fileResult);

      if (body.skipped) {
        addLog(`Backend skipped duplicate scan from ${file.fileName}: ${body.reason || "Duplicate scan content received recently"}`);
      } else {
        addLog(`Scan submitted from ${file.fileName}: scanned=${body.scannedCount}, vulnerable=${body.vulnerableCount}, safe=${body.safeCount}`);
      }
    } catch (error) {
      results.push({
        failed: true,
        skipped: false,
        submitted: false,
        inputType: file.inputType,
        fileName: file.fileName,
        error: error.message
      });
      addLog(`Scan failed for ${file.fileName}: ${error.message}`);
    }
  }

  const summary = summarizeFileResults(results);
  const now = new Date().toISOString();

  if (summary.submittedCount > 0) {
    status.lastScanAt = now;
    status.lastScanSubmittedAt = now;
  }
  if (summary.skippedCount > 0 && summary.submittedCount === 0) {
    status.lastScanSkippedAt = now;
  }

  status.lastScanReason = summary.submittedCount > 0
    ? `${summary.submittedCount} file(s) submitted${summary.skippedCount ? `, ${summary.skippedCount} unchanged` : ""}${summary.failedCount ? `, ${summary.failedCount} failed` : ""}`
    : summary.failedCount
      ? `${summary.failedCount} file(s) failed`
      : "Skipped because no dependency changes detected";
  status.lastScanResult = summary;
  status.errorMessage = summary.failedCount ? `${summary.failedCount} dependency file(s) failed to scan. Check recent activity for details.` : null;

  if (summary.failedCount && !summary.submittedCount && !summary.skippedCount) {
    throw new Error(status.errorMessage);
  }

  return {
    ok: summary.failedCount === 0,
    ...summary
  };
}

function stopTimers() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (scanTimer) clearInterval(scanTimer);
  heartbeatTimer = null;
  scanTimer = null;
}

function startTimers() {
  stopTimers();
  if (!currentConfig) return;

  heartbeatTimer = setInterval(() => {
    sendHeartbeat().catch((error) => {
      status.connectionStatus = "Disconnected";
      status.errorMessage = error.message;
      addLog(`Heartbeat failed: ${error.message}`);
    });
  }, 30_000);

  scanTimer = setInterval(() => {
    runScan({ manual: false }).catch((error) => {
      status.errorMessage = error.message;
      addLog(`Scan failed: ${error.message}`);
    });
  }, currentConfig.scanIntervalSeconds * 1000);
}

async function loadAndStart() {
  currentConfig = await readConfig();
  if (!currentConfig) return;

  status.connectionStatus = "Configured";
  addLog("Loaded saved configuration");
  startTimers();

  sendHeartbeat().catch((error) => {
    status.connectionStatus = "Disconnected";
    status.errorMessage = error.message;
    addLog(`Startup heartbeat failed: ${error.message}`);
  });

  runScan({ manual: false }).catch((error) => {
    status.errorMessage = error.message;
    addLog(`Startup scan failed: ${error.message}`);
  });
}

function pageHtml() {
  const profileName = os.userInfo?.().username || currentConfig?.machineName || os.hostname();
  const displayName = profileName.toLowerCase() === "havin" ? "Havin Admin" : profileName;
  const initials = displayName === "Havin Admin" ? "HA" : profileName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "HA";
  const safeDisplayName = escapeHtml(displayName);
  const safeInitials = escapeHtml(initials);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Hybrid Risk Local Agent</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #080B0F;
      --panel: #111820;
      --panel-2: #151E29;
      --border: rgba(148, 163, 184, 0.18);
      --text: #e5eef9;
      --muted: #8fa6c1;
      --primary: #DC2626;
      --accent: #F43F5E;
      --green: #22c55e;
      --amber: #f59e0b;
      --red: #ef4444;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--text);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background:
        radial-gradient(circle at 12% 0%, rgba(239, 68, 68, 0.16), transparent 28rem),
        radial-gradient(circle at 88% 10%, rgba(244, 63, 94, 0.12), transparent 30rem),
        linear-gradient(135deg, #080B0F 0%, #080B0F 48%, #0B1118 100%);
    }
    button, input { font: inherit; }
    button { cursor: pointer; }
    .page {
      width: min(1240px, calc(100% - 32px));
      margin: 24px auto;
      border: 1px solid var(--border);
      border-radius: 26px;
      background: linear-gradient(145deg, rgba(17, 24, 32, 0.96), rgba(8, 11, 15, 0.94));
      box-shadow: 0 28px 80px rgba(0, 0, 0, 0.38), 0 0 70px rgba(239, 68, 68, 0.10);
      overflow: hidden;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      padding: 24px 28px;
      border-bottom: 1px solid var(--border);
      background: linear-gradient(90deg, rgba(21, 30, 41, 0.94), rgba(8, 11, 15, 0.78));
    }
    .brand { display: flex; align-items: center; gap: 14px; min-width: 280px; }
    .logo {
      width: 48px;
      height: 48px;
      display: grid;
      place-items: center;
      border: 1px solid rgba(239, 68, 68, 0.38);
      border-radius: 16px;
      background: linear-gradient(145deg, rgba(220, 38, 38, 0.18), rgba(244, 63, 94, 0.14));
      color: var(--primary);
      box-shadow: inset 0 0 28px rgba(239, 68, 68, 0.10), 0 0 26px rgba(239, 68, 68, 0.12);
      flex: 0 0 auto;
    }
    .logo svg, .icon svg, .bell svg, .chevron svg, .copy-button svg, .eye-button svg { display: block; }
    h1, h2, h3, p { margin: 0; }
    h1 { font-size: 22px; line-height: 1.2; letter-spacing: 0; }
    .subtitle { margin-top: 5px; color: var(--muted); font-size: 13px; line-height: 1.45; max-width: 620px; }
    .top-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; justify-content: flex-end; }
    .connection-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding: 0 12px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: rgba(21, 30, 41, 0.82);
      color: var(--text);
      font-size: 13px;
      white-space: nowrap;
    }
    .dot { width: 8px; height: 8px; border-radius: 999px; background: var(--amber); box-shadow: 0 0 12px currentColor; color: var(--amber); flex: 0 0 auto; }
    .dot.connected { background: var(--green); color: var(--green); }
    .dot.disconnected { background: var(--red); color: var(--red); }
    .bell, .chevron, .copy-button, .eye-button {
      display: inline-grid;
      place-items: center;
      width: 36px;
      height: 36px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: rgba(21, 30, 41, 0.82);
      color: var(--muted);
    }
    .profile { display: flex; align-items: center; gap: 10px; }
    .avatar {
      width: 38px;
      height: 38px;
      display: grid;
      place-items: center;
      border: 1px solid rgba(239, 68, 68, 0.34);
      border-radius: 999px;
      background: linear-gradient(145deg, rgba(220, 38, 38, 0.24), rgba(244, 63, 94, 0.18));
      color: var(--text);
      font-size: 13px;
      font-weight: 800;
    }
    .profile-name { font-size: 13px; font-weight: 700; color: var(--text); }
    .profile-role { margin-top: 2px; font-size: 11px; color: var(--muted); }
    .content { padding: 24px; }
    .layout {
      display: grid;
      grid-template-columns: minmax(340px, 0.88fr) minmax(0, 1.12fr);
      gap: 20px;
      align-items: start;
    }
    .stack { display: grid; gap: 20px; }
    .card {
      border: 1px solid var(--border);
      border-radius: 22px;
      background: linear-gradient(155deg, rgba(21, 30, 41, 0.88), rgba(11, 17, 24, 0.92));
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.04), 0 18px 48px rgba(0,0,0,0.18);
      overflow: hidden;
    }
    .card-header { padding: 20px 20px 0; }
    .card-title-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    h2 { font-size: 18px; line-height: 1.25; letter-spacing: 0; }
    .card-subtitle { margin-top: 5px; color: var(--muted); font-size: 13px; }
    .card-body { padding: 18px 20px 20px; }
    .field { margin-top: 14px; }
    .field:first-child { margin-top: 0; }
    label { display: flex; align-items: center; gap: 8px; color: #b9c9dd; font-size: 12px; font-weight: 700; }
    .icon { color: var(--primary); opacity: 0.9; }
    .input-wrap { position: relative; margin-top: 8px; }
    input {
      width: 100%;
      min-height: 44px;
      border: 1px solid rgba(143, 166, 193, 0.22);
      border-radius: 12px;
      background: rgba(2, 8, 23, 0.62);
      color: var(--text);
      outline: none;
      padding: 11px 13px;
      font-size: 14px;
      transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
    }
    input::placeholder { color: rgba(143, 166, 193, 0.58); }
    input:focus {
      border-color: rgba(239, 68, 68, 0.58);
      box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.10);
      background: rgba(2, 8, 23, 0.82);
    }
    .token-input { padding-right: 50px; }
    .eye-button { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 34px; height: 32px; border-radius: 10px; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 20px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 42px;
      border-radius: 12px;
      padding: 0 14px;
      border: 1px solid transparent;
      font-weight: 800;
      color: var(--text);
      transition: transform 120ms ease, border-color 120ms ease, background 120ms ease;
    }
    .btn:active { transform: translateY(1px); }
    .primary {
      background: linear-gradient(135deg, var(--primary), #EF4444);
      color: #ffffff;
      box-shadow: 0 14px 30px rgba(220, 38, 38, 0.18);
    }
    .secondary { border-color: rgba(239, 68, 68, 0.34); background: rgba(220, 38, 38, 0.10); color: #fecaca; }
    .tertiary { border-color: rgba(244, 63, 94, 0.38); background: rgba(244, 63, 94, 0.12); color: #fee2e2; }
    .warning {
      display: flex;
      gap: 10px;
      margin-top: 18px;
      border: 1px solid rgba(245, 158, 11, 0.34);
      border-radius: 14px;
      background: rgba(245, 158, 11, 0.09);
      padding: 12px;
      color: #fde68a;
      font-size: 12px;
      line-height: 1.45;
    }
    .status-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .metric {
      min-height: 118px;
      border: 1px solid rgba(148, 163, 184, 0.14);
      border-radius: 16px;
      background: linear-gradient(160deg, rgba(2, 8, 23, 0.46), rgba(21, 30, 41, 0.62));
      padding: 14px;
    }
    .metric-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      color: var(--muted);
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
    }
    .metric-value {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 12px;
      color: var(--text);
      font-size: 17px;
      font-weight: 800;
      overflow-wrap: anywhere;
    }
    .metric-subtext { margin-top: 6px; color: var(--muted); font-size: 12px; line-height: 1.35; overflow-wrap: anywhere; }
    .status-badge {
      display: inline-flex;
      align-items: center;
      min-height: 24px;
      padding: 0 9px;
      border: 1px solid rgba(143, 166, 193, 0.24);
      border-radius: 999px;
      color: var(--muted);
      font-size: 11px;
      font-weight: 800;
    }
    .status-badge.submitted { border-color: rgba(34, 197, 94, 0.34); color: #bbf7d0; background: rgba(34, 197, 94, 0.1); }
    .status-badge.skipped { border-color: rgba(245, 158, 11, 0.38); color: #fde68a; background: rgba(245, 158, 11, 0.1); }
    .status-badge.failed { border-color: rgba(239, 68, 68, 0.38); color: #fecaca; background: rgba(239, 68, 68, 0.1); }
    .result-card { grid-column: 1 / -1; min-height: 0; }
    details {
      margin-top: 12px;
      border: 1px solid rgba(143, 166, 193, 0.16);
      border-radius: 12px;
      background: rgba(2, 8, 23, 0.35);
      padding: 10px 12px;
    }
    summary { color: var(--muted); font-size: 12px; cursor: pointer; }
    pre {
      max-height: 180px;
      overflow: auto;
      margin: 10px 0 0;
      color: #cbd5e1;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 12px;
      line-height: 1.45;
    }
    .error-strip {
      display: none;
      margin: 0 20px 20px;
      border: 1px solid rgba(239, 68, 68, 0.34);
      border-radius: 14px;
      background: rgba(127, 29, 29, 0.18);
      color: #fecaca;
      padding: 12px;
      font-size: 13px;
    }
    .logs {
      max-height: 360px;
      overflow: auto;
      display: grid;
      gap: 10px;
      padding-right: 4px;
    }
    .log {
      display: grid;
      grid-template-columns: 14px minmax(82px, auto) minmax(0, 1fr);
      gap: 10px;
      align-items: start;
      border: 1px solid rgba(239, 68, 68, 0.14);
      border-radius: 14px;
      background: rgba(2, 8, 23, 0.34);
      padding: 11px 12px;
      color: #cbd5e1;
      font-size: 13px;
      line-height: 1.35;
    }
    .log-dot { width: 8px; height: 8px; margin-top: 5px; border-radius: 999px; background: var(--primary); box-shadow: 0 0 14px rgba(239, 68, 68, 0.42); }
    .log-time { color: var(--muted); font-size: 12px; white-space: nowrap; }
    .log-message { overflow-wrap: anywhere; }
    .log-actions { margin-top: 14px; }
    .hidden-log { display: none; }
    .empty { color: var(--muted); font-size: 13px; }
    @media (max-width: 920px) {
      .page { width: min(100% - 20px, 760px); margin: 10px auto; border-radius: 20px; }
      .topbar { align-items: flex-start; flex-direction: column; padding: 20px; }
      .top-actions { width: 100%; justify-content: flex-start; }
      .content { padding: 16px; }
      .layout { grid-template-columns: 1fr; }
      .status-grid { grid-template-columns: 1fr; }
    }
    @media (max-width: 560px) {
      .brand { min-width: 0; }
      .profile-copy { display: none; }
      .actions { display: grid; grid-template-columns: 1fr; }
      .btn { width: 100%; }
      .log { grid-template-columns: 14px minmax(0, 1fr); }
      .log-time { grid-column: 2; }
      .log-message { grid-column: 2; }
    }
  </style>
</head>
<body>
  <main class="page">
    <header class="topbar">
      <div class="brand">
        <div class="logo" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
            <path d="M12 3l7 3v5c0 4.6-2.9 8.5-7 10-4.1-1.5-7-5.4-7-10V6l7-3z" stroke="currentColor" stroke-width="1.8" />
            <path d="M9 12l2 2 4-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <div>
          <h1>Hybrid Risk Local Agent</h1>
          <p class="subtitle">Connect dependency metadata from local software folders to the Hybrid Risk Platform.</p>
        </div>
      </div>
      <div class="top-actions">
        <div class="connection-pill" aria-live="polite"><span id="headerDot" class="dot"></span><span id="headerStatus">Agent Disconnected</span></div>
        <button class="bell" type="button" title="Notifications" aria-label="Notifications">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M13.7 21a2 2 0 0 1-3.4 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
        </button>
        <div class="profile" title="Local profile">
          <div class="avatar">${safeInitials}</div>
          <div class="profile-copy">
            <div class="profile-name">${safeDisplayName}</div>
            <div class="profile-role">Local administrator</div>
          </div>
          <button class="chevron" type="button" title="Profile menu" aria-label="Profile menu">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </header>
    <div class="content">
      <div class="layout">
      <section class="card">
        <div class="card-header">
          <h2>Agent Setup</h2>
          <p class="card-subtitle">Configure and run the local agent</p>
        </div>
        <div class="card-body">
          <div class="field">
            <label for="riskApiBase"><span class="icon">${iconSvg("link")}</span>Risk Platform API URL</label>
            <div class="input-wrap"><input id="riskApiBase" autocomplete="off" placeholder="http://localhost:8080" /></div>
          </div>
          <div class="field">
            <label for="agentToken"><span class="icon">${iconSvg("key")}</span>Agent Token</label>
            <div class="input-wrap">
              <input id="agentToken" class="token-input" type="password" autocomplete="off" placeholder="risk_agent_..." />
              <button id="tokenToggle" class="eye-button" type="button" title="Show token" aria-label="Show token" onclick="toggleToken()">${iconSvg("eye")}</button>
            </div>
          </div>
          <div class="field">
            <label for="sourceApp"><span class="icon">${iconSvg("cube")}</span>Source App Name</label>
            <div class="input-wrap"><input id="sourceApp" autocomplete="off" placeholder="DVNA" /></div>
          </div>
          <div class="field">
            <label for="machineName"><span class="icon">${iconSvg("monitor")}</span>Machine Name</label>
            <div class="input-wrap"><input id="machineName" autocomplete="off" /></div>
          </div>
          <div class="field">
            <label for="watchFolder"><span class="icon">${iconSvg("folder")}</span>Watch Folder</label>
            <div class="input-wrap"><input id="watchFolder" autocomplete="off" placeholder="C:\\Users\\havin\\Downloads\\Vulnerbel-app\\dvna\\dvna-master" /></div>
          </div>
          <div class="field">
            <label for="scanIntervalSeconds"><span class="icon">${iconSvg("clock")}</span>Scan Interval Seconds</label>
            <div class="input-wrap"><input id="scanIntervalSeconds" type="number" min="10" step="1" /></div>
          </div>
          <div class="actions">
            <button class="btn primary" type="button" onclick="saveConfig()">${iconSvg("save")}Save Config</button>
            <button class="btn secondary" type="button" onclick="testConnection()">${iconSvg("pulse")}Test Connection</button>
            <button class="btn tertiary" type="button" onclick="scanNow()">${iconSvg("scan")}Scan Now</button>
          </div>
          <div class="warning"><span>${iconSvg("alert")}</span><span>Select the source folder containing package.json. Do not use the DVNA browser URL.</span></div>
        </div>
      </section>
      <div class="stack">
        <section class="card">
          <div class="card-header">
            <h2>Agent Status</h2>
            <p class="card-subtitle">Real-time status and scan information</p>
          </div>
          <div class="card-body">
            <div class="status-grid">
              <div class="metric">
                <div class="metric-label">Connection</div>
                <div id="connectionStatus" class="metric-value"><span class="dot"></span><span>-</span></div>
                <div id="connectionSubtext" class="metric-subtext">Waiting for heartbeat</div>
              </div>
              <div class="metric">
                <div class="metric-label">Token <button class="copy-button" type="button" title="Copy masked token" aria-label="Copy masked token" onclick="copyMaskedToken()">${iconSvg("copy")}</button></div>
                <div id="tokenMasked" class="metric-value">-</div>
                <div class="metric-subtext">Masked in dashboard display</div>
              </div>
              <div class="metric">
                <div class="metric-label">Last Heartbeat</div>
                <div id="lastHeartbeatAt" class="metric-value">-</div>
                <div id="lastHeartbeatSubtext" class="metric-subtext">No heartbeat accepted yet</div>
              </div>
              <div class="metric">
                <div class="metric-label">Last Scan</div>
                <div id="lastScanAt" class="metric-value">-</div>
                <div id="lastScanSubtext" class="metric-subtext">No scan submitted yet</div>
              </div>
              <div class="metric">
                <div class="metric-label">Supported Files</div>
                <div id="supportedFile" class="metric-value">-</div>
                <div id="supportedFileSubtext" class="metric-subtext">Waiting for folder scan</div>
              </div>
              <div class="metric result-card">
                <div class="metric-label">Last Scan Result <span id="scanResultBadge" class="status-badge">Pending</span></div>
                <div id="lastScanResultTitle" class="metric-value">No scan result yet</div>
                <div id="lastScanResultSubtext" class="metric-subtext">Run Scan Now or wait for the scheduled scan.</div>
                <details id="rawResultDetails" style="display:none">
                  <summary>View raw result</summary>
                  <pre id="rawScanResult"></pre>
                </details>
              </div>
            </div>
          </div>
          <div id="errorMessage" class="error-strip"></div>
        </section>
        <section class="card">
          <div class="card-header">
            <div class="card-title-row">
              <div>
                <h2>Recent Activity</h2>
                <p class="card-subtitle">Latest agent events and activity</p>
              </div>
            </div>
          </div>
          <div class="card-body">
            <div id="logs" class="logs"></div>
            <div class="log-actions"><button id="viewLogsButton" class="btn secondary" type="button" onclick="toggleLogs()" style="display:none">View full logs</button></div>
          </div>
        </section>
      </div>
      </div>
    </div>
  </main>
  <script>
    let maskedToken = '';
    let showingAllLogs = false;
    let tokenVisible = false;

    async function request(url, options) {
      const res = await fetch(url, options);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Request failed');
      return body;
    }
    function setValue(id, value) { document.getElementById(id).value = value || ''; }
    function text(id, value) { document.getElementById(id).textContent = value || '-'; }
    function escapeHtml(value) {
      return String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    }
    function formatDate(value) {
      if (!value) return '-';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
    }
    function relativeDetail(value) {
      if (!value) return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
      if (seconds < 60) return seconds + ' seconds ago';
      const minutes = Math.round(seconds / 60);
      if (minutes < 60) return minutes + ' minutes ago';
      const hours = Math.round(minutes / 60);
      return hours + ' hours ago';
    }
    async function loadConfig() {
      const data = await request('/api/config');
      setValue('riskApiBase', data.config.riskApiBase);
      setValue('sourceApp', data.config.sourceApp);
      setValue('machineName', data.config.machineName);
      setValue('watchFolder', data.config.watchFolder);
      setValue('scanIntervalSeconds', data.config.scanIntervalSeconds);
      maskedToken = data.config.tokenMasked || '';
      text('tokenMasked', data.config.tokenMasked);
      await loadStatus();
    }
    function formConfig() {
      return {
        riskApiBase: document.getElementById('riskApiBase').value,
        agentToken: document.getElementById('agentToken').value,
        sourceApp: document.getElementById('sourceApp').value,
        machineName: document.getElementById('machineName').value,
        watchFolder: document.getElementById('watchFolder').value,
        scanIntervalSeconds: Number(document.getElementById('scanIntervalSeconds').value)
      };
    }
    async function saveConfig() {
      try {
        const data = await request('/api/config', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(formConfig()) });
        document.getElementById('agentToken').value = '';
        tokenVisible = false;
        document.getElementById('agentToken').type = 'password';
        document.getElementById('tokenToggle').title = 'Show token';
        maskedToken = data.config.tokenMasked || '';
        text('tokenMasked', data.config.tokenMasked);
        await loadStatus();
      } catch (e) { showError(e.message); }
    }
    async function testConnection() {
      try { await request('/api/test-connection', { method: 'POST' }); await loadStatus(); }
      catch (e) { showError(e.message); await loadStatus(); }
    }
    async function scanNow() {
      try { await request('/api/scan-now', { method: 'POST' }); await loadStatus(); }
      catch (e) { showError(e.message); await loadStatus(); }
    }
    function showError(message) {
      const el = document.getElementById('errorMessage');
      el.textContent = message;
      el.style.display = 'block';
    }
    function updateConnection(status) {
      const connected = status === 'Connected';
      const disconnected = status === 'Disconnected';
      const dotClass = connected ? 'dot connected' : disconnected ? 'dot disconnected' : 'dot';
      document.getElementById('headerDot').className = dotClass;
      document.getElementById('headerStatus').textContent = connected ? 'Agent Connected' : 'Agent Disconnected';
      document.getElementById('connectionStatus').innerHTML = '<span class="' + dotClass + '"></span><span>' + escapeHtml(status || 'Disconnected') + '</span>';
      document.getElementById('connectionSubtext').textContent = connected ? 'Heartbeat accepted by platform' : 'Check backend URL, token, and agent status';
    }
    function renderScanResult(s) {
      const result = s.lastScanResult;
      const badge = document.getElementById('scanResultBadge');
      badge.className = 'status-badge';
      if (!result && s.errorMessage) {
        badge.classList.add('failed');
        badge.textContent = 'Failed';
        text('lastScanResultTitle', 'Scan failed');
        text('lastScanResultSubtext', s.errorMessage);
        return;
      }
      if (!result) {
        badge.textContent = 'Pending';
        text('lastScanResultTitle', 'No scan result yet');
        text('lastScanResultSubtext', 'Run Scan Now or wait for the scheduled scan.');
        document.getElementById('rawResultDetails').style.display = 'none';
        return;
      }
      document.getElementById('rawResultDetails').style.display = 'block';
      document.getElementById('rawScanResult').textContent = JSON.stringify(result, null, 2);
      if (result.skipped) {
        badge.classList.add('skipped');
        badge.textContent = 'Skipped';
        text('lastScanResultTitle', 'No dependency changes detected');
        const skippedFiles = typeof result.skippedCount === 'number' ? result.skippedCount + ' file(s) unchanged' : '0 changes - Scan skipped';
        text('lastScanResultSubtext', skippedFiles);
        return;
      }
      if (s.errorMessage) {
        badge.classList.add('failed');
        badge.textContent = 'Failed';
        text('lastScanResultTitle', 'Scan failed');
        text('lastScanResultSubtext', s.errorMessage);
        return;
      }
      badge.classList.add('submitted');
      badge.textContent = 'Submitted';
      const submittedFiles = typeof result.submittedCount === 'number' ? result.submittedCount : null;
      text('lastScanResultTitle', submittedFiles ? submittedFiles + ' dependency file(s) scanned' : 'Scan submitted successfully');
      const parts = [
        typeof result.scannedCount === 'number' ? result.scannedCount + ' scanned' : null,
        typeof result.vulnerableCount === 'number' ? result.vulnerableCount + ' vulnerable' : null,
        typeof result.safeCount === 'number' ? result.safeCount + ' safe' : null,
        typeof result.skippedCount === 'number' && result.skippedCount ? result.skippedCount + ' unchanged file(s)' : null,
        typeof result.failedCount === 'number' && result.failedCount ? result.failedCount + ' failed file(s)' : null
      ].filter(Boolean);
      text('lastScanResultSubtext', parts.length ? parts.join(' - ') : 'Submitted to platform intake');
    }
    function renderLogs(logs) {
      const list = logs || [];
      const visible = showingAllLogs ? list : list.slice(0, 6);
      const button = document.getElementById('viewLogsButton');
      button.style.display = list.length > 6 ? 'inline-flex' : 'none';
      button.textContent = showingAllLogs ? 'Show latest 6' : 'View full logs';
      if (!visible.length) {
        document.getElementById('logs').innerHTML = '<div class="empty">No recent activity yet.</div>';
        return;
      }
      document.getElementById('logs').innerHTML = visible.map((log) => {
        const at = log && log.at ? new Date(log.at) : null;
        const time = at && !Number.isNaN(at.getTime()) ? at.toLocaleTimeString() : '';
        const message = log && log.message ? log.message : String(log || '');
        return '<div class="log"><span class="log-dot"></span><span class="log-time">' + escapeHtml(time) + '</span><span class="log-message">' + escapeHtml(message) + '</span></div>';
      }).join('');
    }
    async function loadStatus() {
      const data = await request('/api/status');
      const s = data.status;
      updateConnection(s.connectionStatus);
      text('lastHeartbeatAt', formatDate(s.lastHeartbeatAt));
      text('lastHeartbeatSubtext', relativeDetail(s.lastHeartbeatAt) || 'No heartbeat accepted yet');
      const scanTime = s.lastScanAt || s.lastScanSubmittedAt || s.lastScanSkippedAt;
      text('lastScanAt', formatDate(scanTime));
      text('lastScanSubtext', s.lastScanSkippedAt && !s.lastScanAt ? 'Last scheduled scan was skipped' : (relativeDetail(scanTime) || 'No scan submitted yet'));
      const supportedFiles = Array.isArray(s.supportedFiles) && s.supportedFiles.length ? s.supportedFiles.join(', ') : s.supportedFile;
      text('supportedFile', supportedFiles);
      text('supportedFileSubtext', s.lastFileHash ? 'Latest SHA256 ' + s.lastFileHash : 'Waiting for folder scan');
      if (maskedToken) text('tokenMasked', maskedToken);
      renderScanResult(s);
      const error = document.getElementById('errorMessage');
      if (s.errorMessage) { error.textContent = s.errorMessage; error.style.display = 'block'; }
      else { error.style.display = 'none'; }
      renderLogs(s.logs);
    }
    function toggleLogs() {
      showingAllLogs = !showingAllLogs;
      loadStatus().catch((e) => showError(e.message));
    }
    function toggleToken() {
      const input = document.getElementById('agentToken');
      tokenVisible = !tokenVisible;
      input.type = tokenVisible ? 'text' : 'password';
      document.getElementById('tokenToggle').title = tokenVisible ? 'Hide token' : 'Show token';
    }
    async function copyMaskedToken() {
      if (!maskedToken) return;
      try { await navigator.clipboard.writeText(maskedToken); }
      catch { /* Clipboard may be unavailable outside secure browser contexts. */ }
    }
    loadConfig().catch((e) => showError(e.message));
    setInterval(loadStatus, 5000);
  </script>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function iconSvg(name) {
  const icons = {
    link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.2 1.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20.1l1.1-1.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    key: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="8" cy="15" r="4" stroke="currentColor" stroke-width="1.8"/><path d="M11 12l8-8 2 2-2 2 2 2-2 2-2-2-3 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cube: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 2l8 4.5v9L12 20l-8-4.5v-9L12 2z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4.5 7L12 11.5 19.5 7M12 21v-9.5" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    monitor: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="12" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M8 20h8M12 16v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    folder: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v5l3 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    save: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 3h12l2 2v16H5V3z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 3v6h8V3M8 21v-7h8v7" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    pulse: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M3 12h4l2-6 4 12 2-6h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    scan: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M7 12h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    alert: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 3l10 18H2L12 3z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9v5M12 17h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    eye: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.8"/></svg>',
    copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="1.8"/></svg>'
  };
  return icons[name] || "";
}

app.get("/", (req, res) => res.type("html").send(pageHtml()));

app.get("/api/config", (req, res) => {
  res.json({ config: publicConfig(currentConfig) });
});

app.post("/api/config", async (req, res) => {
  try {
    const nextConfig = normaliseConfig(req.body);
    await writeConfig(nextConfig);
    currentConfig = nextConfig;
    status.connectionStatus = "Configured";
    status.errorMessage = null;
    addLog("Configuration saved");
    startTimers();
    res.json({ ok: true, config: publicConfig(currentConfig) });
  } catch (error) {
    status.errorMessage = error.message;
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/test-connection", async (req, res) => {
  try {
    const result = await sendHeartbeat();
    res.json({ ok: true, result });
  } catch (error) {
    status.connectionStatus = "Disconnected";
    status.errorMessage = error.message;
    addLog(`Test connection failed: ${error.message}`);
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/scan-now", async (req, res) => {
  try {
    const result = await runScan({ manual: true });
    res.json({ ok: true, result });
  } catch (error) {
    status.errorMessage = error.message;
    addLog(`Manual scan failed: ${error.message}`);
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/status", (req, res) => {
  res.json({ status });
});

process.on("unhandledRejection", (error) => {
  console.error("Unhandled rejection:", error);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
  process.exit(1);
});

loadAndStart().finally(() => {
  const server = app.listen(port, () => {
    console.log(`Hybrid Risk Local Agent listening on http://localhost:${port}`);
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use. Stop the existing agent or set PORT to another value.`);
    } else {
      console.error("Agent server failed to start:", error);
    }
    process.exit(1);
  });
});
