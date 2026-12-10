// Production deployment source module.
// Required production source file; kept in the deployment commit.
import "server-only";
import nodemailer from "nodemailer";

type BrevoMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
};

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const SENDER_VARS = ["BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME"] as const;
const SMTP_VARS = ["BREVO_SMTP_HOST", "BREVO_SMTP_LOGIN", "BREVO_SMTP_KEY"] as const;

// The HTTPS API is preferred: it only needs outbound port 443, which hosting
// providers never block, whereas outbound SMTP ports often are.
function usesApi() {
  return Boolean(process.env.BREVO_API_KEY);
}

export function missingBrevoConfig() {
  const required = usesApi() ? SENDER_VARS : [...SENDER_VARS, ...SMTP_VARS];
  return required.filter((name) => !process.env[name]);
}

export function isBrevoConfigured() {
  return missingBrevoConfig().length === 0;
}

function sender() {
  return {
    name: process.env.BREVO_SENDER_NAME!,
    email: process.env.BREVO_SENDER_EMAIL!,
  };
}

async function sendWithApi(message: BrevoMessage) {
  const response = await fetch(BREVO_API_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": process.env.BREVO_API_KEY!,
    },
    body: JSON.stringify({
      sender: sender(),
      to: [{ email: message.to }],
      ...(message.replyTo ? { replyTo: { email: message.replyTo } } : {}),
      subject: message.subject,
      textContent: message.text,
      ...(message.html ? { htmlContent: message.html } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Brevo API ${response.status}: ${detail.slice(0, 500)}`);
  }
}

function createTransport() {
  const port = Number(process.env.BREVO_SMTP_PORT || "587");
  return nodemailer.createTransport({
    host: process.env.BREVO_SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: {
      user: process.env.BREVO_SMTP_LOGIN,
      pass: process.env.BREVO_SMTP_KEY,
    },
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
}

async function sendWithSmtp(message: BrevoMessage) {
  const { name, email } = sender();
  await createTransport().sendMail({
    from: { name, address: email },
    to: message.to,
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
  });
}

export async function sendBrevoEmail(message: BrevoMessage) {
  const missing = missingBrevoConfig();
  if (missing.length) {
    throw new Error(`Brevo is not configured; missing ${missing.join(", ")}`);
  }

  await (usesApi() ? sendWithApi(message) : sendWithSmtp(message));
}

// Hostinger deployment source marker.
