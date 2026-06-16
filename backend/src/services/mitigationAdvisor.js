import { config } from "../config.js";
import { generateAIResponse } from "./aiProvider.js";
import { buildRemediationIntelligence } from "./remediationIntelligence.js";

const MITIGATION_SCHEMA_KEYS = [
  "executiveSummary",
  "businessImpact",
  "recommendedAction",
  "fixRecommendation",
  "upgradeOrReplacementPath",
  "testingPlan",
  "deploymentPlan",
  "rollbackPlan",
  "compensatingControls",
  "verificationSteps",
  "slaJustification",
  "riskAcceptanceGuidance",
  "ownerRecommendation",
  "confidence"
];

const SYSTEM_PROMPT = [
  "You are a defensive enterprise vulnerability remediation advisor for a software supply chain risk platform.",
  "You must generate business-specific remediation guidance using the provided project context, vulnerability evidence, hybrid risk score, organisation profile, SLA policy, and fix intelligence.",
  "Do not give generic advice.",
  "Do not provide exploit payloads, attack steps, bypass methods, malware instructions, SQL injection payloads, XSS payloads, credential abuse, or offensive guidance.",
  "Only provide defensive remediation, patching, testing, deployment, rollback, monitoring, compensating controls, and risk acceptance guidance.",
  "If a verified fixed version exists, recommend it.",
  "If no verified fixed version exists, generate a practical fallback remediation path using latest stable upgrade, replacement, isolation, monitoring, and risk acceptance.",
  "Always explain why the recommendation fits the business context."
].join(" ");

function asArray(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (!value) return [];
  return [String(value)];
}

function contextValue(context, path, fallback = "unknown") {
  return path.split(".").reduce((value, key) => value?.[key], context) ?? fallback;
}

function buildFallbackJson(context, intelligence) {
  const projectName = contextValue(context, "project.name", "this project");
  const packageName = contextValue(context, "dependency.packageName", "the dependency");
  const currentVersion = contextValue(context, "dependency.currentVersion", "unknown");
  const ecosystem = contextValue(context, "dependency.ecosystem", "unknown");
  const riskLevel = contextValue(context, "risk.riskLevel", "tracked");
  const priority = contextValue(context, "risk.priority", "P3");
  const slaDays = contextValue(context, "risk.slaDays", 90);
  const businessCriticality = contextValue(context, "project.businessCriticality", "Medium");
  const exposureLevel = contextValue(context, "project.exposureLevel", "Unknown");
  const owner = contextValue(context, "risk.owner", "Unassigned");

  return {
    executiveSummary: `${projectName} has ${packageName}@${currentVersion} in the ${ecosystem} ecosystem rated ${riskLevel} (${priority}) with a ${slaDays}-day SLA.`,
    businessImpact: `${projectName} is treated as ${businessCriticality} criticality with exposure level ${exposureLevel}; remediation should reduce dependency risk without interrupting normal release controls.`,
    recommendedAction: intelligence.recommendedFix,
    fixRecommendation: intelligence.recommendedFix,
    upgradeOrReplacementPath: [
      intelligence.remediationPath,
      intelligence.fixVersion
        ? `Prioritise version ${intelligence.fixVersion} because the fix source is ${intelligence.fixSource}.`
        : "If no verified fix is available, test the latest stable version, consider replacement, isolate affected features, and document temporary acceptance."
    ],
    testingPlan: intelligence.verificationSteps,
    deploymentPlan: intelligence.rolloutPlan,
    rollbackPlan: intelligence.rollbackPlan,
    compensatingControls: intelligence.compensatingControls,
    verificationSteps: intelligence.verificationSteps,
    slaJustification: `${priority} ${riskLevel} risk for ${packageName} fits a ${slaDays}-day remediation SLA based on the current hybrid risk score.`,
    riskAcceptanceGuidance: "If remediation cannot complete before SLA expiry, record owner, business reason, approval, expiry date, compensating controls, and review cadence.",
    ownerRecommendation: owner === "Unassigned"
      ? "Assign this task to the application owner or dependency maintainer responsible for the affected service."
      : `Keep ${owner} as the remediation owner and require status updates until verification passes.`,
    confidence: intelligence.fixConfidence || "Low"
  };
}

