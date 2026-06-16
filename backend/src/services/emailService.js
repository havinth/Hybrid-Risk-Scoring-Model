import nodemailer from "nodemailer";
import { config } from "../config.js";

function smtpReady() {
  return Boolean(config.smtpHost && config.smtpPort && config.mailFrom);
}

export function getEmailStatus() {
  return {
    alertsEnabled: config.alertsEnabled,
    configured: smtpReady(),
    host: config.smtpHost || null,
    port: config.smtpPort || null,
    secure: config.smtpSecure,
    hasUser: Boolean(config.smtpUser),
    from: config.mailFrom,
    mode: config.smtpHost === "mailpit" ? "mailpit" : smtpReady() ? "smtp" : "missing"
  };
}

function createTransporter() {
  const auth = config.smtpUser || config.smtpPass
    ? { user: config.smtpUser, pass: config.smtpPass }
    : undefined;

  return nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth
  });
}

export async function sendEmail({ to, subject, text, html }) {
  if (!config.alertsEnabled) {
    return { status: "disabled", sent: false, error: null };
  }

  if (!smtpReady()) {
    return { status: "failed", sent: false, error: "SMTP configuration is incomplete" };
  }

  try {
    const transporter = createTransporter();
    await transporter.sendMail({
      from: config.mailFrom,
      to,
      subject,
      text,
      html
    });

    return { status: "sent", sent: true, error: null };
  } catch (error) {
    return { status: "failed", sent: false, error: error.message || "Email send failed" };
  }
}
