const nodemailer = require('nodemailer');

let transporter = null;
const sentInTests = [];

function isConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
  return transporter;
}

async function sendMail({ to, subject, text, html }) {
  if (process.env.NODE_ENV === 'test') {
    sentInTests.push({ to, subject, text });
    return { test: true };
  }
  if (!isConfigured()) {
    console.warn(`SMTP haijawekwa: barua kwa ${to} ("${subject}") haijatumwa.`);
    return { skipped: true };
  }
  return getTransporter().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    html,
  });
}

async function sendPasswordResetCode({ to, name, code, ttlMinutes }) {
  const greeting = name ? `Habari ${name},` : 'Habari,';
  const text = [
    greeting,
    '',
    `Code yako ya kubadili password ya AmkaTuombe TV ni: ${code}`,
    `Code hii itaisha baada ya dakika ${ttlMinutes}.`,
    '',
    'Kama hukuomba kubadili password, puuza ujumbe huu.',
  ].join('\n');
  return sendMail({ to, subject: 'Code ya kubadili password - AmkaTuombe TV', text });
}

module.exports = {
  isConfigured,
  sendMail,
  sendPasswordResetCode,
  _sentInTests: sentInTests,
};
