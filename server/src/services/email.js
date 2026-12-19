import nodemailer from 'nodemailer';

function transporterFromEnvironment() {
  const host = process.env.SMTP_HOST;
  const from = process.env.EMAIL_FROM;
  if (!host || !from) return null;
  return {
    from,
    transporter: nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
      ...(process.env.SMTP_USER && process.env.SMTP_PASSWORD
        ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } }
        : {})
    })
  };
}

export async function sendNotification({ to, subject, text }) {
  const configuration = transporterFromEnvironment();
  if (!configuration) return { sent: false, reason: 'email_not_configured' };
  try {
    await configuration.transporter.sendMail({ from: configuration.from, to, subject, text });
    return { sent: true };
  } catch (error) {
    console.warn('Email notification delivery failed:', error.name || 'UnknownError');
    return { sent: false, reason: 'delivery_failed' };
  }
}

export function projectUrl(projectId) {
  const base = (process.env.APP_URL || process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
  return `${base}/projects/${projectId}`;
}
