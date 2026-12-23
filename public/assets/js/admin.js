/* A&A Techno Solutions — admin panel */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const STATUS_LABELS = { new: 'New', in_progress: 'In progress', closed: 'Closed', spam: 'Spam' };
  const state = { status: '', q: '', page: 1, pages: 1, current: null };

  // ---------- Helpers ----------
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c instanceof Node ? c : String(c));
    return node;
  }

  const fmtDate = (iso) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  let toastTimer;
  function toast(msg, isError = false) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('error', isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  async function api(path, options = {}) {
    const res = await fetch(`/api/admin${path}`, {
      credentials: 'same-origin',
      ...options,
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/login') {
      showLogin();
      throw new Error(data.error || 'Session expired. Please sign in again.');
    }
    if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // ---------- Views ----------
  function showLogin() {
    $('appView').hidden = true;
    $('loginView').hidden = false;
    if ($('detail').open) $('detail').close();
    $('username').focus();
  }

  function showApp(me) {
    $('loginView').hidden = true;
    $('appView').hidden = false;
    $('userName').textContent = me.username;
    $('mailNotice').hidden = Boolean(me.mailEnabled);
    load();
  }

  // ---------- Auth ----------
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('loginBtn');
    const err = $('loginError');
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      await api('/login', { method: 'POST', body: JSON.stringify({ username: $('username').value, password: $('password').value }) });
      $('password').value = '';
      showApp(await api('/me'));
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  });

  $('logoutBtn').addEventListener('click', async () => {
    try { await api('/logout', { method: 'POST' }); } catch { /* ignore */ }
    showLogin();
  });

  // ---------- List ----------
  function query() {
    const p = new URLSearchParams();
    if (state.status) p.set('status', state.status);
    if (state.q) p.set('q', state.q);
    return p;
  }

  async function loadStats() {
    const { counts, total } = await api('/stats');
    document.querySelectorAll('[data-count]').forEach((c) => {
      const key = c.dataset.count;
      c.textContent = key === 'total' ? total : counts[key] ?? 0;
    });
  }

  async function load() {
    try {
      const p = query();
      p.set('page', state.page);
      const [data] = await Promise.all([api(`/enquiries?${p}`), loadStats()]);
      state.pages = data.pages;
      renderRows(data.rows);
      const start = data.total ? (data.page - 1) * data.limit + 1 : 0;
      $('pagerInfo').textContent = data.total ? `Showing ${start}–${start + data.rows.length - 1} of ${data.total}` : '';
      $('prevBtn').disabled = data.page <= 1;
      $('nextBtn').disabled = data.page >= data.pages;
      $('exportBtn').href = `/api/admin/enquiries.csv?${query()}`;
      $('spamBar').hidden = state.status !== 'spam' || !data.total;
    } catch (ex) {
      toast(ex.message, true);
    }
  }

  function renderRows(rows) {
    const tbody = $('rows');
    tbody.replaceChildren(
      ...rows.map((r) =>
        el('tr', {
          class: r.status === 'new' ? 'is-new' : '',
          tabindex: '0',
          onclick: () => openDetail(r.id),
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.id); } },
        },
        el('td', { class: 'date' }, fmtDate(r.created_at)),
        el('td', { class: 'ref-cell' }, r.reference),
        el('td', {}, el('span', { class: 'name' }, r.name), el('span', { class: 'sub' }, r.organization || '')),
        el('td', {}, r.phone, el('span', { class: 'sub' }, r.email || '')),
        el('td', {}, r.service, el('span', { class: 'sub', title: r.message }, r.message)),
        el('td', {}, el('span', { class: `badge badge-${r.status}` }, STATUS_LABELS[r.status] || r.status)),
        ),
      ),
    );
    $('emptyState').hidden = rows.length > 0;
  }

  $('statusTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-status]');
    if (!btn) return;
    document.querySelectorAll('#statusTabs button').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
    state.status = btn.dataset.status;
    state.page = 1;
    load();
  });

  let searchTimer;
  $('searchInput').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 300);
  });

  $('prevBtn').addEventListener('click', () => { if (state.page > 1) { state.page -= 1; load(); } });
  $('nextBtn').addEventListener('click', () => { if (state.page < state.pages) { state.page += 1; load(); } });
  $('refreshBtn').addEventListener('click', () => { load(); toast('Refreshed'); });

  $('deleteSpamBtn').addEventListener('click', async () => {
    if (!confirm('Permanently delete ALL enquiries marked as spam?')) return;
    try {
      const { deleted } = await api('/spam', { method: 'DELETE' });
      toast(`Deleted ${deleted} spam enquir${deleted === 1 ? 'y' : 'ies'}`);
      load();
    } catch (ex) { toast(ex.message, true); }
  });

  // ---------- Detail ----------
  async function openDetail(id) {
    try {
      const { enquiry: r } = await api(`/enquiries/${id}`);
      state.current = r;
      $('dRef').textContent = r.reference;
      $('dName').textContent = r.name;
      $('dDate').textContent = `Received ${fmtDate(r.created_at)}`;
      $('dPhone').replaceChildren(el('a', { href: `tel:${r.phone.replace(/[^\d+]/g, '')}` }, r.phone));
      $('dEmail').replaceChildren(r.email ? el('a', { href: `mailto:${r.email}` }, r.email) : '—');
      $('dOrg').textContent = r.organization || '—';
      $('dService').textContent = r.service;
      $('dMessage').textContent = r.message;
      $('dStatus').value = r.status;
      $('dNotes').value = r.notes || '';
      $('dMeta').textContent = r.updated_at !== r.created_at ? `Last updated ${fmtDate(r.updated_at)}` : '';

      const digits = r.phone.replace(/\D/g, '');
      const waNumber = digits.length === 10 ? `91${digits}` : digits;
      const subject = encodeURIComponent(`Re: Your enquiry ${r.reference}`);
      $('dActions').replaceChildren(
        el('a', { class: 'btn btn-light btn-sm', href: `tel:${r.phone.replace(/[^\d+]/g, '')}` }, 'Call'),
        r.email ? el('a', { class: 'btn btn-light btn-sm', href: `mailto:${r.email}?subject=${subject}` }, 'Reply by email') : null,
        el('a', { class: 'btn btn-light btn-sm', href: `https://wa.me/${waNumber}`, target: '_blank', rel: 'noopener' }, 'WhatsApp'),
      );

      $('detail').showModal();
    } catch (ex) { toast(ex.message, true); }
  }

  $('updateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.current) return;
    try {
      await api(`/enquiries/${state.current.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: $('dStatus').value, notes: $('dNotes').value }),
      });
      toast('Changes saved');
      $('detail').close();
      load();
    } catch (ex) { toast(ex.message, true); }
  });

  $('deleteBtn').addEventListener('click', async () => {
    if (!state.current || !confirm(`Permanently delete enquiry ${state.current.reference}?`)) return;
    try {
      await api(`/enquiries/${state.current.id}`, { method: 'DELETE' });
      toast('Enquiry deleted');
      $('detail').close();
      load();
    } catch (ex) { toast(ex.message, true); }
  });

  // Close drawer when clicking the backdrop.
  $('detail').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

  // ---------- Init ----------
  api('/me').then(showApp).catch(() => showLogin());
})();
