import crypto from "crypto";

const TOKEN_PREFIX = "risk_agent";

export function generateAgentToken() {
  return `${TOKEN_PREFIX}_${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashAgentToken(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function getTokenPrefix(token) {
  const parts = String(token || "").split("_");
  if (parts.length < 3) return String(token || "").slice(0, 15);
  return `${parts[0]}_${parts[1]}_${parts[2].slice(0, 4)}`;
}
