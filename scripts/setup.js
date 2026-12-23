#!/usr/bin/env node
/**
 * Interactive first-time setup: creates or updates `.env` with business details
 * and a securely hashed admin password.
 *   npm run setup
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { ROOT_DIR } from '../server/config.js';
import { hashPassword } from '../server/auth.js';

const envPath = path.join(ROOT_DIR, '.env');
const examplePath = path.join(ROOT_DIR, '.env.example');

function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

function setEnvValue(text, key, value) {
  const quoted = /[\s#"'$]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
  const re = new RegExp(`^\\s*#?\\s*${key}\\s*=.*$`, 'm');
  return re.test(text) ? text.replace(re, `${key}=${quoted}`) : `${text.trimEnd()}\n${key}=${quoted}\n`;
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const ask = (q, def = '') =>
  new Promise((resolve) => rl.question(def ? `${q} [${def}]: ` : `${q}: `, (a) => resolve(a.trim() || def)));

function askHidden(q) {
  return new Promise((resolve) => {
    const write = rl._writeToOutput;
    rl._writeToOutput = (s) => { if (s.includes(q)) write.call(rl, s); else write.call(rl, s.replace(/[^\r\n]/g, '•')); };
    rl.question(`${q}: `, (a) => { rl._writeToOutput = write; process.stdout.write('\n'); resolve(a); });
  });
}

async function main() {
  console.log('\n  A&A Techno Solutions website — setup\n  ------------------------------------\n');
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : fs.readFileSync(examplePath, 'utf8');
  const current = parseEnv(text);
  if (fs.existsSync(envPath)) console.log('  Updating existing .env (press Enter to keep current values)\n');

  const fields = [
    ['SITE_URL', 'Public website URL (e.g. https://www.example.com)'],
    ['BUSINESS_EMAIL', 'Business email shown on the site'],
    ['BUSINESS_PHONE', 'Business phone shown on the site'],
    ['WHATSAPP_NUMBER', 'WhatsApp number with country code (optional, e.g. 919876543210)'],
    ['ADMIN_USERNAME', 'Admin username'],
  ];
  for (const [key, label] of fields) {
    const v = await ask(`  ${label}`, current[key] || '');
    text = setEnvValue(text, key, v);
    if (key === 'SITE_URL') {
      // Secure cookies need HTTPS; allow admin login when testing over plain http://.
      text = setEnvValue(text, 'COOKIE_SECURE', v.startsWith('http://') ? 'false' : '');
    }
  }

  const hasPassword = String(current.ADMIN_PASSWORD_HASH || '').startsWith('scrypt$');
  if (current.ADMIN_PASSWORD_HASH && !hasPassword) console.log('  ! ADMIN_PASSWORD_HASH is not a valid hash, so please set the admin password now.');
  const change = hasPassword ? (await ask('  Change admin password? (y/N)', 'N')).toLowerCase().startsWith('y') : true;
  if (change) {
    let pw = '';
    for (;;) {
      pw = await askHidden('  Admin password (min 10 characters)');
      if (pw.length < 10) { console.log('  ✗ Password too short.'); continue; }
      const confirm = await askHidden('  Confirm password');
      if (confirm !== pw) { console.log('  ✗ Passwords do not match.'); continue; }
      break;
    }
    text = setEnvValue(text, 'ADMIN_PASSWORD_HASH', hashPassword(pw));
  }

  fs.writeFileSync(envPath, text, { mode: 0o600 });
  rl.close();
  console.log(`\n  ✓ Saved ${envPath}`);
  console.log('  Next: review SMTP settings in .env for email notifications, then run "npm start".\n');
}

main().catch((err) => { console.error(err); process.exit(1); });
