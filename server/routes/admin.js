import express from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  SESSION_COOKIE, hashToken, newSessionToken, parseCookies, requireAdmin, safeEqual, verifyPassword,
} from '../auth.js';
import { STATUSES } from '../db.js';
import { validateEnquiryUpdate } from '../validation.js';

const CSV_COLUMNS = ['reference', 'created_at', 'status', 'name', 'phone', 'email', 'organization', 'service', 'message', 'notes'];

function csvCell(value) {
  let s = String(value ?? '');
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function adminRouter({ store, config, mailer }) {
  const router = express.Router();
  const auth = requireAdmin(store);

  const cookieOptions = {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: '/',
  };

  const loginLimiter = rateLimit({
    windowMs: config.rateLimit.windowMinutes * 60 * 1000,
    limit: config.rateLimit.loginPerWindow,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { ok: false, error: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
  });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/login', loginLimiter, (req, res) => {
    if (!config.admin.passwordHash) {
      return res.status(503).json({ ok: false, error: 'Admin access is not configured. Run "npm run setup" on the server.' });
    }
    const { username = '', password = '' } = req.body || {};
    const userOk = safeEqual(String(username).trim(), config.admin.username);
    const passOk = verifyPassword(String(password), config.admin.passwordHash);
    if (!userOk || !passOk) {
      return res.status(401).json({ ok: false, error: 'Incorrect username or password.' });
    }
    const token = newSessionToken();
    const expires = store.createSession(hashToken(token), config.admin.sessionHours);
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, expires });
    res.json({ ok: true, username: config.admin.username });
  });

  router.post('/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) store.deleteSession(hashToken(token));
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.json({ ok: true });
  });

  router.get('/me', auth, (req, res) => {
    res.json({ ok: true, username: config.admin.username, mailEnabled: mailer.enabled });
  });

  router.get('/stats', auth, (req, res) => {
    const counts = store.statusCounts();
    const total = Object.entries(counts).reduce((sum, [s, n]) => (s === 'spam' ? sum : sum + n), 0);
    res.json({ ok: true, counts, total });
  });

  router.get('/enquiries', auth, (req, res) => {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 25, 1), 100);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const { total, rows } = store.listEnquiries({ status, q, limit, offset: (page - 1) * limit });
    res.json({ ok: true, total, page, limit, pages: Math.max(Math.ceil(total / limit), 1), rows });
  });

  router.get('/enquiries.csv', auth, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const rows = store.exportEnquiries({ status, q });
    const csv = [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => csvCell(r[c])).join(','))].join('\r\n');
    const date = new Date().toISOString().slice(0, 10);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="enquiries-${date}.csv"`);
    res.send(`\uFEFF${csv}`);
  });

  const idParam = (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ ok: false, error: 'Invalid enquiry id.' });
      return null;
    }
    return id;
  };

  router.get('/enquiries/:id', auth, (req, res) => {
    const id = idParam(req, res);
    if (id === null) return;
    const row = store.getEnquiry(id);
    if (!row) return res.status(404).json({ ok: false, error: 'Enquiry not found.' });
    res.json({ ok: true, enquiry: row });
  });

  router.patch('/enquiries/:id', auth, (req, res) => {
    const id = idParam(req, res);
    if (id === null) return;
    const { ok, errors, value } = validateEnquiryUpdate(req.body || {});
    if (!ok) return res.status(400).json({ ok: false, error: 'Invalid update.', errors });
    const row = store.updateEnquiry(id, value);
    if (!row) return res.status(404).json({ ok: false, error: 'Enquiry not found.' });
    res.json({ ok: true, enquiry: row });
  });

  router.delete('/enquiries/:id', auth, (req, res) => {
    const id = idParam(req, res);
    if (id === null) return;
    if (!store.deleteEnquiry(id)) return res.status(404).json({ ok: false, error: 'Enquiry not found.' });
    res.json({ ok: true });
  });

  router.delete('/spam', auth, (req, res) => {
    res.json({ ok: true, deleted: store.deleteSpam() });
  });

  router.get('/statuses', auth, (req, res) => res.json({ ok: true, statuses: STATUSES }));

  return router;
}
