// Drop-in replacement: same sendEmail({ to, subject, html }) signature, never throws.
//  1) Recipient: if `to` is a member's login email and that member has a contactEmail, the mail goes to the contactEmail.
//  2) Delivery:  uses Resend (HTTPS - works on Railway) when RESEND_API_KEY is set,
//                otherwise falls back to the original Truehost SMTP (EMAIL_HOST / EMAIL_USER / EMAIL_PASS ...).
const https = require('https');
const nodemailer = require('nodemailer');

// ── SMTP fallback (your original setup) ─────────────────────────────────
const transporter = nodemailer.createTransport({
  host:   process.env.EMAIL_HOST || 'mail.yourdomain.co.ke',
  port:   Number(process.env.EMAIL_PORT) || 465,
  secure: process.env.EMAIL_SECURE === 'true',
  auth:   { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  tls:    { rejectUnauthorized: false },
});

// ── Resend ──────────────────────────────────────────────────────────────
const resendSend = ({ from, to, subject, html }) => new Promise((resolve, reject) => {
  const body = JSON.stringify({ from, to: [to], subject, html });
  const req = https.request({
    hostname: 'api.resend.com', path: '/emails', method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
  }, (res) => {
    let data = '';
    res.on('data', (c) => { data += c; });
    res.on('end', () => (res.statusCode < 300 ? resolve(data) : reject(new Error(`Resend ${res.statusCode}: ${data}`))));
  });
  req.on('error', reject);
  req.setTimeout(10000, () => req.destroy(new Error('Resend timeout')));
  req.write(body); req.end();
});

// ── Recipient: login email -> member's contact email (if one is saved) ──
const resolveRecipient = async (to) => {
  try {
    const sequelize = require('../config/database');
    const [rows] = await sequelize.query(
      `SELECT m."contactEmail" AS "contactEmail"
         FROM members m JOIN users u ON u.id = m."userId"
        WHERE LOWER(u.email) = LOWER(:to) LIMIT 1`,
      { replacements: { to } }
    );
    const c = rows && rows[0] && rows[0].contactEmail;
    if (c && String(c).trim()) return String(c).trim();
    // Accounts without a member record (e.g. admins): optional Railway variable
    //   EMAIL_ALIASES={"cliff.ochino@swara-shg.com":"cliffochino@gmail.com"}
    try {
      const map = JSON.parse(process.env.EMAIL_ALIASES || '{}');
      const key = Object.keys(map).find((k) => k.toLowerCase() === String(to).toLowerCase());
      if (key && map[key]) return map[key];
    } catch (_) { /* bad JSON: ignore */ }
    return to;
  } catch (e) {
    console.error('[EMAIL] contact lookup failed, using login email:', e.message);
    return to;
  }
};

// ── Deliver one message through Resend (or SMTP fallback) ──────────────
const deliver = async (target, subject, html) => {
  const name = process.env.EMAIL_FROM_NAME || 'Swara SHG';
  if (process.env.RESEND_API_KEY) {
    const fromAddr = process.env.MAIL_FROM_ADDRESS || 'notifications@swara-shg.com';
    await resendSend({ from: `${name} <${fromAddr}>`, to: target, subject, html });
  } else {
    await transporter.sendMail({ from: `"${name}" <${process.env.EMAIL_USER}>`, to: target, subject, html });
  }
};

// ── The Office receives a copy of EVERY email the system sends ─────────
// Office address: OFFICE_EMAIL variable, otherwise the contact email of the member "The Office".
let officeCache = { value: undefined, at: 0 };
const getOfficeEmail = async () => {
  if (process.env.OFFICE_EMAIL) return process.env.OFFICE_EMAIL.trim();
  if (officeCache.value !== undefined && Date.now() - officeCache.at < 10 * 60 * 1000) return officeCache.value;
  try {
    const sequelize = require('../config/database');
    const [rows] = await sequelize.query(
      `SELECT "contactEmail" FROM members WHERE "firstName" = 'The' AND "lastName" = 'Office' LIMIT 1`
    );
    const v = rows && rows[0] && rows[0].contactEmail ? String(rows[0].contactEmail).trim() : null;
    officeCache = { value: v, at: Date.now() };
    return v;
  } catch (e) { return null; }
};

// Admin alerts are identical for every admin, so the Office would get one copy per admin; send each once.
const recentOffice = new Map();
const seenRecently = (key) => {
  const now = Date.now();
  for (const [k, t] of recentOffice) if (now - t > 120000) recentOffice.delete(k);
  if (recentOffice.has(key)) return true;
  recentOffice.set(key, now);
  return false;
};

// Adds a small "copy of an email sent to ..." strip at the top of the Office's copy
const officeCopyHtml = (html, sentTo) => {
  const strip = `<div style="background:#fef3c7;color:#92400e;font-family:Arial,sans-serif;font-size:12px;
    padding:8px 14px;text-align:center">Office copy &mdash; this email was sent to <strong>${String(sentTo)
      .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</strong></div>`;
  return /<body[^>]*>/i.test(html) ? html.replace(/(<body[^>]*>)/i, `$1${strip}`) : strip + html;
};

const sendEmail = async ({ to, subject, html }) => {
  try {
    if (!to) return;
    const target = await resolveRecipient(to);
    await deliver(target, subject, html);

    // Copy to The Office (never fails the original send)
    try {
      const office = await getOfficeEmail();
      if (office && office.toLowerCase() !== String(target).toLowerCase()
          && !seenRecently(`${subject}|${html.length}|${html.slice(0, 600)}|${html.slice(-300)}`)) {
        await deliver(office, subject, officeCopyHtml(html, target));
      }
    } catch (e) { console.error('[EMAIL] Office copy failed:', e.message); }
  } catch (err) {
    // Never throw — email failure must NOT break the main API response
    console.error(`[EMAIL] Failed → ${to}:`, err.message);
  }
};

module.exports = { sendEmail };