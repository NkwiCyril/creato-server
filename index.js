require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const path    = require('path');
const { Resend } = require('resend');

const app  = express();
const PORT = process.env.PORT || 3001;

// ── JSON File Store ───────────────────────────────────────────────────────────
const DB_PATH = path.resolve(process.env.DB_PATH || path.join(__dirname, 'waitlist.json'));

function readDb() {
  if (!fs.existsSync(DB_PATH)) return { entries: [] };
  try { return JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); }
  catch { return { entries: [] }; }
}

function writeDb(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// ── Resend ────────────────────────────────────────────────────────────────────
// Lazily initialised so the server starts even before the API key is configured
let _resend = null;
function getResend() {
  if (!process.env.RESEND_API_KEY) {
    console.warn('[resend] RESEND_API_KEY not set — emails will be skipped');
    return null;
  }
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY);
  return _resend;
}

function buildEmail(firstName, type) {
  const isCreator = type === 'creator';
  const nextSteps = isCreator
    ? `
      <p style="font-size:14px;color:#888880;margin:0 0 10px;">✓ &nbsp;We'll review your profile and content style</p>
      <p style="font-size:14px;color:#888880;margin:0 0 10px;">✓ &nbsp;You'll get a WhatsApp message when your access is ready</p>
      <p style="font-size:14px;color:#888880;margin:0;">✓ &nbsp;First 100 creators get <strong style="color:#e8c84a;">0% commission</strong> on their first 3 projects</p>
    `
    : `
      <p style="font-size:14px;color:#888880;margin:0 0 10px;">✓ &nbsp;Our team will review your campaign needs</p>
      <p style="font-size:14px;color:#888880;margin:0 0 10px;">✓ &nbsp;We'll reach out to set up your first brief</p>
      <p style="font-size:14px;color:#888880;margin:0;">✓ &nbsp;Early brands get <strong style="color:#e8c84a;">1 free pilot campaign</strong></p>
    `;

  const bodyText = isCreator
    ? `You're among the first in Cameroon to get access to paid UGC opportunities — no follower minimum, no studio required. Just your phone and your personality.`
    : `You're among the first brands to access Cameroon's growing UGC creator community. We'll help you find creators who make content that feels real — because it is.`;

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
</head>
<body style="margin:0;padding:0;background:#0a0a08;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a08;padding:48px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#131310;border-radius:20px;border:1px solid rgba(255,255,255,0.07);overflow:hidden;">

        <!-- Header -->
        <tr>
          <td style="padding:36px 48px;border-bottom:1px solid rgba(255,255,255,0.07);">
            <span style="font-size:22px;font-weight:800;color:#e8c84a;letter-spacing:-0.5px;">Créato<span style="color:#f0ede4;">.</span></span>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:48px;">
            <h1 style="font-size:30px;font-weight:800;color:#f0ede4;margin:0 0 16px;letter-spacing:-1px;line-height:1.1;">
              You're on the list, ${firstName}.
            </h1>
            <p style="font-size:16px;color:#888880;line-height:1.7;margin:0 0 36px;">
              ${bodyText}
            </p>

            <!-- What's next box -->
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#1c1c18;border-radius:14px;margin-bottom:36px;">
              <tr>
                <td style="padding:28px 32px;">
                  <p style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#b89e36;font-weight:600;margin:0 0 16px;">
                    What happens next
                  </p>
                  ${nextSteps}
                </td>
              </tr>
            </table>

            <!-- Divider -->
            <table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid rgba(255,255,255,0.07);margin-bottom:28px;">
              <tr><td style="padding:0;font-size:0;">&nbsp;</td></tr>
            </table>
            <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:0;">
              <tr><td style="padding-top:28px;">
                <p style="font-size:14px;color:#888880;line-height:1.65;margin:0;">
                  Questions or ideas? Just reply to this email — our founders read every message personally.
                </p>
              </td></tr>
            </table>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding:24px 48px;border-top:1px solid rgba(255,255,255,0.07);">
            <p style="font-size:12px;color:#444440;margin:0;">© 2025 Créato. Made in Cameroon 🇨🇲</p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// ── Routes ────────────────────────────────────────────────────────────────────

// POST /api/waitlist — submit a signup
app.post('/api/waitlist', async (req, res) => {
  const { name, email, phone, type = 'creator', niche = '', city = '' } = req.body;

  if (!name?.trim() || !email?.trim() || !phone?.trim()) {
    return res.status(400).json({ error: 'Name, email, and phone number are required.' });
  }

  // Basic email format check
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const store = readDb();
  const normalEmail = email.trim().toLowerCase();

  // Duplicate check
  if (store.entries.some(e => e.email === normalEmail)) {
    return res.status(409).json({ error: 'This email is already on the waitlist.' });
  }

  // Persist
  store.entries.push({
    id:         store.entries.length + 1,
    name:       name.trim(),
    email:      normalEmail,
    phone:      phone.trim(),
    type,
    niche,
    city,
    created_at: new Date().toISOString(),
  });
  writeDb(store);

  // Confirmation email
  const firstName = name.trim().split(' ')[0];
  const mailer = getResend();
  if (mailer) {
    try {
      await mailer.emails.send({
        from:    process.env.FROM_EMAIL || 'Créato <onboarding@resend.dev>',
        to:      email.trim(),
        subject: `You're on the Créato waitlist, ${firstName}!`,
        html:    buildEmail(firstName, type),
      });
    } catch (err) {
      // Log but don't fail the request — signup is already saved
      console.error('[email error]', err.message);
    }
  }

  return res.json({ success: true });
});

// GET /api/waitlist?secret=... — view all signups (simple admin)
app.get('/api/waitlist', (req, res) => {
  if (!process.env.ADMIN_SECRET || req.query.secret !== process.env.ADMIN_SECRET) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }
  const store = readDb();
  const sorted = [...store.entries].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return res.json({ count: sorted.length, entries: sorted });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Créato API running → http://localhost:${PORT}`);
});
