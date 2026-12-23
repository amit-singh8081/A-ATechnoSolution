/* A&A Techno Solutions — site script */
(() => {
  'use strict';

  // ---------- Navigation ----------
  const header = document.getElementById('siteHeader');
  const menuBtn = document.getElementById('menuBtn');
  const navLinks = document.getElementById('navLinks');

  const page = document.body.dataset.page;
  document.querySelectorAll(`[data-nav="${page}"]`).forEach((a) => a.setAttribute('aria-current', 'page'));

  function setMenu(open) {
    navLinks.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  if (menuBtn && navLinks) {
    menuBtn.addEventListener('click', () => setMenu(!navLinks.classList.contains('open')));
    navLinks.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && navLinks.classList.contains('open')) { setMenu(false); menuBtn.focus(); } });
    document.addEventListener('click', (e) => { if (navLinks.classList.contains('open') && !header.contains(e.target)) setMenu(false); });
    window.matchMedia('(min-width: 781px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });
  }

  if (header) {
    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // ---------- Contact form ----------
  const form = document.getElementById('contactForm');
  if (!form) return;

  const loadedAt = Date.now();
  const statusEl = document.getElementById('formStatus');
  const submitBtn = document.getElementById('submitBtn');
  const successEl = document.getElementById('formSuccess');
  const refEl = document.getElementById('refNumber');
  const message = form.elements.message;
  const counter = document.getElementById('messageCounter');
  const serviceSelect = form.elements.service;

  // Pre-select a service from ?service=slug (links on the Services page).
  const wanted = new URLSearchParams(location.search).get('service');
  if (wanted) {
    const opt = [...serviceSelect.options].find((o) => o.dataset.slug === wanted || o.value === wanted);
    if (opt) serviceSelect.value = opt.value;
  }

  const updateCounter = () => { counter.textContent = `${message.value.length} / 5000`; };
  message.addEventListener('input', updateCounter);
  updateCounter();

  const rules = {
    name: (v) => (v.trim().length < 2 ? 'Please enter your name.' : ''),
    phone: (v) => {
      const digits = v.replace(/\D/g, '');
      if (!v.trim()) return 'Please enter your phone number.';
      if (!/^[0-9+()\-.\s]+$/.test(v) || digits.length < 8 || digits.length > 15) return 'Please enter a valid phone number.';
      return '';
    },
    email: (v) => (v.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? 'Please enter a valid email address.' : ''),
    service: (v) => (!v ? 'Please select a service.' : ''),
    message: (v) => (v.trim().length < 10 ? 'Please describe your requirement (at least 10 characters).' : ''),
    consent: (_, el) => (!el.checked ? 'Please agree to be contacted about your enquiry.' : ''),
  };

  function setFieldError(name, msg) {
    const el = form.elements[name];
    const errEl = document.getElementById(`${name}-error`);
    if (!el || !errEl) return;
    errEl.textContent = msg || '';
    el.classList.toggle('is-invalid', Boolean(msg));
    if (msg) { el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', errEl.id); }
    else { el.removeAttribute('aria-invalid'); }
  }

  function validateField(name) {
    const el = form.elements[name];
    const msg = rules[name] ? rules[name](el.value, el) : '';
    setFieldError(name, msg);
    return !msg;
  }

  Object.keys(rules).forEach((name) => {
    const el = form.elements[name];
    el.addEventListener('blur', () => { if (el.value || el.classList.contains('is-invalid')) validateField(name); });
    el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
      if (el.classList.contains('is-invalid')) validateField(name);
    });
  });

  function setLoading(on) {
    submitBtn.disabled = on;
    submitBtn.classList.toggle('loading', on);
    submitBtn.querySelector('.btn-label').textContent = on ? 'Sending' : 'Send enquiry';
  }

  function showStatus(msg) {
    statusEl.textContent = msg;
    statusEl.className = `form-status${msg ? ' error' : ''}`;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showStatus('');
    const invalid = Object.keys(rules).filter((name) => !validateField(name));
    if (invalid.length) {
      form.elements[invalid[0]].focus();
      return;
    }

    const payload = {
      name: form.elements.name.value,
      phone: form.elements.phone.value,
      email: form.elements.email.value,
      organization: form.elements.organization.value,
      service: serviceSelect.value,
      message: message.value,
      consent: form.elements.consent.checked,
      website: form.elements.website.value,
      elapsed: Date.now() - loadedAt,
    };

    setLoading(true);
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        refEl.textContent = data.reference;
        form.hidden = true;
        successEl.hidden = false;
        successEl.focus();
        successEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (data.errors) {
        Object.entries(data.errors).forEach(([name, msg]) => setFieldError(name, msg));
        const first = Object.keys(data.errors)[0];
        if (form.elements[first]) form.elements[first].focus();
      }
      showStatus(data.error || 'Sorry, something went wrong. Please try again or contact us by phone.');
    } catch {
      showStatus('Could not connect to the server. Please check your internet connection and try again, or contact us by phone.');
    } finally {
      setLoading(false);
    }
  });

  document.getElementById('newEnquiryBtn').addEventListener('click', () => {
    form.reset();
    updateCounter();
    successEl.hidden = true;
    form.hidden = false;
    form.elements.name.focus();
  });
})();
