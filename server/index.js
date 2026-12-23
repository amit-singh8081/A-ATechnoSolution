import { loadConfig, loadEnvFile } from './config.js';
import { openDatabase } from './db.js';
import { createMailer } from './mailer.js';
import { createApp } from './app.js';

loadEnvFile();
const config = loadConfig();
const logger = console;

const store = openDatabase(config.dbPath);
const mailer = createMailer(config, logger);
const app = createApp({ config, store, mailer, logger });

const server = app.listen(config.port, config.host, () => {
  logger.info(`\n  ${config.business.name} website running`);
  logger.info(`  ➜ Local:  http://localhost:${config.port}`);
  logger.info(`  ➜ Admin:  http://localhost:${config.port}/admin`);
  logger.info(`  ➜ Mode:   ${config.env}\n`);
  if (!config.admin.passwordHash) logger.warn('  ⚠ Admin password not set. Run "npm run setup" to enable the admin panel.');
  else if (!config.admin.passwordHash.startsWith('scrypt$')) {
    logger.warn('  ⚠ ADMIN_PASSWORD_HASH is not a valid hash (did you type a plain password?). Run "npm run setup" to set the admin password.');
  }
  if (config.isProd && config.cookieSecure && !config.siteUrl.startsWith('https')) {
    logger.warn('  ⚠ Admin login needs HTTPS in production. For local testing set COOKIE_SECURE=false in .env.');
  }
  if (!mailer.enabled) logger.warn('  ⚠ SMTP not configured. Enquiries are saved but no email notifications will be sent.');
  if (config.isProd && !config.siteUrl.startsWith('https')) logger.warn('  ⚠ SITE_URL is not HTTPS. Use HTTPS in production.');
});

if (mailer.enabled) {
  mailer.verify().then(
    () => logger.info('  ✓ SMTP connection verified.'),
    (err) => logger.error('  ✗ SMTP verification failed:', err.message),
  );
}

function shutdown(signal) {
  logger.info(`\n${signal} received, shutting down...`);
  server.close(() => {
    store.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
