import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { ROOT_DIR } from './config.js';
import { createRenderer } from './render.js';
import { enquiriesRouter } from './routes/enquiries.js';
import { adminRouter } from './routes/admin.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const VIEWS_DIR = path.join(ROOT_DIR, 'views');

/** Public pages: URL path -> view name. */
export const PAGES = Object.freeze({
  '/': 'home',
  '/services': 'services',
  '/about': 'about',
  '/contact': 'contact',
  '/privacy': 'privacy',
  '/terms': 'terms',
});

function requestLogger(logger) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      logger.info(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`);
    });
    next();
  };
}

/**
 * Blocks cross-site state-changing API requests (defence in depth on top of SameSite cookies).
 */
function sameOriginGuard(config) {
  const allowed = new Set([new URL(config.siteUrl).origin]);
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (!origin) return next();
    const host = req.get('x-forwarded-host') || req.get('host');
    let originHost = '';
    try { originHost = new URL(origin).host; } catch { /* invalid origin */ }
    if (allowed.has(origin) || (host && originHost === host)) return next();
    res.status(403).json({ ok: false, error: 'Cross-site request blocked.' });
  };
}

export function createApp({ config, store, mailer, logger = console }) {
  const app = express();
  const renderer = createRenderer({ viewsDir: VIEWS_DIR, publicDir: PUBLIC_DIR, config });

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('strict routing', false);

  if (config.logRequests) app.use(requestLogger(logger));

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'"],
          'img-src': ["'self'", 'data:'],
          'connect-src': ["'self'"],
          'font-src': ["'self'"],
          'form-action': ["'self'"],
          'frame-ancestors': ["'none'"],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'upgrade-insecure-requests': config.isProd && config.siteUrl.startsWith('https') ? [] : null,
        },
      },
      strictTransportSecurity: config.isProd && config.siteUrl.startsWith('https'),
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(compression());

  // ---------- Health check ----------
  app.get('/healthz', (req, res) => res.json({ ok: true, uptime: Math.round(process.uptime()) }));

  // ---------- API ----------
  const api = express.Router();
  api.use(sameOriginGuard(config));
  api.use(express.json({ limit: '32kb' }));
  api.use('/enquiries', enquiriesRouter({ store, mailer, config, logger }));
  api.use('/admin', adminRouter({ store, config, mailer }));
  api.use((req, res) => res.status(404).json({ ok: false, error: 'Not found.' }));
  // eslint-disable-next-line no-unused-vars
  api.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'Request is too large.' });
    logger.error('[api]', err);
    res.status(500).json({ ok: false, error: 'Something went wrong. Please try again.' });
  });
  app.use('/api', api);

  // ---------- SEO helpers ----------
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${config.siteUrl}/sitemap.xml\n`);
  });
  app.get('/sitemap.xml', (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const urls = Object.keys(PAGES)
      .map((p) => `  <url><loc>${config.siteUrl}${p}</loc><lastmod>${today}</lastmod><priority>${p === '/' ? '1.0' : '0.8'}</priority></url>`)
      .join('\n');
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  });

  // ---------- Pages ----------
  const htmlHeaders = (res) => res.set('Cache-Control', config.isProd ? 'public, max-age=300' : 'no-cache');

  for (const [urlPath, view] of Object.entries(PAGES)) {
    app.get(urlPath, (req, res) => {
      htmlHeaders(res);
      res.type('html').send(renderer.renderPage(view, { urlPath }));
    });
  }

  app.get('/admin', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.type('html').send(renderer.renderView('admin.html'));
  });

  // Friendly redirects: /index.html -> /, /about.html -> /about, /about/ -> /about
  app.get(/^\/(index)?\.html$|^\/index$/, (req, res) => res.redirect(301, '/'));
  app.get(/^\/([a-z-]+)(\.html|\/)$/, (req, res, next) => {
    const target = `/${req.params[0]}`;
    if (PAGES[target] || target === '/admin') return res.redirect(301, target);
    next();
  });

  // ---------- Static assets ----------
  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      maxAge: config.isProd ? '7d' : 0,
      setHeaders(res, filePath) {
        if (filePath.endsWith('.webmanifest')) res.set('Content-Type', 'application/manifest+json');
      },
    }),
  );

  // ---------- 404 & errors ----------
  app.use((req, res) => {
    res.status(404);
    if (req.accepts('html')) return res.type('html').send(renderer.renderPage('404', { urlPath: req.path, robots: 'noindex' }));
    res.type('text/plain').send('Not found');
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    logger.error('[server]', err);
    res.status(500).type('text/plain').send('Internal server error');
  });

  return app;
}
