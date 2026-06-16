import dotenv from "dotenv";
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || "8080", 10),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET || "dev_secret_change_me",
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  nodeEnv: process.env.NODE_ENV || "development",
  autoScanEnabled: process.env.AUTO_SCAN_ENABLED === "true",
  autoScanProjectId: process.env.AUTO_SCAN_PROJECT_ID || "",
  autoScanIntervalSeconds: parseInt(process.env.AUTO_SCAN_INTERVAL_SECONDS || "30", 10),
  aiProvider: process.env.AI_PROVIDER || "openai",
  openaiApiKey: process.env.OPENAI_API_KEY || "",
  openaiModel: process.env.OPENAI_MODEL || "gpt-5.5",
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
  ollamaModel: process.env.OLLAMA_MODEL || "llama3.1",
  aiRemediationEnabled: process.env.AI_REMEDIATION_ENABLED !== "false",
  alertsEnabled: process.env.ALERTS_ENABLED !== "false",
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: parseInt(process.env.SMTP_PORT || "587", 10),
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  mailFrom: process.env.MAIL_FROM || "Hybrid Risk Platform <alerts@hybridrisk.local>",
  appBaseUrl: process.env.APP_BASE_URL || "http://localhost:5173",
};
