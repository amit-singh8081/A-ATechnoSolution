import { SERVICE_NAMES } from './services.js';
import { STATUSES } from './db.js';

// Remove control characters (keeping tabs/newlines in multi-line fields).
const stripControl = (s, multiline) =>
  multiline ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '') : s.replace(/[\u0000-\u001F\u007F]/g, ' ');

function text(value, { multiline = false } = {}) {
  if (typeof value !== 'string') return '';
  let s = stripControl(value.normalize('NFC'), multiline);
  s = multiline ? s.replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  return s;
}

const EMAIL_RE = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]{2,}$/;
const PHONE_RE = /^[0-9+()\-.\s]+$/;

/**
 * Validates a public enquiry submission.
 * @returns {{ ok: boolean, errors: Record<string,string>, value: object }}
 */
export function validateEnquiry(body = {}) {
  const errors = {};
  const value = {
    name: text(body.name),
    phone: text(body.phone),
    email: text(body.email).toLowerCase(),
    organization: text(body.organization),
    service: text(body.service),
    message: text(body.message, { multiline: true }),
  };

  if (value.name.length < 2) errors.name = 'Please enter your name.';
  else if (value.name.length > 100) errors.name = 'Name must be 100 characters or fewer.';

  const digits = value.phone.replace(/\D/g, '');
  if (!value.phone) errors.phone = 'Please enter your phone number.';
  else if (!PHONE_RE.test(value.phone) || digits.length < 8 || digits.length > 15 || value.phone.length > 25) {
    errors.phone = 'Please enter a valid phone number.';
  }

  if (value.email && (value.email.length > 254 || !EMAIL_RE.test(value.email))) {
    errors.email = 'Please enter a valid email address.';
  }

  if (value.organization.length > 150) errors.organization = 'Organisation must be 150 characters or fewer.';

  if (!SERVICE_NAMES.includes(value.service)) errors.service = 'Please select a service.';

  if (value.message.length < 10) errors.message = 'Please describe your requirement (at least 10 characters).';
  else if (value.message.length > 5000) errors.message = 'Message must be 5,000 characters or fewer.';

  if (body.consent !== true && body.consent !== 'true' && body.consent !== 'on') {
    errors.consent = 'Please agree to be contacted about your enquiry.';
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

/** Validates an admin update to an enquiry. */
export function validateEnquiryUpdate(body = {}) {
  const errors = {};
  const value = {};
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) errors.status = 'Invalid status.';
    else value.status = body.status;
  }
  if (body.notes !== undefined) {
    const notes = text(String(body.notes), { multiline: true });
    if (notes.length > 5000) errors.notes = 'Notes must be 5,000 characters or fewer.';
    else value.notes = notes;
  }
  return { ok: Object.keys(errors).length === 0, errors, value };
}
