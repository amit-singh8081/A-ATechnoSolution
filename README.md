# A&A Techno Solutions: Website

A complete business website with a working backend:

- **Website**: Home, Services, About, Contact, Privacy Policy, Terms of Use and a custom 404 page. Responsive, accessible, SEO-ready (meta tags, Open Graph, JSON-LD, `sitemap.xml`, `robots.txt`).
- **Contact form**: enquiries are validated and saved to a database. You get an instant email alert, and the customer gets an acknowledgement email with a reference number (for example `AAT-20261223-4P537`).
- **Admin panel** at `/admin`: secure sign-in, a list of all enquiries with search and filtering, status tracking (New, In progress, Closed, Spam), internal notes, one-click Call / Email / WhatsApp, CSV export.
- **Security**: strict Content-Security-Policy and security headers, rate limiting, spam protection (hidden honeypot field + timing check), scrypt-hashed admin password, HttpOnly/SameSite session cookies, cross-site request blocking, input validation.

**Tech stack:** Node.js (22.13+) · Express 5 · SQLite (built into Node, nothing extra to install) · Nodemailer. No build step.

---

## 1. Run it on your computer

```bash
npm install        # install dependencies (once)
npm run setup      # creates .env: your email, phone, admin username & password
npm start          # http://localhost:3000   admin: http://localhost:3000/admin
```

> **Local testing over plain `http://`:** in production the admin login cookie requires HTTPS. When you enter an `http://` address as `SITE_URL`, `npm run setup` sets `COOKIE_SECURE=false` for you so you can sign in locally. On your real server, use an `https://` address and the cookie is secured automatically.

Use `npm run dev` while editing: it restarts automatically when files change.
Run `npm test` to run the automated tests.

## 2. Configure

All settings live in **`.env`** (created by `npm run setup`; see `.env.example` for every option with comments).

| Setting | What it does |
|---|---|
| `SITE_URL` | Your public address, e.g. `https://www.aatechno.in` (used for SEO, sitemap & email links) |
| `BUSINESS_EMAIL`, `BUSINESS_PHONE`, `BUSINESS_ADDRESS`, `BUSINESS_HOURS` | Shown across the whole site |
| `WHATSAPP_NUMBER` | Digits with country code (e.g. `919876543210`). Adds a WhatsApp button; leave empty to hide |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` | Admin login. Change the password any time with `npm run setup` |
| `SMTP_*`, `MAIL_FROM`, `NOTIFY_EMAIL` | Email notifications (see below) |
| `TRUST_PROXY` | Set to `1` when behind Nginx / Apache / Cloudflare |

Restart the server after changing `.env`.

### Email notifications with Gmail

1. Turn on 2-Step Verification on the Google account.
2. Create an **App Password** at <https://myaccount.google.com/apppasswords>.
3. In `.env`:
   ```ini
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_SECURE=true
   SMTP_USER=yourname@gmail.com
   SMTP_PASS=abcdefghijklmnop      # the 16-character app password, no spaces
   NOTIFY_EMAIL=yourname@gmail.com
   ```
On start-up the server prints `✓ SMTP connection verified` if it works. Without SMTP, enquiries are still saved and visible in the admin panel.

## 3. Host it

You need a server that can run Node.js (a VPS such as DigitalOcean, Hostinger VPS, AWS Lightsail, or any Linux/Windows machine). Plain "static/shared" hosting cannot run the backend.

### Option A: Node + PM2 + Nginx (typical VPS)

```bash
# on the server, inside the project folder
npm ci --omit=dev
npm run setup                       # set SITE_URL=https://your-domain, TRUST_PROXY=1
sudo npm install -g pm2
pm2 start deploy/ecosystem.config.cjs
pm2 save && pm2 startup             # restart automatically after reboot
```
Then copy `deploy/nginx.conf` to `/etc/nginx/sites-available/`, set your domain, enable it, and get a free HTTPS certificate with `sudo certbot --nginx -d your-domain`.

### Option B: Docker

```bash
npm run setup          # create .env first (needs Node locally), or copy .env.example and edit
docker compose up -d --build
```
The site listens on `127.0.0.1:3000`; put Nginx (Option A config) in front for HTTPS. Data is stored in `./data`.

### Checklist before going live
- [ ] `SITE_URL` uses your real `https://` domain
- [ ] Real email, phone and WhatsApp number in `.env`
- [ ] Admin password set (`npm run setup`), and the admin panel tested
- [ ] SMTP configured, and a test enquiry received by email
- [ ] HTTPS enabled; `TRUST_PROXY=1` when behind a proxy
- [ ] Privacy Policy and Terms reviewed for your business (they are a sensible starting template, not legal advice)
- [ ] Submit `https://your-domain/sitemap.xml` in Google Search Console

## 4. Backups

All enquiries are in one file: `data/site.db` (SQLite). Back it up regularly, for example with a daily cron job:
```bash
sqlite3 data/site.db ".backup 'backups/site-$(date +%F).db'"
```
(or simply copy the file while the server is stopped). You can also export everything to Excel via **Export CSV** in the admin panel.

## 5. Editing content

| To change… | Edit |
|---|---|
| Page text | `views/pages/*.html` (each file starts with its page title & meta description) |
| Header, footer, navigation | `views/layout.html` |
| Colours, fonts, layout | `public/assets/css/styles.css` (brand colours are at the top in `:root`) |
| Services list (form dropdown, footer, validation) | `server/services.js` |
| Icons | `public/assets/img/icons.svg` |
| Email templates | `server/mailer.js` |

In pages you can use `{{email}}`, `{{phone}}`, `{{phoneLink}}`, `{{address}}`, `{{city}}`, `{{hours}}` and `{{siteName}}`; they are filled in from `.env` automatically.

## Project structure

```
server/            Backend (Express)
  index.js           entry point
  app.js             routes, security headers, static files
  routes/            /api/enquiries (public) and /api/admin (protected)
  db.js              SQLite schema & queries
  mailer.js          notification & acknowledgement emails
  validation.js      input validation
  auth.js            password hashing & sessions
  render.js          tiny HTML template engine
views/             HTML templates (layout, pages, admin panel)
public/            CSS, JS, images, favicon (served as-is)
scripts/           setup & password tools
deploy/            PM2 and Nginx examples
test/              automated API tests (npm test)
data/              database (created automatically; keep backed up)
```

## API reference

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/enquiries` | – | Submit an enquiry |
| POST | `/api/admin/login` · `/api/admin/logout` | – / session | Sign in / out |
| GET | `/api/admin/enquiries?status=&q=&page=` | session | List enquiries |
| GET · PATCH · DELETE | `/api/admin/enquiries/:id` | session | View, update status/notes, delete |
| GET | `/api/admin/enquiries.csv` | session | CSV export |
| GET | `/api/admin/stats` | session | Counts per status |
| DELETE | `/api/admin/spam` | session | Delete all spam |
| GET | `/healthz` | – | Health check |
