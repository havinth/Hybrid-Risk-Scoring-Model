import express from "express";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { scanPackageJsonForProject } from "../services/incomingScanner.js";

const router = express.Router({ mergeParams: true });

function getPackageJsonFromBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (body.packageJson && typeof body.packageJson === "object" && !Array.isArray(body.packageJson)) {
    return body.packageJson;
  }
  return body;
}

router.post("/scan-package-json", requireAuth(), requireProjectAccess, async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  const packageJson = getPackageJsonFromBody(req.body);

  if (!packageJson) {
    return res.status(400).json({ error: "Request body must be a package.json object" });
  }

  try {
    const result = await scanPackageJsonForProject(projectId, packageJson);
    return res.status(201).json(result);
  } catch (error) {
    if (
      error.message.includes("package.json") ||
      error.message.includes("dependency sections")
    ) {
      return res.status(400).json({ error: error.message });
    }

    console.error(`[scanner] Failed to scan package.json for project ${projectId}: ${error.message}`);
    return res.status(502).json({ error: "Package scan failed" });
  }
});

export default router;