function formatStructuredMitigation(json) {
  if (!json || typeof json !== "object") return "";

  const sections = [
    ["Executive summary", json.executiveSummary],
    ["Business impact", json.businessImpact],
    ["Recommended action", json.recommendedAction],
    ["Fix recommendation", json.fixRecommendation],
    ["Upgrade or replacement path", asArray(json.upgradeOrReplacementPath)],
    ["Testing plan", asArray(json.testingPlan)],
    ["Deployment plan", asArray(json.deploymentPlan)],
    ["Rollback plan", asArray(json.rollbackPlan)],
    ["Compensating controls", asArray(json.compensatingControls)],
    ["Verification steps", asArray(json.verificationSteps)],
    ["SLA justification", json.slaJustification],
    ["Risk acceptance guidance", json.riskAcceptanceGuidance],
    ["Owner recommendation", json.ownerRecommendation],
    ["Confidence", json.confidence]
  ];

  return sections
    .map(([label, value]) => {
      if (Array.isArray(value)) {
        if (!value.length) return "";
        return `${label}:\n${value.map((item) => `- ${item}`).join("\n")}`;
      }
      return value ? `${label}: ${value}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

function buildUserPrompt(context) {
  return [
    "Here is the remediation context as JSON:",
    JSON.stringify(context, null, 2),
    "",
    "Generate an enterprise remediation strategy for this exact project and dependency.",
    "",
    "Return JSON only:",
    JSON.stringify({
      executiveSummary: "string",
      businessImpact: "string",
      recommendedAction: "string",
      fixRecommendation: "string",
      upgradeOrReplacementPath: ["string"],
      testingPlan: ["string"],
      deploymentPlan: ["string"],
      rollbackPlan: ["string"],
      compensatingControls: ["string"],
      verificationSteps: ["string"],
      slaJustification: "string",
      riskAcceptanceGuidance: "string",
      ownerRecommendation: "string",
      confidence: "High | Medium | Low"
    }, null, 2)
  ].join("\n");
}

export async function generateMitigationStrategy(task, aiContext) {
  const intelligence = await buildRemediationIntelligence(task);
  const context = {
    ...aiContext,
    fixIntelligence: {
      recommendedFix: intelligence.recommendedFix,
      fixVersion: intelligence.fixVersion,
      fixSource: intelligence.fixSource,
      fixConfidence: intelligence.fixConfidence,
      remediationPath: intelligence.remediationPath,
      verificationSteps: intelligence.verificationSteps,
      rolloutPlan: intelligence.rolloutPlan,
      rollbackPlan: intelligence.rollbackPlan,
      compensatingControls: intelligence.compensatingControls,
      references: intelligence.references
    }
  };
  const fallbackJson = buildFallbackJson(context, intelligence);

  if (!config.aiRemediationEnabled) {
    return {
      ...intelligence,
      aiProvider: "local-fallback",
      structured: fallbackJson,
      strategy: formatStructuredMitigation(fallbackJson) || intelligence.strategy
    };
  }

  const ai = await generateAIResponse({
    systemPrompt: `${SYSTEM_PROMPT} Return valid JSON only with these keys: ${MITIGATION_SCHEMA_KEYS.join(", ")}.`,
    userPrompt: buildUserPrompt(context),
    jsonMode: true,
    fallbackJson,
    fallbackText: formatStructuredMitigation(fallbackJson) || intelligence.strategy
  });

  const structured = ai.json;
  const strategy = structured
    ? formatStructuredMitigation(structured)
    : (ai.text || formatStructuredMitigation(fallbackJson) || intelligence.strategy);

  return {
    ...intelligence,
    aiProvider: ai.provider,
    structured: structured || fallbackJson,
    strategy,
    verificationSteps: structured?.verificationSteps || intelligence.verificationSteps,
    rolloutPlan: structured?.deploymentPlan || intelligence.rolloutPlan,
    rollbackPlan: structured?.rollbackPlan || intelligence.rollbackPlan,
    compensatingControls: structured?.compensatingControls || intelligence.compensatingControls
  };
}
