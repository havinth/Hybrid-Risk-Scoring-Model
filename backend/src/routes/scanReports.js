import express from "express";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { generateRemediationPdfReport } from "../services/pdfReportService.js";

const router = express.Router({ mergeParams: true });

function parseProjectId(req) {
  return Number.parseInt(req.params.id, 10);
}

function parseScanId(req) {
  return Number.parseInt(req.params.scanId, 10);
}

router.get("/:scanId/remediation/report/pdf", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseProjectId(req);
  const scanId = parseScanId(req);
  if (Number.isNaN(scanId)) return res.status(400).json({ error: "Invalid scan id" });

  const report = await generateRemediationPdfReport(projectId, scanId);
  if (!report || report.notFound) return res.status(404).json({ error: "Scan report data not found" });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${report.filename}"`);
  res.setHeader("Content-Length", String(report.buffer.length));
  return res.send(report.buffer);
});

export default router;
