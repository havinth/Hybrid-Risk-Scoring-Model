import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";

import authRoutes from "./routes/auth.js";
import projectsRoutes from "./routes/projects.js";
import dependenciesRoutes from "./routes/dependencies.js";
import orgProfileRoutes from "./routes/orgProfile.js";
import scoringRoutes from "./routes/scoring.js";
import assistantRoutes from "./routes/assistant.js";
import scannerRoutes from "./routes/scanner.js";
import intakeScanRoutes from "./routes/intakeScan.js";
import scanEventsRoutes from "./routes/scanEvents.js";
import scanReportsRoutes from "./routes/scanReports.js";
import remediationRoutes from "./routes/remediation.js";
import threatIntelligenceRoutes from "./routes/threatIntelligence.js";
import alertsRoutes from "./routes/alerts.js";
import agentsRoutes from "./routes/agents.js";
import agentApiRoutes from "./routes/agentApi.js";
import { startIncomingScanner } from "./services/incomingScanner.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: config.corsOrigin, credentials: false }));
app.use(express.json({ limit: "2mb" }));
app.use(morgan("tiny"));

app.use(rateLimit({
  windowMs: 60 * 1000,
  limit: 200,
  standardHeaders: true,
  legacyHeaders: false
}));

app.get("/health", (req, res) => res.json({ ok: true }));

app.use("/api/auth", authRoutes);
app.use("/api/agent", agentApiRoutes);
app.use("/api/projects", projectsRoutes);

// nested project routes
app.use("/api/projects/:id/dependencies", dependenciesRoutes);
app.use("/api/projects/:id/org-profile", orgProfileRoutes);
app.use("/api/projects/:id/score", scoringRoutes);
app.use("/api/projects/:id/assistant", assistantRoutes);
app.use("/api/projects/:id/scanner", scannerRoutes);
app.use("/api/projects/:id/intake-scan", intakeScanRoutes);
app.use("/api/projects/:id/scan-events", scanEventsRoutes);
app.use("/api/projects/:id/scans", scanReportsRoutes);
app.use("/api/projects/:id/remediation", remediationRoutes);
app.use("/api/projects/:id/threat-intelligence", threatIntelligenceRoutes);
app.use("/api/projects/:id/alerts", alertsRoutes);
app.use("/api/projects/:id/agents", agentsRoutes);


// basic 404
app.use((req, res) => res.status(404).json({ error: "Not found" }));

// error handler
app.use((err, req, res, next) => {
  console.error(err);
  return res.status(500).json({ error: "Server error" });
});

app.listen(config.port, () => {
  console.log(`Backend listening on port ${config.port}`);
  if (config.autoScanEnabled) {
    startIncomingScanner().catch((error) => {
      console.error(`[incoming-scanner] Failed to start: ${error.message}`);
    });
  } else {
    console.log("[incoming-scanner] Disabled. Set AUTO_SCAN_ENABLED=true to enable automatic package scanning.");
  }
});
