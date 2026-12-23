import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateEnquiry } from '../validation.js';

const MIN_FILL_MS = 1500; // Submissions faster than this are almost certainly bots.

export function enquiriesRouter({ store, mailer, config, logger = console }) {
  const router = express.Router();

  const limiter = rateLimit({
    windowMs: config.rateLimit.windowMinutes * 60 * 1000,
    limit: config.rateLimit.enquiriesPerWindow,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { ok: false, error: 'Too many enquiries from this connection. Please try again later or contact us by phone.' },
  });

  router.post('/', limiter, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { ok, errors, value } = validateEnquiry(body);
    if (!ok) {
      return res.status(400).json({ ok: false, error: 'Please check the highlighted fields.', errors });
    }

    // Spam heuristics: hidden honeypot field filled, or form submitted implausibly fast.
    const elapsed = Number(body.elapsed);
    const looksLikeSpam = Boolean(body.website) || (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < MIN_FILL_MS);

    const enquiry = store.createEnquiry({
      ...value,
      status: looksLikeSpam ? 'spam' : 'new',
      ip: req.ip || '',
      user_agent: String(req.get('user-agent') || '').slice(0, 300),
    });

    logger.info?.(`[enquiry] ${enquiry.reference} received (${enquiry.service})${looksLikeSpam ? ' [flagged as spam]' : ''}`);
    mailer.sendEnquiryEmails(enquiry);

    res.status(201).json({
      ok: true,
      reference: enquiry.reference,
      message: 'Thank you! Your enquiry has been received. Our team will contact you shortly.',
    });
  });

  return router;
}
