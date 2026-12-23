import nodemailer from 'nodemailer';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function row(label, value) {
  return `<tr><td style="padding:6px 14px 6px 0;color:#64748b;font-size:13px;vertical-align:top;white-space:nowrap">${esc(label)}</td><td style="padding:6px 0;color:#17243a;font-size:14px">${esc(value)}</td></tr>`;
}

function wrap(business, inner) {
  return `<!doctype html><html><body style="margin:0;background:#f6f8fc;font-family:Segoe UI,Arial,sans-serif">
<div style="max-width:600px;margin:0 auto;padding:24px">
<div style="background:#0b2854;color:#fff;padding:18px 24px;border-radius:12px 12px 0 0;font-weight:800;letter-spacing:.3px">${esc(business.name)}</div>
<div style="background:#fff;padding:24px;border:1px solid #e5eaf2;border-top:0;border-radius:0 0 12px 12px">${inner}</div>
<p style="color:#94a3b8;font-size:12px;text-align:center;margin-top:16px">${esc(business.name)} · ${esc(business.address)}</p>
</div></body></html>`;
}

/** Creates a mailer. When SMTP is not configured, sending is a logged no-op. */
export function createMailer(config, logger = console) {
  const { mail, business, siteUrl } = config;
  const enabled = Boolean(mail.host);
  const transport = enabled
    ? nodemailer.createTransport({
        host: mail.host,
        port: mail.port,
        secure: mail.secure,
        auth: mail.user ? { user: mail.user, pass: mail.pass } : undefined,
      })
    : null;
  const from = mail.from || (mail.user ? `"${business.name}" <${mail.user}>` : business.email);

  async function notifyBusiness(enquiry) {
    const lines = [
      ['Reference', enquiry.reference],
      ['Name', enquiry.name],
      ['Phone', enquiry.phone],
      ['Email', enquiry.email || 'Not provided'],
      ['Organisation', enquiry.organization || '—'],
      ['Service', enquiry.service],
      ['Received', new Date(enquiry.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
    ];
    await transport.sendMail({
      from,
      to: mail.notifyTo,
      replyTo: enquiry.email || undefined,
      subject: `New enquiry ${enquiry.reference} — ${enquiry.service} — ${enquiry.name}`,
      text: `${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nRequirement:\n${enquiry.message}\n\nManage enquiries: ${siteUrl}/admin`,
      html: wrap(business, `<h2 style="margin:0 0 14px;color:#0b2854;font-size:20px">New website enquiry</h2>
<table style="border-collapse:collapse">${lines.map(([k, v]) => row(k, v)).join('')}</table>
<h3 style="margin:20px 0 8px;color:#0b2854;font-size:15px">Requirement</h3>
<div style="white-space:pre-wrap;background:#f6f8fc;border:1px solid #e5eaf2;border-radius:8px;padding:14px;font-size:14px;color:#17243a">${esc(enquiry.message)}</div>
<p style="margin-top:22px"><a href="${esc(siteUrl)}/admin" style="background:#f47716;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px">Open admin panel</a></p>`),
    });
  }

  async function acknowledgeCustomer(enquiry) {
    await transport.sendMail({
      from,
      to: enquiry.email,
      replyTo: business.email,
      subject: `We received your enquiry (${enquiry.reference}) — ${business.name}`,
      text: `Dear ${enquiry.name},\n\nThank you for contacting ${business.name}. We have received your enquiry about "${enquiry.service}" and a member of our team will get back to you shortly, usually within one business day.\n\nYour reference number is ${enquiry.reference}.\n\nIf you need to add anything, simply reply to this email or call us on ${business.phone}.\n\nRegards,\n${business.name}\n${business.tagline}`,
      html: wrap(business, `<p style="font-size:15px;color:#17243a">Dear ${esc(enquiry.name)},</p>
<p style="font-size:14px;color:#334155;line-height:1.6">Thank you for contacting ${esc(business.name)}. We have received your enquiry about <b>${esc(enquiry.service)}</b> and a member of our team will get back to you shortly, usually within one business day.</p>
<p style="font-size:14px;color:#334155">Your reference number is <b style="color:#0b2854">${esc(enquiry.reference)}</b>.</p>
<p style="font-size:14px;color:#334155;line-height:1.6">If you need to add anything, simply reply to this email or call us on ${esc(business.phone)}.</p>
<p style="font-size:14px;color:#334155">Regards,<br><b>${esc(business.name)}</b><br><span style="color:#f47716">${esc(business.tagline)}</span></p>`),
    });
  }

  return {
    enabled,
    /** Sends notifications in the background; failures are logged, never thrown. */
    sendEnquiryEmails(enquiry) {
      if (!enabled || enquiry.status === 'spam') return Promise.resolve();
      const jobs = [notifyBusiness(enquiry)];
      if (mail.sendAcknowledgement && enquiry.email) jobs.push(acknowledgeCustomer(enquiry));
      return Promise.allSettled(jobs).then((results) => {
        for (const r of results) {
          if (r.status === 'rejected') logger.error(`[mail] Failed to send email for ${enquiry.reference}:`, r.reason?.message || r.reason);
        }
      });
    },
    verify: () => (enabled ? transport.verify() : Promise.resolve(false)),
  };
}
