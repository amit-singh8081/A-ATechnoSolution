import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { SERVICES, SERVICE_NAMES } from './services.js';

/**
 * Tiny template engine:
 *   {{key}}    -> HTML-escaped value
 *   {{{key}}}  -> raw value (trusted, server-generated HTML only)
 * Pages are fragments in views/pages/ with a front-matter comment:
 *   <!--
 *   title: Page title
 *   description: Meta description
 *   -->
 * and are wrapped by views/layout.html.
 */
export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const TOKEN_RE = /\{\{\{\s*([\w.]+)\s*\}\}\}|\{\{\s*([\w.]+)\s*\}\}/g;

export function fill(template, vars) {
  return template.replace(TOKEN_RE, (match, rawKey, escKey) => {
    const key = rawKey || escKey;
    if (!(key in vars)) throw new Error(`Template variable "${key}" is not defined`);
    return rawKey ? String(vars[key] ?? '') : escapeHtml(vars[key]);
  });
}

function parsePage(source) {
  const meta = {};
  const m = source.match(/^\s*<!--([\s\S]*?)-->/);
  if (m) {
    for (const line of m[1].split('\n')) {
      const i = line.indexOf(':');
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return { meta, body: m ? source.slice(m[0].length) : source };
}

function hashAssets(publicDir) {
  const h = crypto.createHash('sha1');
  for (const f of ['assets/css/styles.css', 'assets/js/main.js', 'assets/css/admin.css', 'assets/js/admin.js', 'assets/img/icons.svg']) {
    const p = path.join(publicDir, f);
    if (fs.existsSync(p)) h.update(fs.readFileSync(p));
  }
  return h.digest('hex').slice(0, 10);
}

export function createRenderer({ viewsDir, publicDir, config }) {
  const cache = new Map();
  const useCache = config.isProd;
  const read = (file) => {
    if (useCache && cache.has(file)) return cache.get(file);
    const content = fs.readFileSync(path.join(viewsDir, file), 'utf8');
    if (useCache) cache.set(file, content);
    return content;
  };

  const b = config.business;
  const assetVersion = hashAssets(publicDir);
  const whatsappLink = b.whatsapp ? `https://wa.me/${b.whatsapp}` : '';

  const globals = () => ({
    siteName: b.name,
    tagline: b.tagline,
    email: b.email,
    phone: b.phone,
    phoneLink: b.phoneLink,
    address: b.address,
    city: b.city,
    region: b.region,
    hours: b.hours,
    siteUrl: config.siteUrl,
    year: new Date().getFullYear(),
    v: useCache ? assetVersion : hashAssets(publicDir),
    serviceOptions: SERVICE_NAMES.map((name) => {
      const svc = SERVICES.find((s) => s.name === name);
      return `<option value="${escapeHtml(name)}"${svc ? ` data-slug="${svc.slug}"` : ''}>${escapeHtml(name)}</option>`;
    }).join(''),
    footerServiceLinks: SERVICES.map((s) => `<li><a href="/services#${s.slug}">${escapeHtml(s.name)}</a></li>`).join(''),
    whatsappButton: whatsappLink
      ? `<a class="whatsapp-fab" href="${whatsappLink}" target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp"><svg class="icon" aria-hidden="true"><use href="/assets/img/icons.svg#i-whatsapp"></use></svg></a>`
      : '',
    whatsappLine: whatsappLink
      ? `<li><svg class="icon" aria-hidden="true"><use href="/assets/img/icons.svg#i-whatsapp"></use></svg><div><b>WhatsApp</b><a href="${whatsappLink}" target="_blank" rel="noopener">Chat with us</a></div></li>`
      : '',
    jsonLd: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'ProfessionalService',
      name: b.name,
      slogan: b.tagline,
      url: config.siteUrl,
      email: b.email,
      telephone: b.phone,
      logo: `${config.siteUrl}/assets/img/logo.svg`,
      address: { '@type': 'PostalAddress', addressLocality: b.city, addressRegion: b.region, addressCountry: 'IN' },
      areaServed: 'IN',
      openingHours: 'Mo-Sa 10:00-18:00',
      makesOffer: SERVICES.map((s) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name } })),
    }).replace(/</g, '\\u003c'),
  });

  /** Renders a page fragment inside the site layout. */
  function renderPage(name, { urlPath = '/', robots = 'index, follow' } = {}) {
    const { meta, body } = parsePage(read(`pages/${name}.html`));
    const vars = globals();
    const content = fill(body, vars);
    return fill(read('layout.html'), {
      ...vars,
      page: name,
      title: meta.title ? `${meta.title} | ${b.name}` : `${b.name} | ${b.tagline}`,
      description: meta.description || b.tagline,
      canonical: `${config.siteUrl}${urlPath === '/' ? '/' : urlPath}`,
      robots,
      content,
    });
  }

  /** Renders a standalone view (no layout), e.g. the admin panel. */
  function renderView(file) {
    return fill(read(file), globals());
  }

  return { renderPage, renderView };
}
