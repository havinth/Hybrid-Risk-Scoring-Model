import express from "express";
import { z } from "zod";
import { requireAuth, requireProjectAccess } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { isIntakeValidationError, processIntakeScan } from "../services/intakeScanService.js";

const router = express.Router({ mergeParams: true });

const packageJsonContentSchema = z.object({
  dependencies: z.record(z.string()).optional(),
  devDependencies: z.record(z.string()).optional(),
  optionalDependencies: z.record(z.string()).optional(),
  peerDependencies: z.record(z.string()).optional()
}).passthrough().refine(
  (content) =>
    Boolean(
      content.dependencies ||
      content.devDependencies ||
      content.optionalDependencies ||
      content.peerDependencies
    ),
  { message: "content must include at least one package.json dependency section" }
);

const packageJsonIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("package_json"),
  content: packageJsonContentSchema
});

const requirementsTxtIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("requirements_txt"),
  content: z.string().min(1, "content is required")
});

const cycloneDxJsonIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("cyclonedx_json"),
  content: z.object({
    components: z.array(z.unknown()).optional()
  }).passthrough()
});

const osvJsonIntakeScanSchema = z.object({
  sourceApp: z.string().trim().min(1, "sourceApp is required").max(100),
  inputType: z.literal("osv_json"),
  content: z.object({
    affected: z.array(z.unknown()).optional(),
    id: z.string().optional(),
    aliases: z.array(z.string()).optional(),
    summary: z.string().optional(),
    details: z.string().optional()
  }).passthrough()
});

const intakeScanSchema = z.discriminatedUnion("inputType", [
  packageJsonIntakeScanSchema,
  requirementsTxtIntakeScanSchema,
  cycloneDxJsonIntakeScanSchema,
  osvJsonIntakeScanSchema
]);

router.post("/", requireAuth(), requireProjectAccess, validateBody(intakeScanSchema), async (req, res) => {
  const projectId = parseInt(req.params.id, 10);
  const { sourceApp, inputType, content } = req.validated;

  try {
    const result = await processIntakeScan({
      projectId,
      sourceApp,
      inputType,
      content,
      triggeredBy: "user"
    });

    return res.status(201).json(result);
  } catch (error) {
    if (isIntakeValidationError(error)) {
      return res.status(400).json({ error: error.message });
    }

    console.error(`[intake-scan] Failed to scan ${inputType} for project ${projectId}: ${error.message}`);
    return res.status(502).json({ error: "Intake scan failed" });
  }
});

export default router;
