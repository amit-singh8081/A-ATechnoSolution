import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Loads `.env` from the project root into process.env (existing variables win). */
export function loadEnvFile(file = path.join(ROOT_DIR, '.env')) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

function parseBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function parseIntSafe(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function parseTrustProxy(value) {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'true') return true;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && String(n) === value ? n : value;
}

function normalizeSiteUrl(value, port) {
  const fallback = `http://localhost:${port}`;
  if (!value) return fallback;
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    if (!/^[a-z0-9.-]+$/i.test(url.hostname)) throw new Error('invalid hostname');
    return url.origin;
  } catch {
    console.warn(`  ⚠ SITE_URL "${value}" is not a valid web address (example: https://www.example.com). Using ${fallback}.`);
    return fallback;
  }
}

/** Builds the immutable application config from an env object (defaults to process.env). */
export function loadConfig(env = process.env) {
  const get = (key, fallback = '') => (env[key] ?? fallback).toString().trim();
  const nodeEnv = get('NODE_ENV', 'development');
  const isProd = nodeEnv === 'production';
  const port = parseIntSafe(get('PORT'), 3000);

  const phone = get('BUSINESS_PHONE');
  const whatsapp = get('WHATSAPP_NUMBER').replace(/[^\d]/g, '');

  return Object.freeze({
    env: nodeEnv,
    isProd,
    port,
    host: get('HOST', '0.0.0.0'),
    siteUrl: normalizeSiteUrl(get('SITE_URL'), port),
    trustProxy: parseTrustProxy(get('TRUST_PROXY', 'false')),
    dbPath: path.resolve(ROOT_DIR, get('DATABASE_PATH', 'data/site.db')),
    logRequests: parseBool(get('LOG_REQUESTS'), true),

    business: Object.freeze({
      name: get('BUSINESS_NAME', 'A&A Techno Solutions'),
      tagline: get('BUSINESS_TAGLINE', 'Innovative Technology. Better Tomorrow.'),
      email: get('BUSINESS_EMAIL', 'info@example.com'),
      phone: phone || '+91 00000 00000',
      phoneLink: (phone || '+910000000000').replace(/[^\d+]/g, ''),
      whatsapp,
      address: get('BUSINESS_ADDRESS', 'Lucknow, Uttar Pradesh, India'),
      city: get('BUSINESS_CITY', 'Lucknow'),
      region: get('BUSINESS_REGION', 'Uttar Pradesh'),
      hours: get('BUSINESS_HOURS', 'Monday – Saturday · 10:00 AM – 6:00 PM'),
    }),

    admin: Object.freeze({
      username: get('ADMIN_USERNAME', 'admin'),
      passwordHash: get('ADMIN_PASSWORD_HASH'),
      sessionHours: parseIntSafe(get('ADMIN_SESSION_HOURS'), 12),
    }),

    cookieSecure: parseBool(get('COOKIE_SECURE'), isProd),

    rateLimit: Object.freeze({
      enquiriesPerWindow: parseIntSafe(get('ENQUIRY_RATE_LIMIT'), 5),
      loginPerWindow: parseIntSafe(get('LOGIN_RATE_LIMIT'), 10),
      windowMinutes: parseIntSafe(get('RATE_LIMIT_WINDOW_MINUTES'), 15),
    }),

    mail: Object.freeze({
      host: get('SMTP_HOST'),
      port: parseIntSafe(get('SMTP_PORT'), 587),
      secure: parseBool(get('SMTP_SECURE'), false),
      user: get('SMTP_USER'),
      pass: get('SMTP_PASS'),
      from: get('MAIL_FROM'),
      notifyTo: get('NOTIFY_EMAIL') || get('BUSINESS_EMAIL'),
      sendAcknowledgement: parseBool(get('SEND_ACKNOWLEDGEMENT'), true),
    }),
  });
}
