import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { hashPassword, verifyPassword } from '../server/auth.js';

const PASSWORD = 'correct-horse-battery';
const sent = [];
let server;
let base;
let store;

const silent = { info() {}, warn() {}, error() {} };

before(async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    SITE_URL: 'http://localhost',
    LOG_REQUESTS: 'false',
    BUSINESS_EMAIL: 'hello@example.com',
    BUSINESS_PHONE: '+91 98765 43210',
    WHATSAPP_NUMBER: '919876543210',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD_HASH: hashPassword(PASSWORD),
    ENQUIRY_RATE_LIMIT: '100',
  });
  store = openDatabase(':memory:');
  const mailer = { enabled: false, sendEnquiryEmails: (e) => { sent.push(e); return Promise.resolve(); }, verify: async () => false };
  const app = createApp({ config, store, mailer, logger: silent });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  store.close();
});

const validEnquiry = () => ({
  name: 'Asha Verma',
  phone: '+91 98765 43210',
  email: 'Asha@Example.com',
  organization: 'City School',
  service: 'Scanning & Digitization',
  message: 'We need around 20,000 pages of student records scanned and indexed.',
  consent: true,
  website: '',
  elapsed: 15000,
});

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function login() {
  const res = await post('/api/admin/login', { username: 'admin', password: PASSWORD });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

test('password hashing round-trips', () => {
  const h = hashPassword('secret-password-1');
  assert.ok(verifyPassword('secret-password-1', h));
  assert.ok(!verifyPassword('wrong', h));
  assert.ok(!verifyPassword('anything', 'garbage'));
});

test('public pages render with business details', async () => {
  for (const path of ['/', '/services', '/about', '/contact', '/privacy', '/terms']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.match(html, /<title>[^<]*A&amp;A Techno Solutions/, path);
    assert.ok(html.includes('hello@example.com'), `${path} shows business email`);
    assert.ok(!/\{\{/.test(html), `${path} has no unrendered template tokens`);
  }
  const contact = await (await fetch(`${base}/contact`)).text();
  assert.ok(contact.includes('data-slug="digitization"'), 'service options rendered');
  assert.ok(contact.includes('https://wa.me/919876543210'), 'whatsapp link rendered');
});

test('security headers are set', async () => {
  const res = await fetch(`${base}/`);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('unknown pages return a 404 page', async () => {
  const res = await fetch(`${base}/does-not-exist`, { headers: { Accept: 'text/html' } });
  assert.equal(res.status, 404);
  assert.match(await res.text(), /Page not found/);
});

test('.html URLs redirect to clean URLs', async () => {
  const res = await fetch(`${base}/about.html`, { redirect: 'manual' });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/about');
});

test('robots.txt and sitemap.xml', async () => {
  assert.match(await (await fetch(`${base}/robots.txt`)).text(), /Sitemap: http:\/\/localhost\/sitemap.xml/);
  assert.match(await (await fetch(`${base}/sitemap.xml`)).text(), /<loc>http:\/\/localhost\/services<\/loc>/);
});

test('valid enquiry is stored and triggers email', async () => {
  const res = await post('/api/enquiries', validEnquiry());
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.match(data.reference, /^AAT-\d{8}-[A-Z2-9]{5}$/);
  const last = sent.at(-1);
  assert.equal(last.reference, data.reference);
  assert.equal(last.email, 'asha@example.com');
  assert.equal(last.status, 'new');
});

test('invalid enquiry returns field errors', async () => {
  const res = await post('/api/enquiries', { name: 'A', phone: 'abc', email: 'nope', service: 'Hacking', message: 'short' });
  assert.equal(res.status, 400);
  const { errors } = await res.json();
  for (const f of ['name', 'phone', 'email', 'service', 'message', 'consent']) assert.ok(errors[f], `error for ${f}`);
});

test('honeypot submissions are flagged as spam', async () => {
  const res = await post('/api/enquiries', { ...validEnquiry(), website: 'http://spam.example' });
  assert.equal(res.status, 201);
  assert.equal(sent.at(-1).status, 'spam');
});

test('malformed JSON is rejected cleanly', async () => {
  const res = await fetch(`${base}/api/enquiries`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
});

test('cross-origin POST is blocked', async () => {
  const res = await post('/api/enquiries', validEnquiry(), { Origin: 'https://evil.example' });
  assert.equal(res.status, 403);
});

test('admin endpoints require authentication', async () => {
  const res = await fetch(`${base}/api/admin/enquiries`);
  assert.equal(res.status, 401);
});

test('admin login rejects wrong password', async () => {
  const res = await post('/api/admin/login', { username: 'admin', password: 'wrong-password' });
  assert.equal(res.status, 401);
});

test('admin can list, update, export and delete enquiries', async () => {
  const cookie = await login();
  const auth = { Cookie: cookie };
  assert.match(cookie, /^aat_admin=/);

  const list = await (await fetch(`${base}/api/admin/enquiries`, { headers: auth })).json();
  assert.ok(list.total >= 1);
  assert.ok(list.rows.every((r) => r.status !== 'spam'), 'spam hidden by default');
  const row = list.rows[0];

  const search = await (await fetch(`${base}/api/admin/enquiries?q=student`, { headers: auth })).json();
  assert.ok(search.rows.some((r) => r.id === row.id));

  const patch = await fetch(`${base}/api/admin/enquiries/${row.id}`, {
    method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'in_progress', notes: 'Called back' }),
  });
  assert.equal(patch.status, 200);
  const updated = (await patch.json()).enquiry;
  assert.equal(updated.status, 'in_progress');
  assert.equal(updated.notes, 'Called back');

  const bad = await fetch(`${base}/api/admin/enquiries/${row.id}`, {
    method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'bogus' }),
  });
  assert.equal(bad.status, 400);

  const stats = await (await fetch(`${base}/api/admin/stats`, { headers: auth })).json();
  assert.equal(stats.counts.in_progress, 1);
  assert.equal(stats.counts.spam, 1);

  const csv = await fetch(`${base}/api/admin/enquiries.csv`, { headers: auth });
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(await csv.text(), /Asha Verma/);

  const spam = await (await fetch(`${base}/api/admin/spam`, { method: 'DELETE', headers: auth })).json();
  assert.equal(spam.deleted, 1);

  const del = await fetch(`${base}/api/admin/enquiries/${row.id}`, { method: 'DELETE', headers: auth });
  assert.equal(del.status, 200);
  const gone = await fetch(`${base}/api/admin/enquiries/${row.id}`, { headers: auth });
  assert.equal(gone.status, 404);

  const logout = await fetch(`${base}/api/admin/logout`, { method: 'POST', headers: auth });
  assert.equal(logout.status, 200);
  const after = await fetch(`${base}/api/admin/me`, { headers: auth });
  assert.equal(after.status, 401);
});
