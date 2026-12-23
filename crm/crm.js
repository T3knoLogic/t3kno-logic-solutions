/**
 * T3kNo-Logic Solutions CRM — operator desk
 */
(function () {
  'use strict';

  const SESSION_KEY = 't3kno_solutions_crm_session';
  const ACTOR_KEY = 't3kno_solutions_crm_actor';
  const LEGACY_TOKEN_KEY = 't3kno_solutions_crm_token';
  const THEME_KEY = 't3kno_solutions_theme';
  /** Prefer same-origin Oxygen proxy; fall back to durable bridge host. */
  const API_PROXY = '/api/solutions-crm';
  const API_BRIDGE = 'https://stripe.bonsaios.app/solutions-crm';

  /** Each section has its own folder (crm/<slug>/index.html, built by scripts/build-crm-sections.mjs). */
  const VIEW_SLUGS = {
    today: 'today',
    contacts: 'customers',
    calendar: 'consultations',
    consult: 'meeting-room',
    pipeline: 'pipeline',
    deals: 'scopes',
    activity: 'activity',
    outreach: 'call-desk',
    calls: 'calls',
    finder: 'finder',
    payments: 'payments',
    people: 'people',
    me: 'me',
    data: 'data',
  };
  const SLUG_VIEWS = Object.fromEntries(Object.entries(VIEW_SLUGS).map(([name, slug]) => [slug, name]));

  /** Path of the CRM root on this host: /crm/ on solutions.bonsaios.app, /solutions/crm/ on the merch store. */
  function crmRootPath() {
    const path = location.pathname;
    const at = path.lastIndexOf('/crm/');
    if (at >= 0) return path.slice(0, at + 5);
    if (path.endsWith('/crm')) return path + '/';
    return path.replace(/[^/]*$/, '');
  }

  function viewFromLocation() {
    const rest = location.pathname.slice(crmRootPath().length);
    const slug = rest.split('/')[0];
    return SLUG_VIEWS[slug] || '';
  }

  let token = '';
  let actor = null;
  let view = viewFromLocation() || 'today';
  let navFromHistory = false;
  let urlSynced = false;
  let bundle = {
    contacts: [],
    deals: [],
    activities: [],
    payments: [],
    invoices: [],
    subscriptions: [],
    onboardings: [],
    stats: null,
    stages: [],
    mailConfigured: false,
  };
  let importPayload = null;
  let searchQ = '';
  let customerFilter = 'all';
  let customerQuery = '';

  const LIFECYCLES = [
    ['lead', 'Lead'],
    ['prospect', 'Prospect'],
    ['onboarding', 'Onboarding'],
    ['active', 'Active client'],
    ['at_risk', 'At risk'],
    ['paused', 'Paused'],
    ['churned', 'Churned'],
  ];

  const CALL_LABELS = {
    no_answer: 'No answer',
    voicemail: 'Voicemail',
    callback: 'Callback',
    spoke: 'Spoke',
    gatekeeper: 'Gatekeeper',
    not_interested: 'Not interested',
    send_one_page: 'Send one page',
    booked_discovery: 'Booked discovery',
    do_not_call: 'Do not call',
    open: 'On the line',
  };

  const CUSTOMER_FILTERS = [
    ['all', 'All'],
    ['clients', 'Clients'],
    ['prospects', 'Prospects'],
    ['has_email', 'Has email'],
    ['called', 'Called'],
    ['not_called', 'Not called yet'],
    ['followup', 'Follow-up due'],
    ['at_risk', 'At risk'],
    ['churned', 'Churned'],
    ['dnc', 'Do not call'],
    ['deleted', 'Deleted'],
  ];

  function $(id) {
    return document.getElementById(id);
  }

  function money(n) {
    return '$' + Number(n || 0).toLocaleString();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(message) {
    const container = $('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 280);
    }, 3200);
  }

  function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function applyTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (_) {}
    const btn = $('theme-toggle');
    if (btn) {
      const other = next === 'dark' ? 'light' : 'dark';
      btn.setAttribute('aria-label', 'Switch to ' + other + ' mode');
      btn.setAttribute('title', 'Switch to ' + other + ' mode');
    }
  }

  async function api(opOrAction, body) {
    if (!token) throw new Error('locked');
    const headers = {
      Accept: 'application/json',
      Authorization: 'Bearer ' + token,
    };

    async function post(url) {
      const res = await fetch(url, {
        method: 'POST',
        headers: {...headers, 'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      return {res, data};
    }

    async function get(url) {
      const res = await fetch(url, {headers});
      const data = await res.json().catch(() => ({}));
      return {res, data};
    }

    // Prefer durable bridge first (Oxygen may not have SOLUTIONS_CRM_TOKEN yet).
    if (body) {
      let {res, data} = await post(API_BRIDGE).catch(() => ({res: null, data: null}));
      if (!res || (res.status >= 500 && res.status !== 401)) {
        const fallback = await post(API_PROXY).catch(() => ({res: null, data: null}));
        if (fallback.res) ({res, data} = fallback);
      }
      if (!res) throw new Error('bridge_unreachable');
      if (!res.ok || data.ok === false) throw new Error(data.error || 'request_failed');
      return data;
    }

    const qs = new URLSearchParams({op: opOrAction || 'list'});
    let bridgeUrl = `${API_BRIDGE}/list?${new URLSearchParams({q: searchQ})}`;
    if (opOrAction === 'export') bridgeUrl = `${API_BRIDGE}/export`;
    else if (opOrAction === 'stats') bridgeUrl = `${API_BRIDGE}/stats`;
    let {res, data} = await get(bridgeUrl).catch(() => ({res: null, data: null}));
    if (!res || (res.status >= 500 && res.status !== 401)) {
      const fallback = await get(`${API_PROXY}?${qs}`).catch(() => ({res: null, data: null}));
      if (fallback.res) ({res, data} = fallback);
    }
    if (!res) throw new Error('bridge_unreachable');
    if (!res.ok || data.ok === false) throw new Error(data.error || 'request_failed');
    return data;
  }

  function contactById(id) {
    return bundle.contacts.find((c) => c.id === id) || null;
  }

  function stageLabel(id) {
    const s = (bundle.stages || []).find((x) => x.id === id);
    return s ? s.label : id;
  }

  function openNavDrawer() {
    const drawer = $('nav-drawer');
    if (!drawer) return;
    drawer.hidden = false;
    $('nav-trigger')?.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => drawer.classList.add('is-open'));
    (drawer.querySelector('.nav-btn.is-active:not([hidden])') || drawer.querySelector('.nav-btn:not([hidden])'))?.focus();
  }

  function closeNavDrawer() {
    const drawer = $('nav-drawer');
    if (!drawer || drawer.hidden) return;
    drawer.classList.remove('is-open');
    $('nav-trigger')?.setAttribute('aria-expanded', 'false');
    drawer.hidden = true;
  }

  function setAuthed(on) {
    $('view-auth').hidden = on;
    $('nav-trigger').hidden = !on;
    if (!on) closeNavDrawer();
    $('btn-logout').hidden = !on;
    document.querySelectorAll('.crm-view').forEach((el) => {
      el.hidden = true;
    });
    if (on) showView(view);
  }

  function can(perm) {
    const role = actor?.role || 'owner';
    if (role === 'owner') return true;
    const grants = {
      sales: ['crm', 'finder', 'calls', 'me'],
      delivery: ['delivery', 'me'],
      hr: ['hr', 'me'],
    };
    return (grants[role] || []).includes(perm);
  }

  function applyNav() {
    const role = actor?.role || 'owner';
    document.querySelectorAll('.crm-nav .nav-btn').forEach((btn) => {
      const roles = (btn.dataset.roles || 'owner').split(',');
      btn.hidden = !roles.includes(role);
    });
    document.querySelectorAll('.crm-nav .nav-group').forEach((group) => {
      group.hidden = !group.querySelector('.nav-btn:not([hidden])');
    });
    document.querySelectorAll('[data-bill]').forEach((el) => {
      el.hidden = !can('crm');
    });
    const chip = $('actor-chip');
    if (chip) {
      chip.hidden = !actor;
      chip.textContent = actor ? `${actor.name} · ${actor.role}` : '';
    }
  }

  function syncViewUrl(name, replace) {
    const slug = VIEW_SLUGS[name];
    if (!slug) return;
    const target = `${crmRootPath()}${slug}/`;
    const first = !urlSynced;
    urlSynced = true;
    if (location.pathname === target) return;
    const keepQuery = first || viewFromLocation() === name;
    const url = target + (keepQuery ? location.search : '') + location.hash;
    try {
      if (replace || first || navFromHistory) history.replaceState({crmView: name}, '', url);
      else history.pushState({crmView: name}, '', url);
    } catch (_) {}
  }

  function showView(name, opts = {}) {
    const btn = document.querySelector(`.crm-nav .nav-btn[data-view="${name}"]`);
    let replace = Boolean(opts.replace);
    if (btn && btn.hidden) {
      name = 'today';
      replace = true;
    }
    view = name;
    if (token) syncViewUrl(name, replace);
    document.querySelectorAll('.crm-view').forEach((el) => {
      el.hidden = el.id !== 'view-' + name;
    });
    document.querySelectorAll('.crm-nav .nav-btn').forEach((navBtn) => {
      const on = navBtn.dataset.view === name;
      navBtn.classList.toggle('is-active', on);
      if (on) navBtn.setAttribute('aria-current', 'page');
      else navBtn.removeAttribute('aria-current');
    });
    const current = document.querySelector(`.crm-nav .nav-btn[data-view="${name}"]`);
    if (current && $('nav-current')) $('nav-current').textContent = current.firstChild.textContent.trim();
    const label = current ? current.firstChild.textContent.trim() : name === 'consult' ? 'Meeting room' : '';
    document.title = label ? `${label} · Solutions CRM — T3kNo-Logic` : 'Solutions CRM — T3kNo-Logic';
    if (name === 'pipeline') renderPipeline();
    if (name === 'contacts') renderContacts();
    if (name === 'deals') renderDeals();
    if (name === 'payments') renderPayments();
    if (name === 'activity') renderActivity();
    if (name === 'data') renderData();
    window.T3KNO_CAL?.onShow(name);
    const desk = window.T3KNO_DESK;
    if (desk) {
      if (name === 'today') desk.renderToday();
      if (name === 'calls') desk.renderCalls();
      if (name === 'finder') desk.renderFinder();
      if (name === 'outreach') desk.renderOutreach();
      if (name === 'people') desk.renderPeople();
      if (name === 'me') desk.renderMe();
    }
  }

  async function refresh() {
    const listed = await api(null, {action: 'list', q: searchQ});
    bundle = {
      contacts: listed.contacts || [],
      deals: listed.deals || [],
      activities: listed.activities || [],
      payments: listed.payments || [],
      invoices: listed.invoices || [],
      subscriptions: listed.subscriptions || [],
      onboardings: listed.onboardings || [],
      consultations: listed.consultations || [],
      stats: listed.stats || null,
      stages: listed.stages || [],
      mailConfigured: Boolean(listed.mailConfigured),
    };
    if (listed.actor) setActor(listed.actor);
    applyNav();
    showView(view);
    if (!deepLinkHandled) {
      deepLinkHandled = true;
      window.T3KNO_CAL?.handleDeepLink();
    }
  }
  let deepLinkHandled = false;

  function moneyCents(cents) {
    return money((Number(cents) || 0) / 100);
  }

  function statusChip(status) {
    const s = String(status || 'draft');
    return `<span class="status-chip status-${escapeHtml(s)}">${escapeHtml(s)}</span>`;
  }

  function dealTitle(id) {
    const d = bundle.deals.find((x) => x.id === id);
    return d ? d.title : id || '—';
  }

  function renderStats() {
    const host = $('crm-stats');
    if (!host || !bundle.stats) return;
    const s = bundle.stats;
    host.innerHTML = [
      ['Contacts', s.contacts],
      ['Open scopes', s.deals],
      ['Pipeline', money(s.pipelineValue)],
      ['Collected', money(s.collectedValue)],
      ['Outstanding', moneyCents(s.outstandingCents)],
      ['Failed', s.failedInvoices || 0],
    ]
      .map(
        ([label, val]) =>
          `<div class="crm-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(val))}</strong></div>`,
      )
      .join('');
  }

  function renderPayments() {
    const s = bundle.stats || {};
    const statsHost = $('payment-stats');
    if (statsHost) {
      statsHost.innerHTML = [
        ['Outstanding', moneyCents(s.outstandingCents)],
        ['Unpaid', s.unpaidInvoices || 0],
        ['Failed', s.failedInvoices || 0],
        ['Disputed', s.disputedInvoices || 0],
        ['Active SaaS', s.activeSubscriptions || 0],
      ]
        .map(
          ([label, val]) =>
            `<div class="crm-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(val))}</strong></div>`,
        )
        .join('');
    }
    const canBill = can('crm');
    const invBody = document.querySelector('#invoices-table tbody');
    if (invBody) {
      invBody.innerHTML =
        (bundle.invoices || [])
          .map((inv) => {
            const actions = [];
            if (canBill && ['draft', 'unpaid', 'sent', 'failed'].includes(inv.status)) {
              actions.push(
                `<button type="button" class="btn btn-sm" data-checkout-inv="${escapeHtml(inv.id)}">Checkout link</button>`,
              );
            }
            if (canBill && inv.stripePaymentLinkUrl && inv.status !== 'paid') {
              actions.push(
                `<button type="button" class="btn btn-sm btn-ghost" data-copy-link="${escapeHtml(inv.stripePaymentLinkUrl)}">Copy link</button>`,
              );
            }
            if (canBill && (inv.status === 'paid' || inv.status === 'unpaid' || inv.status === 'failed')) {
              actions.push(
                `<button type="button" class="btn btn-sm btn-ghost" data-dispute-inv="${escapeHtml(inv.id)}">Mark disputed</button>`,
              );
            }
            if (canBill && ['draft', 'unpaid', 'failed', 'sent'].includes(inv.status)) {
              actions.push(
                `<button type="button" class="btn btn-sm btn-ghost" data-void-inv="${escapeHtml(inv.id)}">Void</button>`,
              );
            }
            actions.push(
              `<button type="button" class="btn btn-sm btn-ghost" data-open-deal="${escapeHtml(inv.dealId)}">Scope</button>`,
            );
            return `<tr>
              <td><strong>${escapeHtml(inv.label)}</strong></td>
              <td>${escapeHtml(dealTitle(inv.dealId))}</td>
              <td>${escapeHtml(inv.kind)}</td>
              <td>${moneyCents(inv.amountCents)}</td>
              <td>${statusChip(inv.status)}${inv.failureCode ? `<div class="meta">${escapeHtml(inv.failureCode)}</div>` : ''}</td>
              <td class="actions-cell">${actions.join(' ')}</td>
            </tr>`;
          })
          .join('') || '<tr><td colspan="6">No invoices yet — open a scope and create a payment schedule.</td></tr>';
    }
    const subBody = document.querySelector('#subscriptions-table tbody');
    if (subBody) {
      subBody.innerHTML =
        (bundle.subscriptions || [])
          .map(
            (sub) => `<tr>
              <td><strong>${escapeHtml(sub.label)}</strong></td>
              <td>${escapeHtml(dealTitle(sub.dealId))}</td>
              <td>${moneyCents(sub.amountCents)}/mo</td>
              <td>${statusChip(sub.status)}</td>
              <td>${escapeHtml((sub.graceEndsAt || '—').toString().slice(0, 10))}</td>
            </tr>`,
          )
          .join('') || '<tr><td colspan="5">No SaaS subscriptions yet.</td></tr>';
    }
  }

  function renderPipeline() {
    renderStats();
    const board = $('pipeline-board');
    if (!board) return;
    const stages = bundle.stages.length
      ? bundle.stages
      : [
          {id: 'inquiry', label: 'Inquiry'},
          {id: 'discovery', label: 'Discovery'},
          {id: 'sow', label: 'SOW'},
          {id: 'delivery', label: 'Delivery'},
          {id: 'lost', label: 'Lost'},
        ];
    board.innerHTML = stages
      .map((stage) => {
        const deals = bundle.deals.filter((d) => d.stage === stage.id);
        const cards = deals.length
          ? deals
              .map((d) => {
                const c = contactById(d.contactId);
                return `<button type="button" class="deal-card" data-open-deal="${escapeHtml(d.id)}">
                <strong>${escapeHtml(d.title)}</strong>
                <span class="meta">${escapeHtml(c ? c.name : '—')}</span>
                <span class="money">${money(d.estimate)}</span>
              </button>`;
              })
              .join('')
          : '<div class="empty-col">Empty</div>';
        return `<div class="pipeline-col" data-stage="${escapeHtml(stage.id)}">
          <div class="pipeline-col-head"><strong>${escapeHtml(stage.label)}</strong><span>${deals.length}</span></div>
          <div class="pipeline-col-body">${cards}</div>
        </div>`;
      })
      .join('');
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function shortDate(value) {
    const s = String(value || '');
    if (!s) return '';
    const d = new Date(s.length === 10 ? s + 'T12:00:00' : s);
    if (Number.isNaN(d.getTime())) return s.slice(0, 10);
    return d.toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'});
  }

  function lifecycleOf(c) {
    return (c.profile && c.profile.lifecycle) || (c.kind === 'prospect' ? 'prospect' : 'active');
  }

  function lifecycleLabel(id) {
    const row = LIFECYCLES.find(([key]) => key === id);
    return row ? row[1] : id;
  }

  function lifecycleChip(c) {
    const id = lifecycleOf(c);
    return `<span class="status-chip life-chip life-${escapeHtml(id)}">${escapeHtml(lifecycleLabel(id))}</span>`;
  }

  function followUpOf(c) {
    const dates = [c.profile && c.profile.nextFollowUp, c.callSummary && c.callSummary.callbackOn]
      .filter(Boolean)
      .map((d) => String(d).slice(0, 10))
      .sort();
    return dates[0] || '';
  }

  function callCount(c) {
    return Number(c.callSummary && c.callSummary.count) || 0;
  }

  function callLine(c) {
    const s = c.callSummary || {};
    if (s.open) return 'On the line now';
    if (!callCount(c)) return 'Not called yet';
    const label = CALL_LABELS[s.lastDisposition] || s.lastDisposition || 'Logged';
    return `${callCount(c)}× · ${label}${s.lastAt ? ' · ' + shortDate(s.lastAt) : ''}`;
  }

  function businessName(c) {
    return c.company || c.name || 'Unnamed business';
  }

  function safeUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
    try {
      const u = new URL(withScheme);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
    } catch (_) {
      return '';
    }
  }

  function customerHaystack(c) {
    const p = c.profile || {};
    return [
      c.name,
      c.company,
      c.email,
      c.phone,
      String(c.phone || '').replace(/\D/g, ''),
      c.city,
      c.state,
      c.address,
      c.website,
      c.notes,
      p.zip,
      p.industry,
      p.dmName,
      p.altPhone,
      ...(p.services || []).map((s) => s.name),
      ...(c.tags || []),
    ]
      .join(' ')
      .toLowerCase();
  }

  function matchesCustomerFilter(c, filter) {
    const life = lifecycleOf(c);
    const due = followUpOf(c);
    switch (filter) {
      case 'clients':
        return c.kind !== 'prospect';
      case 'prospects':
        return c.kind === 'prospect';
      case 'has_email':
        return Boolean((c.email || '').trim() || (c.profile && (c.profile.dmEmail || '').trim()));
      case 'called':
        return callCount(c) > 0;
      case 'not_called':
        return callCount(c) === 0 && !c.doNotCall && Boolean(c.phone);
      case 'followup':
        return Boolean(due) && due <= todayKey();
      case 'at_risk':
        return life === 'at_risk' || life === 'paused';
      case 'churned':
        return life === 'churned';
      case 'dnc':
        return Boolean(c.doNotCall);
      default:
        return true;
    }
  }

  function renderCustomerChrome() {
    const contacts = bundle.contacts || [];
    const count = (filter) => contacts.filter((c) => matchesCustomerFilter(c, filter)).length;
    const statsHost = $('customer-stats');
    if (statsHost) {
      statsHost.innerHTML = [
        ['clients', 'Clients', contacts.filter((c) => c.kind !== 'prospect' && lifecycleOf(c) === 'active').length],
        ['at_risk', 'At risk', count('at_risk')],
        ['followup', 'Follow-ups due', count('followup')],
        ['called', 'Called', count('called')],
        ['not_called', 'Not called yet', count('not_called')],
      ]
        .map(
          ([filter, label, val]) =>
            `<button type="button" class="crm-stat crm-stat-btn${customerFilter === filter ? ' is-active' : ''}" data-customer-filter="${filter}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(val))}</strong></button>`,
        )
        .join('');
    }
    const filtersHost = $('customer-filters');
    if (filtersHost) {
      filtersHost.innerHTML = CUSTOMER_FILTERS.filter(([id]) => id !== 'deleted' || can('crm'))
        .map(
          ([id, label]) =>
            `<button type="button" class="btn btn-sm${customerFilter === id ? ' btn-primary' : ' btn-ghost'}" data-customer-filter="${id}" aria-pressed="${customerFilter === id}">${escapeHtml(label)}${
              id === 'deleted' ? '' : ` <span class="filter-count">${id === 'all' ? contacts.length : count(id)}</span>`
            }</button>`,
        )
        .join('');
    }
  }

  async function renderDeletedCustomers(tb) {
    tb.innerHTML = '<tr><td colspan="8">Loading deleted profiles…</td></tr>';
    let archived = [];
    try {
      archived = (await api(null, {action: 'listArchived'})).archived || [];
    } catch (e) {
      tb.innerHTML = `<tr><td colspan="8">${escapeHtml(String(e.message || e))}</td></tr>`;
      return;
    }
    const q = customerQuery.toLowerCase();
    const rows = archived.filter((row) =>
      !q || [row.name, row.company, row.phone, row.reason].join(' ').toLowerCase().includes(q),
    );
    const isOwner = (actor?.role || 'owner') === 'owner';
    tb.innerHTML =
      rows
        .map((row) => {
          const parts = [
            row.counts.deals ? `${row.counts.deals} scope${row.counts.deals === 1 ? '' : 's'}` : '',
            row.counts.invoices ? `${row.counts.invoices} invoice${row.counts.invoices === 1 ? '' : 's'}` : '',
            row.counts.activities ? `${row.counts.activities} history` : '',
          ].filter(Boolean);
          return `<tr class="is-deleted">
            <td><strong>${escapeHtml(row.company || row.name)}</strong>${row.reason ? `<div class="meta">${escapeHtml(row.reason)}</div>` : ''}</td>
            <td><span class="status-chip life-chip life-churned">Deleted</span></td>
            <td>${escapeHtml(row.phone || '—')}</td>
            <td class="meta" colspan="4">Deleted ${escapeHtml(shortDate(row.deletedAt))} by ${escapeHtml(row.deletedBy || '—')} · ${escapeHtml(parts.join(' · ') || 'profile only')}</td>
            <td class="actions-cell">
              <button type="button" class="btn btn-sm" data-restore-contact="${escapeHtml(row.id)}" data-label="${escapeHtml(row.company || row.name)}">Restore</button>
              ${isOwner ? `<button type="button" class="btn btn-sm btn-ghost btn-danger-ghost" data-purge-contact="${escapeHtml(row.id)}" data-label="${escapeHtml(row.company || row.name)}">Delete forever</button>` : ''}
            </td>
          </tr>`;
        })
        .join('') || '<tr><td colspan="8">Nothing deleted. Deleted profiles land here and can be restored.</td></tr>';
  }

  function renderContacts() {
    renderCustomerChrome();
    const tb = document.querySelector('#contacts-table tbody');
    if (!tb) return;
    if (customerFilter === 'deleted') {
      renderDeletedCustomers(tb);
      return;
    }
    const q = customerQuery.toLowerCase();
    const today = todayKey();
    const rows = (bundle.contacts || []).filter(
      (c) => matchesCustomerFilter(c, customerFilter) && (!q || customerHaystack(c).includes(q)),
    );
    if (customerFilter === 'followup') rows.sort((a, b) => followUpOf(a).localeCompare(followUpOf(b)));
    const canEdit = can('crm');
    tb.innerHTML =
      rows
        .map((c) => {
          const p = c.profile || {};
          const due = followUpOf(c);
          const emailOnFile = (c.email || '').trim() || (p.dmEmail || '').trim();
          const sub = [c.company && c.name && c.name !== c.company ? c.name : '', p.industry].filter(Boolean).join(' · ');
          return `<tr data-open-contact="${escapeHtml(c.id)}">
            <td><strong>${escapeHtml(businessName(c))}</strong>${sub ? `<div class="meta">${escapeHtml(sub)}</div>` : ''}</td>
            <td>${lifecycleChip(c)}${c.doNotCall ? ' <span class="status-chip dnc">Do not call</span>' : ''}</td>
            <td>${escapeHtml(c.phone || '—')}</td>
            <td class="${emailOnFile ? '' : 'meta'}">${escapeHtml(emailOnFile || 'No email')}</td>
            <td>${escapeHtml([c.city, c.state].filter(Boolean).join(', ') || '—')}</td>
            <td class="${callCount(c) ? '' : 'meta'}">${escapeHtml(callLine(c))}</td>
            <td class="${due && due <= today ? 'due-now' : 'meta'}">${due ? escapeHtml(shortDate(due)) : '—'}</td>
            <td class="actions-cell">${
              canEdit
                ? `<button type="button" class="btn btn-sm" data-edit-contact="${escapeHtml(c.id)}">Edit</button>
                   <button type="button" class="btn btn-sm btn-ghost btn-danger-ghost" data-delete-contact="${escapeHtml(c.id)}">Delete</button>`
                : ''
            }</td>
          </tr>`;
        })
        .join('') ||
      `<tr><td colspan="8">${
        (bundle.contacts || []).length ? 'No profiles match this filter.' : 'No customers yet. Create the first profile.'
      }</td></tr>`;
  }

  function renderDeals() {
    const tb = document.querySelector('#deals-table tbody');
    if (!tb) return;
    tb.innerHTML = bundle.deals
      .map((d) => {
        const c = contactById(d.contactId);
        return `<tr data-open-deal="${escapeHtml(d.id)}">
        <td><strong>${escapeHtml(d.title)}</strong></td>
        <td>${escapeHtml(c ? c.name : '—')}</td>
        <td>${escapeHtml(stageLabel(d.stage))}</td>
        <td>${money(d.estimate)}</td>
        <td>${escapeHtml((d.updatedAt || '').slice(0, 10))}</td>
      </tr>`;
      })
      .join('') || '<tr><td colspan="5">No scopes yet.</td></tr>';
  }

  function renderActivity() {
    const host = $('activity-feed');
    if (!host) return;
    host.innerHTML = bundle.activities.length
      ? bundle.activities
          .map((a) => {
            const c = contactById(a.contactId);
            return `<article class="activity-item">
            <div class="activity-type">${escapeHtml(a.type)}${c ? ' · ' + escapeHtml(c.name) : ''}</div>
            <div class="activity-body">${escapeHtml(a.body)}</div>
            <div class="activity-when">${escapeHtml(a.createdAt || '')}</div>
          </article>`;
          })
          .join('')
      : '<div class="empty-col" style="padding:2rem">No activity yet.</div>';
  }

  function renderData() {
    const pre = $('data-health');
    if (!pre || !bundle.stats) return;
    pre.textContent = JSON.stringify(
      {
        updatedAt: bundle.stats.updatedAt,
        contacts: bundle.stats.contacts,
        deals: bundle.stats.deals,
        activities: bundle.stats.activities,
        payments: bundle.stats.payments,
        byStage: bundle.stats.byStage,
        pipelineValue: bundle.stats.pipelineValue,
        collectedValue: bundle.stats.collectedValue,
      },
      null,
      2,
    );
  }

  function openDrawer(title, html) {
    $('drawer-title').textContent = title;
    $('drawer-body').innerHTML = html;
    $('crm-drawer').classList.remove('is-profile');
    $('crm-drawer').hidden = false;
    $('drawer-body').scrollTop = 0;
  }

  function closeDrawer() {
    $('crm-drawer').hidden = true;
  }

  function openDeal(id) {
    const d = bundle.deals.find((x) => x.id === id);
    if (!d) return;
    const c = contactById(d.contactId);
    const stages = bundle.stages || [];
    const opts = stages
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}"${s.id === d.stage ? ' selected' : ''}>${escapeHtml(s.label)}</option>`,
      )
      .join('');
    const mods = (d.modules || [])
      .map((m) => `<li>${escapeHtml(m.title || m)}${m.price ? ' · ' + money(m.price) : ''}</li>`)
      .join('');
    const dealInvoices = (bundle.invoices || []).filter((i) => i.dealId === d.id && i.status !== 'void');
    const invRows = dealInvoices.length
      ? dealInvoices
          .map(
            (inv) => `<div class="pay-row">
              <div>
                <strong>${escapeHtml(inv.label)}</strong>
                <span class="meta">${escapeHtml(inv.kind)} · ${moneyCents(inv.amountCents)}</span>
              </div>
              <div>${statusChip(inv.status)}</div>
              <div class="pay-row-actions">
                ${
                  ['draft', 'unpaid', 'sent', 'failed'].includes(inv.status)
                    ? `<button type="button" class="btn btn-sm" data-checkout-inv="${escapeHtml(inv.id)}">Checkout</button>`
                    : ''
                }
                ${
                  inv.stripePaymentLinkUrl
                    ? `<button type="button" class="btn btn-sm btn-ghost" data-copy-link="${escapeHtml(inv.stripePaymentLinkUrl)}">Copy</button>`
                    : ''
                }
              </div>
            </div>`,
          )
          .join('')
      : '<p class="meta">No schedule yet — generate deposit / milestones / final (+ optional SaaS).</p>';
    openDrawer(
      d.title,
      `<div class="drawer-kv">
        <div><span>Contact</span><strong>${escapeHtml(c ? c.name + ' · ' + c.email : d.contactId)}</strong></div>
        <div><span>Estimate</span><strong>${money(d.estimate)}</strong></div>
        <div><span>Kickoff</span><strong>${escapeHtml(d.kickoff || '—')}</strong></div>
        <div><span>Stage</span>
          <select class="stage-select" id="deal-stage">${opts}</select>
        </div>
        <div><span>Onboarding</span><strong>${
          d.onboardingUnlockedAt
            ? 'Unlocked ' + escapeHtml(String(d.onboardingUnlockedAt).slice(0, 10))
            : 'Locked until deposit paid'
        }</strong></div>
        ${d.launchFrozen ? '<div><span>Launch</span><strong class="text-danger">Frozen (dispute)</strong></div>' : ''}
      </div>
      ${mods ? `<p class="section-kicker">Modules</p><ul>${mods}</ul>` : ''}
      ${d.brief ? `<p class="section-kicker">Brief</p><pre class="data-pre">${escapeHtml(d.brief)}</pre>` : ''}
      <p class="section-kicker">Client onboarding</p>
      <div class="pay-schedule" id="deal-onboard-block"></div>
      <div class="drawer-actions" style="margin-bottom:0.75rem">
        <button type="button" class="btn" id="deal-ensure-onboard">Ensure invite link</button>
        <button type="button" class="btn btn-primary" id="deal-send-welcome">Send welcome email</button>
        <button type="button" class="btn btn-ghost" id="deal-copy-onboard" hidden>Copy onboard link</button>
      </div>
      ${bundle.mailConfigured ? '' : '<p class="meta">Resend not configured — links still work; emails skip until RESEND_API_KEY is set.</p>'}
      <p class="section-kicker">Payment schedule</p>
      <div class="pay-schedule">${invRows}</div>
      <div class="form-grid two" style="margin-top:0.75rem">
        <div><label>Deposit %</label><input id="sched-deposit-pct" type="number" min="10" max="90" value="50" /></div>
        <div><label>SaaS $/mo (0 = skip)</label><input id="sched-saas" type="number" min="0" step="1" value="99" /></div>
      </div>
      <div class="drawer-actions">
        <button type="button" class="btn btn-primary" id="deal-save-stage">Save stage</button>
        <button type="button" class="btn" id="deal-make-schedule">Create / refresh schedule</button>
        <button type="button" class="btn" data-add-payment="${escapeHtml(d.id)}">Log payment</button>
        <button type="button" class="btn" data-add-note-deal="${escapeHtml(d.id)}">Add note</button>
        <button type="button" class="btn btn-ghost" data-open-contact="${escapeHtml(d.contactId)}">Open contact</button>
      </div>`,
    );
    $('deal-save-stage')?.addEventListener('click', async () => {
      const stage = $('deal-stage').value;
      try {
        await api(null, {action: 'setStage', dealId: d.id, stage});
        showToast('Stage updated');
        await refresh();
        openDeal(d.id);
      } catch (e) {
        showToast(String(e.message || e));
      }
    });
    $('deal-make-schedule')?.addEventListener('click', async () => {
      try {
        const depositPct = Number($('sched-deposit-pct')?.value) || 50;
        const saasMonthly = Number($('sched-saas')?.value) || 0;
        await api(null, {
          action: 'createPaymentSchedule',
          dealId: d.id,
          depositPct,
          saasMonthly,
        });
        showToast('Payment schedule ready');
        await refresh();
        openDeal(d.id);
      } catch (e) {
        showToast(String(e.message || e));
      }
    });

    const ob = (bundle.onboardings || []).find((o) => o.dealId === d.id);
    const obBlock = $('deal-onboard-block');
    if (obBlock) {
      obBlock.innerHTML = ob
        ? `<div class="pay-row">
            <div>
              <strong>${escapeHtml(ob.status)}</strong>
              <span class="meta">${escapeHtml(String(ob.completionPct || 0))}% · invited ${escapeHtml(
                (ob.invitedAt || '—').toString().slice(0, 10),
              )}</span>
            </div>
            <div>${statusChip(ob.status)}</div>
          </div>`
        : '<p class="meta">No questionnaire yet — Ensure invite link or wait for deposit paid.</p>';
    }
    let onboardLink = ob?.url || '';
    const copyBtn = $('deal-copy-onboard');
    if (copyBtn && onboardLink) {
      copyBtn.hidden = false;
      copyBtn.onclick = () => {
        navigator.clipboard
          ?.writeText(onboardLink)
          .then(() => showToast('Onboard link copied'))
          .catch(() => showToast(onboardLink));
      };
    }
    $('deal-ensure-onboard')?.addEventListener('click', async () => {
      try {
        const data = await api(null, {action: 'ensureOnboarding', dealId: d.id});
        onboardLink = data.url || '';
        showToast('Onboard link ready');
        await refresh();
        openDeal(d.id);
      } catch (e) {
        showToast(String(e.message || e));
      }
    });
    $('deal-send-welcome')?.addEventListener('click', async () => {
      try {
        const data = await api(null, {action: 'sendWelcomeEmail', dealId: d.id});
        onboardLink = data.url || onboardLink;
        showToast(
          data.mail?.skipped ? 'Invite ready (email skipped — no Resend key)' : 'Welcome email sent',
        );
        await refresh();
        openDeal(d.id);
      } catch (e) {
        showToast(String(e.message || e));
      }
    });
  }

  async function createCheckoutForInvoice(invoiceId) {
    const data = await api(null, {action: 'createInvoiceCheckout', invoiceId});
    const url = data.checkoutUrl || data.invoice?.stripePaymentLinkUrl;
    if (url) {
      try {
        await navigator.clipboard.writeText(url);
        showToast('Checkout link copied');
      } catch (_) {
        showToast(url);
      }
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      showToast('Checkout created');
    }
    await refresh();
  }

  function kvRows(rows) {
    const shown = rows.filter(([, value]) => value != null && String(value).trim() !== '');
    if (!shown.length) return '<p class="meta">Nothing saved yet.</p>';
    return `<div class="profile-kv">${shown
      .map(([label, value, isHtml]) => `<div><span>${escapeHtml(label)}</span><strong>${isHtml ? value : escapeHtml(value)}</strong></div>`)
      .join('')}</div>`;
  }

  function linkOrText(value) {
    const href = safeUrl(value);
    return href
      ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(String(value).replace(/^https?:\/\//i, ''))}</a>`
      : escapeHtml(value);
  }

  function openContact(id) {
    const c = bundle.contacts.find((x) => x.id === id);
    if (!c) return;
    const p = c.profile || {};
    const deals = bundle.deals.filter((d) => d.contactId === id);
    const history = (bundle.activities || []).filter((a) => a.contactId === id).slice(0, 15);
    const addressLine = [c.address, c.city, [c.state, p.zip].filter(Boolean).join(' '), p.country].filter(Boolean).join(', ');
    const mapsHref = addressLine
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLine)}`
      : '';
    const services = p.services || [];
    const due = followUpOf(c);
    const canEdit = can('crm');

    openDrawer(
      businessName(c),
      `<div class="profile-head">
        ${lifecycleChip(c)}
        ${lifecycleOf(c) === 'prospect' ? '' : `<span class="status-chip">${escapeHtml(c.kind === 'prospect' ? 'Prospect' : 'Client')}</span>`}
        ${c.doNotCall ? '<span class="status-chip dnc">Do not call</span>' : ''}
        ${p.industry ? `<span class="meta">${escapeHtml(p.industry)}</span>` : ''}
      </div>
      <div class="profile-callbar ${callCount(c) ? '' : 'is-fresh'}">
        <strong>${escapeHtml(callLine(c))}</strong>
        ${due ? `<span class="${due <= todayKey() ? 'due-now' : 'meta'}">Follow up ${escapeHtml(shortDate(due))}</span>` : ''}
        ${
          canEdit
            ? `<label class="check-row called-check${c.called ? ' is-on' : ''}"><input type="checkbox" data-profile-called="${escapeHtml(c.id)}"${c.called ? ' checked' : ''} /> Called${
                c.called && c.calledBy
                  ? ` <span class="meta">by ${escapeHtml(c.calledBy.name || '')}${c.calledAt ? ` · ${escapeHtml(shortDate(c.calledAt))}` : ''}</span>`
                  : ''
              }</label>`
            : ''
        }
      </div>
      <div class="drawer-actions profile-actions">
        ${can('calls') && c.phone && !c.doNotCall ? `<button type="button" class="btn btn-primary" data-call-contact="${escapeHtml(c.id)}">Call</button>` : ''}
        ${canEdit ? `<button type="button" class="btn" data-edit-contact="${escapeHtml(c.id)}">Edit profile</button>` : ''}
        ${c.kind === 'prospect' && canEdit ? `<button type="button" class="btn" data-promote-contact="${escapeHtml(c.id)}">Make client</button>` : ''}
        ${canEdit ? `<button type="button" class="btn" data-book-consult="${escapeHtml(c.id)}">Book consultation</button>` : ''}
        ${canEdit ? `<button type="button" class="btn" data-book-discovery="${escapeHtml(c.id)}">Book free discovery call</button>` : ''}
        ${canEdit && !c.emailOptOut ? `<button type="button" class="btn btn-ghost" data-send-info="${escapeHtml(c.id)}">Send info email</button>` : ''}
        ${canEdit && !c.emailOptOut && !c.doNotCall ? `<button type="button" class="btn btn-ghost" data-first-touch="${escapeHtml(c.id)}">First-touch email</button>` : ''}
        ${canEdit ? `<button type="button" class="btn btn-primary" data-sprint-deposit="${escapeHtml(c.id)}">Send $750 sprint deposit</button>` : ''}
        ${
          canEdit && c.nurture?.status === 'active'
            ? `<button type="button" class="btn btn-ghost" data-nurture-stop="${escapeHtml(c.id)}">Stop follow-up emails</button>`
            : canEdit && c.email && !c.emailOptOut && !c.doNotCall && c.nurture?.status !== 'completed'
              ? `<button type="button" class="btn btn-ghost" data-nurture-start="${escapeHtml(c.id)}" title="Only for leads who replied, asked for info, or talked with you">Start follow-up emails</button>`
              : ''
        }
        ${
          canEdit && c.email && !c.emailOptOut
            ? `<button type="button" class="btn btn-ghost" data-replied="${escapeHtml(c.id)}" data-replied-interested="1">Replied: interested</button>
               <button type="button" class="btn btn-ghost" data-replied="${escapeHtml(c.id)}" data-replied-interested="0">Replied: not interested</button>`
            : ''
        }
        ${canEdit ? `<button type="button" class="btn" data-new-deal-for="${escapeHtml(c.id)}">New scope</button>` : ''}
        <button type="button" class="btn" data-add-note-contact="${escapeHtml(c.id)}">Add note</button>
      </div>
      ${c.emailBounced ? '<p class="meta due-now">Email to this address bounced or its domain cannot receive mail. Fix the address in Edit profile, or call.</p>' : ''}
      ${
        c.nurture
          ? `<p class="meta">Sprint follow-up emails: ${
              c.nurture.status === 'active'
                ? `email ${c.nurture.step + 1} of 3 goes out ${escapeHtml(shortDate(c.nurture.nextAt))}${c.nurture.lastError ? ' · last try failed, will retry' : ''}`
                : c.nurture.status === 'completed'
                  ? 'all 3 sent'
                  : `stopped (${escapeHtml(String(c.nurture.stopReason || '').replace(/_/g, ' '))})`
            }</p>`
          : ''
      }

      ${window.T3KNO_CAL ? window.T3KNO_CAL.profileSection(c.id) : ''}

      <section class="profile-section">
        <p class="section-kicker">Business</p>
        ${kvRows([
          ['Business name', c.company],
          ['Legal name', p.legalName],
          ['Industry', p.industry],
          ['In business', p.yearsInBusiness ? `${p.yearsInBusiness} yrs` : ''],
          ['Employees', p.employees],
          ['License', p.license],
          ['Hours', p.hours],
          ['Service area', p.serviceArea],
          ['Source', c.source],
        ])}
      </section>

      <section class="profile-section">
        <p class="section-kicker">Contact</p>
        ${kvRows([
          ['Primary contact', c.name && c.name !== c.company ? c.name : ''],
          ['Phone', c.phone ? `<a href="tel:${escapeHtml(String(c.phone).replace(/[^\d+]/g, ''))}">${escapeHtml(c.phone)}</a>` : '', true],
          ['Alt phone', p.altPhone],
          ['Email', c.email ? `<a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a>` : '', true],
          ['Prefers', p.preferredChannel],
          ['Best time', p.bestTimeToCall],
          ['Decision maker', [p.dmName, p.dmTitle].filter(Boolean).join(' · ')],
          ['DM phone', p.dmPhone],
          ['DM email', p.dmEmail ? `<a href="mailto:${escapeHtml(p.dmEmail)}">${escapeHtml(p.dmEmail)}</a>` : '', true],
        ])}
      </section>

      <section class="profile-section">
        <p class="section-kicker">Location</p>
        ${kvRows([
          ['Address', addressLine ? `${escapeHtml(addressLine)} · <a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener">Map</a>` : '', true],
          ['Time zone', c.timezone],
        ])}
      </section>

      <section class="profile-section">
        <p class="section-kicker">Services &amp; rates (${services.length})</p>
        ${
          services.length
            ? `<table class="crm-table services-table"><thead><tr><th>Service</th><th>Rate</th><th>Notes</th></tr></thead><tbody>${services
                .map(
                  (s) =>
                    `<tr><td>${escapeHtml(s.name)}</td><td>${escapeHtml([s.rate ? (/^\d/.test(s.rate) ? '$' + s.rate : s.rate) : '', s.unit ? '/ ' + s.unit : ''].filter(Boolean).join(' ') || '—')}</td><td class="meta">${escapeHtml(s.notes || '')}</td></tr>`,
                )
                .join('')}</tbody></table>`
            : '<p class="meta">No services listed yet.</p>'
        }
      </section>

      <section class="profile-section">
        <p class="section-kicker">Online</p>
        ${kvRows([
          ['Website', c.website ? linkOrText(c.website) : '', true],
          ['Built on', p.websitePlatform],
          ['Google listing', p.googleBusiness ? linkOrText(p.googleBusiness) : '', true],
          ['Facebook', p.facebook ? linkOrText(p.facebook) : '', true],
          ['Instagram', p.instagram ? linkOrText(p.instagram) : '', true],
          ['LinkedIn', p.linkedin ? linkOrText(p.linkedin) : '', true],
        ])}
      </section>

      <section class="profile-section">
        <p class="section-kicker">Retention</p>
        ${kvRows([
          ['Status', lifecycleLabel(lifecycleOf(c))],
          ['Next follow-up', p.nextFollowUp ? shortDate(p.nextFollowUp) : ''],
          ['Renewal', p.renewalOn ? shortDate(p.renewalOn) : ''],
          ['Monthly value', p.monthlyValue ? money(p.monthlyValue) : ''],
          ['Satisfaction', p.satisfaction ? `${p.satisfaction} / 5` : ''],
          ['Goals', p.goals],
          ['Pain points', p.painPoints],
          ['Competitors', p.competitors],
          ['Tags', (c.tags || []).join(', ')],
        ])}
      </section>

      ${c.notes ? `<section class="profile-section"><p class="section-kicker">Notes</p><p class="profile-notes">${escapeHtml(c.notes)}</p></section>` : ''}

      <section class="profile-section">
        <p class="section-kicker">Scopes (${deals.length})</p>
        <div class="pipeline-col-body">
          ${
            deals
              .map(
                (d) =>
                  `<button type="button" class="deal-card" data-open-deal="${escapeHtml(d.id)}"><strong>${escapeHtml(d.title)}</strong><span class="meta">${escapeHtml(stageLabel(d.stage))}</span><span class="money">${money(d.estimate)}</span></button>`,
              )
              .join('') || '<div class="empty-col">No scopes</div>'
          }
        </div>
      </section>

      <section class="profile-section">
        <p class="section-kicker">History</p>
        ${
          history.length
            ? `<div class="profile-history">${history
                .map((a) => {
                  const label =
                    a.type === 'call'
                      ? `Call · ${CALL_LABELS[a.meta && a.meta.status === 'open' ? 'open' : a.meta && a.meta.disposition] || 'logged'}`
                      : a.type === 'called_mark'
                        ? 'Called'
                        : a.type.replaceAll('_', ' ');
                  return `<div class="profile-history-row"><span class="activity-type">${escapeHtml(label)}</span><span>${escapeHtml(a.body)}</span><span class="activity-when">${escapeHtml(shortDate(a.createdAt))}</span></div>`;
                })
                .join('')}</div>`
            : '<p class="meta">No history yet.</p>'
        }
      </section>

      ${
        canEdit
          ? `<div class="drawer-actions profile-danger">
              <button type="button" class="btn btn-ghost" data-dnc-contact="${escapeHtml(c.id)}">${c.doNotCall ? 'Allow calls' : 'Mark do not call'}</button>
              <button type="button" class="btn btn-ghost btn-danger-ghost" data-delete-contact="${escapeHtml(c.id)}">Delete profile</button>
            </div>`
          : ''
      }`,
    );
    $('crm-drawer')?.classList.add('is-profile');
  }

  function closeForm() {
    $('form-modal').hidden = true;
    $('form-modal').querySelector('.modal')?.classList.remove('modal-wide');
  }

  /** onSubmit may return false to keep the form open (e.g. the user backed out of a confirmation). */
  function openForm(title, sub, fieldsHtml, onSubmit, opts = {}) {
    $('form-title').textContent = title;
    $('form-sub').textContent = sub;
    $('form-modal').querySelector('.modal')?.classList.toggle('modal-wide', Boolean(opts.wide));
    $('form-body').innerHTML =
      fieldsHtml +
      `<div class="modal-actions" style="margin-top:1rem">
        <button type="button" class="btn btn-ghost" id="form-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="form-submit">${escapeHtml(opts.submitLabel || 'Save')}</button>
      </div>`;
    $('form-modal').hidden = false;
    $('form-body').scrollTop = 0;
    $('form-cancel').onclick = closeForm;
    $('form-submit').onclick = async () => {
      const btn = $('form-submit');
      btn.disabled = true;
      try {
        const result = await onSubmit();
        if (result === false) return;
        closeForm();
        await refresh();
        if (typeof opts.after === 'function') opts.after(result);
      } catch (e) {
        showToast(sayCrmError(e));
      } finally {
        btn.disabled = false;
      }
    };
  }

  function sayCrmError(e) {
    const msg = String((e && e.message) || e || '');
    const known = {
      name_and_email_required: 'Clients need a contact name and an email.',
      prospect_company_and_phone_or_website: 'Prospects need a business name plus a phone or a website.',
      owner_required_for_paid_contact: 'This customer has payments on file. Only the owner can delete it.',
      paid_records_cannot_be_purged: 'Paid records cannot be deleted forever. Keep it in Deleted.',
      archive_not_found: 'That deleted profile is already gone.',
      contact_not_found: 'That profile no longer exists. Refresh and try again.',
      forbidden: 'Your role cannot do that.',
    };
    if (known[msg]) return known[msg];
    return window.T3KNO_CAL ? window.T3KNO_CAL.sayError(msg) : msg;
  }

  function confirmDialog({title, sub = '', body = '', confirmLabel = 'Confirm', danger = false, typeToConfirm = ''}) {
    return new Promise((resolve) => {
      const modal = $('confirm-modal');
      const ok = $('confirm-ok');
      const cancel = $('confirm-cancel');
      const wrap = $('confirm-type-wrap');
      const input = $('confirm-type');
      $('confirm-title').textContent = title;
      $('confirm-sub').textContent = sub;
      $('confirm-body').innerHTML = body;
      ok.textContent = confirmLabel;
      ok.classList.toggle('btn-danger', danger);
      ok.classList.toggle('btn-primary', !danger);
      wrap.hidden = !typeToConfirm;
      input.value = '';
      const typed = () => input.value.trim().toLowerCase() === typeToConfirm.trim().toLowerCase();
      ok.disabled = Boolean(typeToConfirm);
      input.oninput = () => {
        ok.disabled = !typed();
      };
      if (typeToConfirm) $('confirm-type-label').textContent = `Type “${typeToConfirm}” to confirm`;
      const finish = (value) => {
        modal.hidden = true;
        document.removeEventListener('keydown', onKey, true);
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          finish(false);
        } else if (e.key === 'Enter' && !ok.disabled && document.activeElement !== cancel) {
          e.preventDefault();
          finish(true);
        }
      };
      ok.onclick = () => finish(true);
      cancel.onclick = () => finish(false);
      modal.onclick = (e) => {
        if (e.target === modal) finish(false);
      };
      document.addEventListener('keydown', onKey, true);
      modal.hidden = false;
      (typeToConfirm ? input : cancel).focus();
    });
  }

  const PROFILE_TEXT = [
    'legalName',
    'industry',
    'yearsInBusiness',
    'employees',
    'hours',
    'serviceArea',
    'license',
    'zip',
    'country',
    'altPhone',
    'preferredChannel',
    'bestTimeToCall',
    'dmName',
    'dmTitle',
    'dmEmail',
    'dmPhone',
    'facebook',
    'instagram',
    'linkedin',
    'googleBusiness',
    'websitePlatform',
    'nextFollowUp',
    'renewalOn',
    'monthlyValue',
    'satisfaction',
    'competitors',
    'painPoints',
    'goals',
  ];

  const FIELD_LABELS = {
    kind: 'Type',
    company: 'Business name',
    name: 'Contact name',
    email: 'Email',
    phone: 'Phone',
    website: 'Website',
    address: 'Street address',
    city: 'City',
    state: 'State',
    notes: 'Notes',
    tags: 'Tags',
    doNotCall: 'Do not call',
    emailOptOut: 'No marketing email',
    lifecycle: 'Status',
    services: 'Services & rates',
    legalName: 'Legal name',
    industry: 'Industry',
    yearsInBusiness: 'Years in business',
    employees: 'Employees',
    hours: 'Hours',
    serviceArea: 'Service area',
    license: 'License',
    zip: 'ZIP',
    country: 'Country',
    altPhone: 'Alt phone',
    preferredChannel: 'Preferred channel',
    bestTimeToCall: 'Best time to call',
    dmName: 'Decision maker',
    dmTitle: 'DM title',
    dmEmail: 'DM email',
    dmPhone: 'DM phone',
    facebook: 'Facebook',
    instagram: 'Instagram',
    linkedin: 'LinkedIn',
    googleBusiness: 'Google listing',
    websitePlatform: 'Website platform',
    nextFollowUp: 'Next follow-up',
    renewalOn: 'Renewal',
    monthlyValue: 'Monthly value',
    satisfaction: 'Satisfaction',
    competitors: 'Competitors',
    painPoints: 'Pain points',
    goals: 'Goals',
  };

  function pf(id, label, value, type = 'text', extra = '') {
    return `<div><label for="pf-${id}">${escapeHtml(label)}</label><input id="pf-${id}" type="${type}" value="${escapeHtml(value ?? '')}" ${extra} /></div>`;
  }

  function pSelect(id, label, value, options) {
    return `<div><label for="pf-${id}">${escapeHtml(label)}</label><select id="pf-${id}" class="stage-select">${options
      .map(([v, l]) => `<option value="${escapeHtml(v)}"${String(value ?? '') === v ? ' selected' : ''}>${escapeHtml(l)}</option>`)
      .join('')}</select></div>`;
  }

  function serviceRowHtml(s = {}) {
    return `<div class="service-row">
      <input type="text" class="svc-name" placeholder="Service (e.g. AC tune-up)" value="${escapeHtml(s.name || '')}" aria-label="Service" />
      <input type="text" class="svc-rate" placeholder="Rate (e.g. 129)" value="${escapeHtml(s.rate || '')}" aria-label="Rate" />
      <input type="text" class="svc-unit" placeholder="Per (job, hr, mo)" value="${escapeHtml(s.unit || '')}" aria-label="Per" />
      <input type="text" class="svc-notes" placeholder="Notes" value="${escapeHtml(s.notes || '')}" aria-label="Notes" />
      <button type="button" class="icon-btn svc-remove" aria-label="Remove service">×</button>
    </div>`;
  }

  function profileFormHtml(c) {
    const p = c.profile || {};
    const kind = c.kind || 'prospect';
    return `<div class="profile-form">
      <fieldset class="form-section">
        <legend>Business</legend>
        <div class="form-grid two">
          ${pf('company', 'Business name *', c.company)}
          ${pSelect('kind', 'Type', kind, [['prospect', 'Prospect'], ['client', 'Client']])}
          ${pSelect('lifecycle', 'Status', p.lifecycle || '', [['', 'Automatic'], ...LIFECYCLES])}
          ${pf('industry', 'Industry / trade', p.industry, 'text', 'placeholder="HVAC, dental, roofing…"')}
          ${pf('legalName', 'Legal name', p.legalName)}
          ${pf('license', 'License #', p.license)}
          ${pf('yearsInBusiness', 'Years in business', p.yearsInBusiness, 'number', 'min="0" step="1"')}
          ${pf('employees', 'Employees', p.employees, 'text', 'placeholder="e.g. 5–10"')}
          ${pf('hours', 'Hours', p.hours, 'text', 'placeholder="Mon–Fri 8–5"')}
          ${pf('serviceArea', 'Service area', p.serviceArea, 'text', 'placeholder="Cities or radius"')}
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend>Contact</legend>
        <div class="form-grid two">
          ${pf('name', 'Contact name', c.name && c.name !== c.company ? c.name : '')}
          ${pf('email', 'Email', c.email, 'email')}
          ${pf('phone', 'Phone', c.phone, 'tel')}
          ${pf('altPhone', 'Alt phone', p.altPhone, 'tel')}
          ${pSelect('preferredChannel', 'Prefers', p.preferredChannel || '', [['', '—'], ['phone', 'Phone'], ['email', 'Email'], ['text', 'Text'], ['in person', 'In person']])}
          ${pf('bestTimeToCall', 'Best time to call', p.bestTimeToCall, 'text', 'placeholder="Tue–Thu mornings"')}
          ${pf('dmName', 'Decision maker', p.dmName)}
          ${pf('dmTitle', 'DM title', p.dmTitle, 'text', 'placeholder="Owner, office manager…"')}
          ${pf('dmPhone', 'DM phone', p.dmPhone, 'tel')}
          ${pf('dmEmail', 'DM email', p.dmEmail, 'email')}
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend>Location</legend>
        <div class="form-grid two">
          <div class="span-2">${pf('address', 'Street address', c.address)}</div>
          ${pf('city', 'City', c.city)}
          ${pf('state', 'State', c.state, 'text', 'maxlength="2" placeholder="OR"')}
          ${pf('zip', 'ZIP', p.zip, 'text', 'inputmode="numeric" maxlength="10"')}
          ${pf('country', 'Country', p.country || 'US')}
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend>Services &amp; rates</legend>
        <div class="service-head"><span>Service</span><span>Rate</span><span>Per</span><span>Notes</span><span></span></div>
        <div id="pf-services">${(p.services && p.services.length ? p.services : [{}]).map(serviceRowHtml).join('')}</div>
        <button type="button" class="btn btn-sm" id="pf-add-service">Add service</button>
      </fieldset>

      <fieldset class="form-section">
        <legend>Online</legend>
        <div class="form-grid two">
          ${pf('website', 'Website', c.website, 'url', 'placeholder="https://"')}
          ${pf('websitePlatform', 'Built on', p.websitePlatform, 'text', 'placeholder="Wix, WordPress, none…"')}
          ${pf('googleBusiness', 'Google listing', p.googleBusiness, 'url')}
          ${pf('facebook', 'Facebook', p.facebook, 'url')}
          ${pf('instagram', 'Instagram', p.instagram, 'url')}
          ${pf('linkedin', 'LinkedIn', p.linkedin, 'url')}
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend>Retention</legend>
        <div class="form-grid two">
          ${pf('nextFollowUp', 'Next follow-up', p.nextFollowUp, 'date')}
          ${pf('renewalOn', 'Renewal date', p.renewalOn, 'date')}
          ${pf('monthlyValue', 'Monthly value (USD)', p.monthlyValue, 'number', 'min="0" step="1"')}
          ${pSelect('satisfaction', 'Satisfaction', p.satisfaction || '', [['', '—'], ['5', '5 · Delighted'], ['4', '4 · Happy'], ['3', '3 · Neutral'], ['2', '2 · Unhappy'], ['1', '1 · Ready to leave']])}
        </div>
        <div class="form-grid" style="margin-top:0.85rem">
          <div><label for="pf-goals">Goals</label><textarea id="pf-goals" rows="2">${escapeHtml(p.goals || '')}</textarea></div>
          <div><label for="pf-painPoints">Pain points</label><textarea id="pf-painPoints" rows="2">${escapeHtml(p.painPoints || '')}</textarea></div>
          ${pf('competitors', 'Competitors', p.competitors)}
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend>Notes</legend>
        <div class="form-grid">
          <div><label for="pf-notes">Notes</label><textarea id="pf-notes" rows="3">${escapeHtml(c.notes || '')}</textarea></div>
          ${pf('tags', 'Tags (comma-separated)', (c.tags || []).join(', '))}
          <label class="check-row"><input id="pf-doNotCall" type="checkbox"${c.doNotCall ? ' checked' : ''} /> Do not call</label>
          <label class="check-row"><input id="pf-emailOptOut" type="checkbox"${c.emailOptOut ? ' checked' : ''} /> No info / follow-up emails (they replied "no thanks")</label>
        </div>
      </fieldset>
      ${c.id ? '' : '<label class="check-row"><input id="pf-open-deal" type="checkbox" /> Also open an Inquiry scope</label>'}
    </div>`;
  }

  function wireProfileForm() {
    const list = $('pf-services');
    $('pf-add-service')?.addEventListener('click', () => {
      list.insertAdjacentHTML('beforeend', serviceRowHtml());
      list.lastElementChild?.querySelector('.svc-name')?.focus();
    });
    list?.addEventListener('click', (e) => {
      const btn = e.target.closest('.svc-remove');
      if (!btn) return;
      const row = btn.closest('.service-row');
      if (list.children.length > 1) row.remove();
      else row.querySelectorAll('input').forEach((input) => (input.value = ''));
    });
  }

  function readProfileForm() {
    const val = (id) => ($(`pf-${id}`)?.value || '').trim();
    const profile = {};
    for (const key of PROFILE_TEXT) profile[key] = val(key);
    profile.lifecycle = val('lifecycle');
    profile.services = [...document.querySelectorAll('#pf-services .service-row')]
      .map((row) => ({
        name: row.querySelector('.svc-name').value.trim(),
        rate: row.querySelector('.svc-rate').value.trim(),
        unit: row.querySelector('.svc-unit').value.trim(),
        notes: row.querySelector('.svc-notes').value.trim(),
      }))
      .filter((s) => s.name);
    const company = val('company');
    return {
      kind: val('kind') === 'client' ? 'client' : 'prospect',
      company,
      name: val('name') || company,
      email: val('email'),
      phone: val('phone'),
      website: val('website'),
      address: val('address'),
      city: val('city'),
      state: val('state').toUpperCase(),
      notes: ($('pf-notes')?.value || '').trim(),
      tags: val('tags')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      doNotCall: Boolean($('pf-doNotCall')?.checked),
      emailOptOut: Boolean($('pf-emailOptOut')?.checked),
      profile,
    };
  }

  function validateProfile(next) {
    if (!next.company) return 'Business name is required.';
    if (next.kind === 'client' && (!next.email || !next.name)) return 'Clients need a contact name and an email.';
    if (next.kind === 'prospect' && !next.phone && !next.website) return 'Add a phone or a website for this prospect.';
    return '';
  }

  function show(value) {
    if (Array.isArray(value)) {
      if (!value.length) return '—';
      if (typeof value[0] === 'object') return value.map((s) => s.name + (s.rate ? ` ${s.rate}` : '')).join(', ');
      return value.join(', ');
    }
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    const s = String(value ?? '').trim();
    return s ? (s.length > 60 ? s.slice(0, 57) + '…' : s) : '—';
  }

  function profileChanges(before, next) {
    const changes = [];
    const top = ['kind', 'company', 'name', 'email', 'phone', 'website', 'address', 'city', 'state', 'notes', 'tags', 'doNotCall', 'emailOptOut'];
    for (const key of top) {
      const a = key === 'tags' ? before.tags || [] : key === 'doNotCall' || key === 'emailOptOut' ? Boolean(before[key]) : before[key] ?? '';
      const b = next[key];
      if (JSON.stringify(a) !== JSON.stringify(b)) changes.push([key, a, b]);
    }
    const bp = before.profile || {};
    for (const key of [...PROFILE_TEXT, 'lifecycle']) {
      if (String(bp[key] ?? '') !== String(next.profile[key] ?? '')) changes.push([key, bp[key] ?? '', next.profile[key]]);
    }
    const strip = (rows) => (rows || []).map((s) => ({name: s.name, rate: s.rate || '', unit: s.unit || '', notes: s.notes || ''}));
    if (JSON.stringify(strip(bp.services)) !== JSON.stringify(strip(next.profile.services))) {
      changes.push(['services', bp.services || [], next.profile.services]);
    }
    return changes;
  }

  function formProfile(contactId, defaults = {}) {
    const existing = contactId ? contactById(contactId) : null;
    const base = existing || {kind: defaults.kind || 'prospect', source: 'manual', profile: {}};
    openForm(
      existing ? `Edit ${businessName(existing)}` : 'New customer profile',
      existing ? 'Changes are confirmed before they save' : 'Business name, plus a phone or website for prospects. Clients also need an email.',
      profileFormHtml(base),
      async () => {
        const next = readProfileForm();
        const problem = validateProfile(next);
        if (problem) {
          showToast(problem);
          return false;
        }
        if (existing) {
          const changes = profileChanges(existing, next);
          if (!changes.length) {
            showToast('No changes to save');
            return false;
          }
          const ok = await confirmDialog({
            title: `Save changes to ${businessName(existing)}?`,
            sub: `${changes.length} field${changes.length === 1 ? '' : 's'} changed`,
            body: `<table class="crm-table change-table"><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>${changes
              .map(
                ([key, a, b]) =>
                  `<tr><td>${escapeHtml(FIELD_LABELS[key] || key)}</td><td class="meta">${escapeHtml(show(a))}</td><td>${escapeHtml(show(b))}</td></tr>`,
              )
              .join('')}</tbody></table>`,
            confirmLabel: 'Save changes',
          });
          if (!ok) return false;
          await api(null, {action: 'upsertContact', contact: {id: existing.id, ...next}});
          showToast('Profile saved');
          return {id: existing.id};
        }
        const saved = await api(null, {action: 'upsertContact', contact: {...next, source: 'manual'}});
        if ($('pf-open-deal')?.checked && saved.contact) {
          await api(null, {
            action: 'upsertDeal',
            deal: {
              contactId: saved.contact.id,
              title: `Scope · ${saved.contact.company || saved.contact.name}`,
              stage: 'inquiry',
              estimate: 0,
            },
          });
        }
        showToast('Profile created');
        return {id: saved.contact && saved.contact.id};
      },
      {
        wide: true,
        submitLabel: existing ? 'Review & save' : 'Create profile',
        after: (result) => {
          if (result && result.id) openContact(result.id);
        },
      },
    );
    wireProfileForm();
    $('pf-company')?.focus();
  }

  async function deleteContactFlow(contactId) {
    const c = contactById(contactId);
    if (!c) return;
    const deals = bundle.deals.filter((d) => d.contactId === c.id).length;
    const invoices = (bundle.invoices || []).filter((i) => i.contactId === c.id);
    const paid = invoices.filter((i) => i.status === 'paid').length + (bundle.payments || []).filter((p) => p.contactId === c.id).length;
    const name = businessName(c);
    const heavy = deals > 0 || invoices.length > 0;
    const tied = [
      deals ? `${deals} scope${deals === 1 ? '' : 's'}` : '',
      invoices.length ? `${invoices.length} invoice${invoices.length === 1 ? '' : 's'}` : '',
      callCount(c) ? `${callCount(c)} logged call${callCount(c) === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    const ok = await confirmDialog({
      title: `Delete ${name}?`,
      sub: 'Moves to Customers → Deleted. You can restore it.',
      body: `<p>The profile${tied.length ? `, plus its ${escapeHtml(tied.join(', '))},` : ''} leaves every list, queue, and report until someone restores it.</p>
        ${paid && (actor?.role || 'owner') !== 'owner' ? '<p class="text-danger">This customer has payments on file. Only the owner can delete it.</p>' : ''}
        <label for="confirm-reason">Reason (optional)</label>
        <input type="text" id="confirm-reason" placeholder="Duplicate, out of business, asked to be removed…" />`,
      confirmLabel: 'Delete profile',
      danger: true,
      typeToConfirm: heavy ? name : '',
    });
    if (!ok) return;
    const reason = ($('confirm-reason')?.value || '').trim();
    try {
      await api(null, {action: 'archiveContact', contactId: c.id, reason});
      closeDrawer();
      showToast(`${name} deleted. Restore it from Customers → Deleted.`);
      await refresh();
    } catch (e) {
      showToast(sayCrmError(e));
    }
  }

  async function restoreContactFlow(trashId, label) {
    const ok = await confirmDialog({
      title: `Restore ${label}?`,
      sub: 'Puts the profile and everything tied to it back',
      body: '<p>Scopes, invoices, notes, and call history return exactly as they were.</p>',
      confirmLabel: 'Restore',
    });
    if (!ok) return;
    try {
      const data = await api(null, {action: 'restoreContact', trashId});
      showToast(`${label} restored`);
      customerFilter = 'all';
      await refresh();
      if (data.contact) openContact(data.contact.id);
    } catch (e) {
      showToast(sayCrmError(e));
    }
  }

  async function purgeContactFlow(trashId, label) {
    const ok = await confirmDialog({
      title: `Delete ${label} forever?`,
      sub: 'This cannot be undone',
      body: '<p>The profile and its history are removed from the CRM store. Export your data first if you might need it.</p>',
      confirmLabel: 'Delete forever',
      danger: true,
      typeToConfirm: label,
    });
    if (!ok) return;
    try {
      await api(null, {action: 'purgeArchived', trashId});
      showToast(`${label} deleted forever`);
      renderContacts();
    } catch (e) {
      showToast(sayCrmError(e));
    }
  }

  function formPromote(contact) {
    openForm(
      'Make client',
      'Invoices need a name and an email',
      `<div class="form-grid two">
        <div><label>Name *</label><input id="f-name" type="text" value="${escapeHtml(contact.name || '')}" /></div>
        <div><label>Email *</label><input id="f-email" type="email" value="${escapeHtml(contact.email || '')}" /></div>
      </div>
      <label class="check-row"><input id="f-open-deal" type="checkbox" checked /> Open an Inquiry scope</label>`,
      async () => {
        const saved = await api(null, {
          action: 'promoteProspect',
          contactId: contact.id,
          name: $('f-name').value.trim(),
          email: $('f-email').value.trim(),
          company: contact.company,
          phone: contact.phone,
          website: contact.website,
        });
        if ($('f-open-deal')?.checked && saved.contact) {
          await api(null, {
            action: 'upsertDeal',
            deal: {
              contactId: saved.contact.id,
              title: `Scope · ${saved.contact.company || saved.contact.name}`,
              stage: 'inquiry',
              estimate: 0,
              sowNotes: contact.notes || '',
            },
          });
        }
        showToast('Client ready');
      },
    );
  }

  function formNewDeal(contactId) {
    const contactOpts = bundle.contacts
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}"${c.id === contactId ? ' selected' : ''}>${escapeHtml(c.name)} · ${escapeHtml(c.email)}</option>`,
      )
      .join('');
    openForm(
      'New scope',
      'Estimate & stage',
      `<div class="form-grid">
        <div><label>Contact *</label><select id="f-contact" class="stage-select">${contactOpts}</select></div>
        <div><label>Title *</label><input id="f-title" type="text" placeholder="Business Site · Acme" /></div>
        <div class="form-grid two">
          <div><label>Estimate (USD)</label><input id="f-estimate" type="number" min="0" step="1" value="0" /></div>
          <div><label>Stage</label>
            <select id="f-stage" class="stage-select">
              ${(bundle.stages || []).map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div><label>Modules (semicolon-separated)</label><input id="f-modules" type="text" placeholder="Landing Page Launch; Domain, Hosting & Go-Live Care" /></div>
        <div><label>Kickoff</label><input id="f-kickoff" type="text" /></div>
        <div><label>Notes</label><textarea id="f-sow" rows="3"></textarea></div>
      </div>`,
      async () => {
        const modules = $('f-modules')
          .value.split(';')
          .map((t) => t.trim())
          .filter(Boolean)
          .map((title) => ({title, price: 0, time: ''}));
        await api(null, {
          action: 'upsertDeal',
          deal: {
            contactId: $('f-contact').value,
            title: $('f-title').value.trim() || 'Scope',
            estimate: Number($('f-estimate').value) || 0,
            stage: $('f-stage').value || 'inquiry',
            modules,
            kickoff: $('f-kickoff').value.trim(),
            sowNotes: $('f-sow').value.trim(),
          },
        });
        showToast('Scope saved');
      },
    );
  }

  function formNote(opts) {
    openForm(
      'Add note',
      'Activity log',
      `<div><label>Note *</label><textarea id="f-body" rows="5"></textarea></div>`,
      async () => {
        await api(null, {
          action: 'addActivity',
          activity: {
            type: 'note',
            body: $('f-body').value.trim(),
            contactId: opts.contactId || '',
            dealId: opts.dealId || '',
          },
        });
        showToast('Note added');
      },
    );
  }

  function formPayment(dealId) {
    const deal = bundle.deals.find((d) => d.id === dealId);
    openForm(
      'Log payment',
      deal ? deal.title : 'Payment',
      `<div class="form-grid two">
        <div><label>Amount (USD) *</label><input id="f-amount" type="number" min="0" step="1" value="250" /></div>
        <div><label>Kind</label>
          <select id="f-kind" class="stage-select">
            <option value="retainer">Retainer</option>
            <option value="milestone">Milestone</option>
            <option value="final">Final</option>
            <option value="refund">Refund</option>
          </select>
        </div>
        <div><label>Provider</label>
          <select id="f-provider" class="stage-select">
            <option value="stripe">Stripe</option>
            <option value="canopy">Canopy / ICP</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div><label>Reference</label><input id="f-ref" type="text" placeholder="Session / block id" /></div>
      </div>
      <div style="margin-top:0.75rem"><label>Note</label><input id="f-pnote" type="text" /></div>`,
      async () => {
        await api(null, {
          action: 'addPayment',
          payment: {
            dealId,
            contactId: deal?.contactId || '',
            amount: Number($('f-amount').value) || 0,
            kind: $('f-kind').value,
            provider: $('f-provider').value,
            ref: $('f-ref').value.trim(),
            note: $('f-pnote').value.trim(),
          },
        });
        showToast('Payment logged');
      },
    );
  }

  function setActor(next) {
    actor = next && next.role ? next : null;
    try {
      if (actor) localStorage.setItem(ACTOR_KEY, JSON.stringify(actor));
      else localStorage.removeItem(ACTOR_KEY);
    } catch (_) {}
    applyNav();
  }

  function loadStoredActor() {
    try {
      const raw = localStorage.getItem(ACTOR_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && parsed.role ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession(sessionToken) {
    token = sessionToken || '';
    try {
      if (token) localStorage.setItem(SESSION_KEY, token);
      else localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(LEGACY_TOKEN_KEY);
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch (_) {}
  }

  function loadStoredSession() {
    try {
      sessionStorage.removeItem(LEGACY_TOKEN_KEY);
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      return localStorage.getItem(SESSION_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  async function loginWithPassword(password, email) {
    const res = await fetch(`${API_BRIDGE}/login`, {
      method: 'POST',
      headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
      body: JSON.stringify(email ? {email, password} : {password}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false || !data.sessionToken) {
      throw new Error(data.error || 'unauthorized');
    }
    return data;
  }

  async function unlock() {
    const password = $('crm-password')?.value.trim() || '';
    const email = $('crm-email')?.value.trim() || '';
    if (!password) {
      $('auth-hint').textContent = email ? 'Enter the employee password.' : 'Enter the operator password, or a work email and password.';
      return;
    }
    try {
      const data = await loginWithPassword(password, email);
      saveSession(data.sessionToken);
      setActor(data.actor || {kind: 'operator', role: 'owner', name: 'Operator', email: '', employeeId: ''});
      $('auth-hint').textContent = '';
      if ($('crm-password')) $('crm-password').value = '';
      view = viewFromLocation() || 'today';
      setAuthed(true);
      await refresh();
      showToast('Signed in');
    } catch (e) {
      saveSession('');
      setActor(null);
      const msg = String(e.message || e);
      $('auth-hint').textContent =
        msg === 'unauthorized'
          ? 'Wrong password.'
          : msg === 'password_login_not_configured'
            ? 'Password login not configured on the bridge yet.'
            : msg === 'bridge_unreachable' || /Failed to fetch|NetworkError|CORS/i.test(msg)
              ? 'Bridge blocked this browser call — CORS. Ask ops to allow solutions.bonsaios.app on stripe.bonsaios.app.'
              : 'Sign-in failed — check password / bridge health (' + msg + ').';
      showToast(msg);
    }
  }

  async function lock() {
    const current = token;
    try {
      if (current) {
        await fetch(`${API_BRIDGE}/logout`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            Authorization: 'Bearer ' + current,
          },
        }).catch(() => null);
      }
    } finally {
      saveSession('');
      setActor(null);
      setAuthed(false);
    }
  }

  async function exportJson() {
    const data = await api('export');
    const blob = new Blob([JSON.stringify(data.store, null, 2)], {type: 'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `solutions-crm-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('JSON exported');
  }

  function exportCsv() {
    const rows = [['id', 'name', 'email', 'company', 'phone', 'principal', 'source', 'updatedAt']];
    for (const c of bundle.contacts) {
      rows.push([c.id, c.name, c.email, c.company, c.phone, c.principal, c.source, c.updatedAt]);
    }
    const csv = rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], {type: 'text/csv'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `solutions-contacts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('CSV exported');
  }

  async function runImport(mode) {
    if (!importPayload) {
      showToast('Choose a JSON export first');
      return;
    }
    await api(null, {action: 'import', mode, store: importPayload});
    showToast(mode === 'replace' ? 'Store replaced' : 'Store merged');
    await refresh();
  }

  function onClick(e) {
    const viewBtn = e.target.closest('[data-view]');
    if (viewBtn && viewBtn.dataset.view) {
      if (viewBtn.tagName === 'A' && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0)) return;
      e.preventDefault();
      closeNavDrawer();
      showView(viewBtn.dataset.view);
      return;
    }
    const filterBtn = e.target.closest('[data-customer-filter]');
    if (filterBtn) {
      customerFilter = filterBtn.dataset.customerFilter;
      renderContacts();
      return;
    }
    const editBtn = e.target.closest('[data-edit-contact]');
    if (editBtn) {
      formProfile(editBtn.dataset.editContact);
      return;
    }
    const deleteBtn = e.target.closest('[data-delete-contact]');
    if (deleteBtn) {
      deleteContactFlow(deleteBtn.dataset.deleteContact);
      return;
    }
    const restoreBtn = e.target.closest('[data-restore-contact]');
    if (restoreBtn) {
      restoreContactFlow(restoreBtn.dataset.restoreContact, restoreBtn.dataset.label || 'this profile');
      return;
    }
    const purgeBtn = e.target.closest('[data-purge-contact]');
    if (purgeBtn) {
      purgeContactFlow(purgeBtn.dataset.purgeContact, purgeBtn.dataset.label || 'this profile');
      return;
    }
    const call = e.target.closest('[data-call-contact]');
    if (call) {
      window.T3KNO_DESK?.dial(call.dataset.callContact);
      return;
    }
    const promote = e.target.closest('[data-promote-contact]');
    if (promote) {
      const row = bundle.contacts.find((item) => item.id === promote.dataset.promoteContact);
      if (row) formPromote(row);
      return;
    }
    const dnc = e.target.closest('[data-dnc-contact]');
    if (dnc) {
      const row = bundle.contacts.find((item) => item.id === dnc.dataset.dncContact);
      if (!row) return;
      confirmDialog({
        title: row.doNotCall ? `Allow calls to ${businessName(row)}?` : `Mark ${businessName(row)} do not call?`,
        body: row.doNotCall
          ? '<p>It goes back into the call desk queue during US business hours.</p>'
          : '<p>It leaves the call desk and dial queues. Nobody can start a call to it until calls are allowed again.</p>',
        confirmLabel: row.doNotCall ? 'Allow calls' : 'Mark do not call',
        danger: !row.doNotCall,
      })
        .then((ok) => {
          if (!ok) return null;
          return api(null, {action: 'upsertContact', contact: {id: row.id, name: row.name, email: row.email, doNotCall: !row.doNotCall}});
        })
        .then(async (saved) => {
          if (!saved) return;
          showToast(row.doNotCall ? 'Calls allowed' : 'Marked do not call');
          await refresh();
          openContact(row.id);
        })
        .catch((err) => showToast(String(err.message || err)));
      return;
    }
    const deal = e.target.closest('[data-open-deal]');
    if (deal) {
      openDeal(deal.dataset.openDeal);
      return;
    }
    const contact = e.target.closest('[data-open-contact]');
    if (contact) {
      openContact(contact.dataset.openContact);
      return;
    }
    const pay = e.target.closest('[data-add-payment]');
    if (pay) {
      formPayment(pay.dataset.addPayment);
      return;
    }
    const checkoutInv = e.target.closest('[data-checkout-inv]');
    if (checkoutInv) {
      createCheckoutForInvoice(checkoutInv.dataset.checkoutInv).catch((err) =>
        showToast(String(err.message || err)),
      );
      return;
    }
    const copyLink = e.target.closest('[data-copy-link]');
    if (copyLink) {
      const url = copyLink.dataset.copyLink;
      navigator.clipboard
        ?.writeText(url)
        .then(() => showToast('Link copied'))
        .catch(() => showToast(url));
      return;
    }
    const disputeInv = e.target.closest('[data-dispute-inv]');
    if (disputeInv) {
      api(null, {action: 'markInvoiceDisputed', invoiceId: disputeInv.dataset.disputeInv})
        .then(async () => {
          showToast('Marked disputed — launch frozen');
          await refresh();
        })
        .catch((err) => showToast(String(err.message || err)));
      return;
    }
    const voidInv = e.target.closest('[data-void-inv]');
    if (voidInv) {
      confirmDialog({
        title: 'Void this invoice?',
        body: '<p>The checkout link stops working and the invoice drops out of Outstanding.</p>',
        confirmLabel: 'Void invoice',
        danger: true,
      })
        .then((ok) => (ok ? api(null, {action: 'voidInvoice', invoiceId: voidInv.dataset.voidInv}) : null))
        .then(async (done) => {
          if (!done) return;
          showToast('Invoice voided');
          await refresh();
        })
        .catch((err) => showToast(String(err.message || err)));
      return;
    }
    const noteDeal = e.target.closest('[data-add-note-deal]');
    if (noteDeal) {
      const d = bundle.deals.find((x) => x.id === noteDeal.dataset.addNoteDeal);
      formNote({dealId: noteDeal.dataset.addNoteDeal, contactId: d?.contactId || ''});
      return;
    }
    const noteContact = e.target.closest('[data-add-note-contact]');
    if (noteContact) {
      formNote({contactId: noteContact.dataset.addNoteContact});
      return;
    }
    const newDealFor = e.target.closest('[data-new-deal-for]');
    if (newDealFor) {
      formNewDeal(newDealFor.dataset.newDealFor);
    }
  }

  async function init() {
    applyTheme(getTheme());
    token = loadStoredSession();
    actor = loadStoredActor();
    applyNav();

    document.addEventListener('click', onClick);
    document.addEventListener('change', (e) => {
      const box = e.target.closest && e.target.closest('[data-profile-called]');
      if (!box) return;
      const contactId = box.dataset.profileCalled;
      const called = box.checked;
      box.disabled = true;
      api(null, {action: 'setCalled', contactId, called})
        .then(async () => {
          showToast(called ? 'Marked called' : 'Called mark cleared');
          await refresh();
          openContact(contactId);
        })
        .catch((err) => {
          box.checked = !called;
          box.disabled = false;
          showToast(String(err.message || err));
        });
    });
    $('theme-toggle')?.addEventListener('click', () =>
      applyTheme(getTheme() === 'dark' ? 'light' : 'dark'),
    );
    $('btn-unlock')?.addEventListener('click', unlock);
    $('crm-password')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') unlock();
    });
    $('btn-logout')?.addEventListener('click', () => {
      lock().catch(() => {});
    });
    $('drawer-close')?.addEventListener('click', closeDrawer);
    $('crm-drawer')?.addEventListener('click', (e) => {
      if (e.target.id === 'crm-drawer') closeDrawer();
    });
    $('form-close')?.addEventListener('click', closeForm);
    $('btn-new-contact')?.addEventListener('click', () => formProfile(null, {kind: 'client'}));
    $('btn-new-profile')?.addEventListener('click', () => formProfile(null));
    $('nav-trigger')?.addEventListener('click', () => {
      if ($('nav-drawer').hidden) openNavDrawer();
      else closeNavDrawer();
    });
    $('nav-drawer-close')?.addEventListener('click', closeNavDrawer);
    $('nav-drawer')?.addEventListener('click', (e) => {
      if (e.target.id === 'nav-drawer') closeNavDrawer();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('nav-drawer').hidden) closeNavDrawer();
    });
    window.addEventListener('popstate', () => {
      if (!token) return;
      navFromHistory = true;
      try {
        closeNavDrawer();
        showView(viewFromLocation() || 'today');
      } finally {
        navFromHistory = false;
      }
    });
    let customerTimer;
    $('customer-search')?.addEventListener('input', (e) => {
      clearTimeout(customerTimer);
      customerTimer = setTimeout(() => {
        customerQuery = e.target.value.trim();
        renderContacts();
      }, 150);
    });
    $('btn-new-deal')?.addEventListener('click', () => formNewDeal());
    $('btn-new-deal-2')?.addEventListener('click', () => formNewDeal());
    $('btn-add-note')?.addEventListener('click', () => formNote({}));
    $('btn-export-json')?.addEventListener('click', () => exportJson().catch((e) => showToast(String(e.message || e))));
    $('btn-export-csv')?.addEventListener('click', exportCsv);
    $('btn-import-merge')?.addEventListener('click', () =>
      runImport('merge').catch((e) => showToast(String(e.message || e))),
    );
    $('btn-import-replace')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Replace all CRM data?',
        sub: 'Every customer, scope, invoice, and note is overwritten by this file',
        body: '<p>Export a JSON backup first if you have not already.</p>',
        confirmLabel: 'Replace everything',
        danger: true,
        typeToConfirm: 'REPLACE',
      });
      if (!ok) return;
      runImport('replace').catch((e) => showToast(String(e.message || e)));
    });
    $('import-file')?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        importPayload = JSON.parse(await file.text());
        showToast('Import file loaded — choose merge or replace');
      } catch {
        importPayload = null;
        showToast('Invalid JSON');
      }
    });
    let searchTimer;
    $('global-search')?.addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        searchQ = e.target.value.trim();
        try {
          await refresh();
        } catch (err) {
          showToast(String(err.message || err));
        }
      }, 280);
    });
    $('brand-btn')?.addEventListener('click', () => {
      if (token) showView('today');
    });

    const stripeQ = new URLSearchParams(location.search).get('stripe');
    if (stripeQ === 'crm_paid') showToast('Stripe payment returned — webhook will mark invoice paid');
    if (stripeQ === 'crm_cancel') showToast('Checkout canceled');
    if (stripeQ) {
      try {
        const u = new URL(location.href);
        u.searchParams.delete('stripe');
        history.replaceState({}, '', u.pathname + u.search + u.hash);
      } catch (_) {}
    }

    if (token) {
      try {
        setAuthed(true);
        await refresh();
      } catch {
        lock();
      }
    } else {
      setAuthed(false);
    }
  }

  window.T3KNO_CRM = {
    $,
    api,
    escapeHtml,
    showToast,
    refresh,
    openDrawer,
    openForm,
    openContact,
    confirmDialog,
    getBundle: () => bundle,
    getActor: () => actor,
    can,
    money,
    showView,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
