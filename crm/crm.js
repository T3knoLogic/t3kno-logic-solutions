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

  let token = '';
  let actor = null;
  let view = 'today';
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

  function setAuthed(on) {
    $('view-auth').hidden = on;
    $('crm-nav').hidden = !on;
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
    document.querySelectorAll('[data-bill]').forEach((el) => {
      el.hidden = !can('crm');
    });
    const chip = $('actor-chip');
    if (chip) {
      chip.hidden = !actor;
      chip.textContent = actor ? `${actor.name} · ${actor.role}` : '';
    }
  }

  function showView(name) {
    const btn = document.querySelector(`.crm-nav .nav-btn[data-view="${name}"]`);
    if (btn && btn.hidden) name = 'today';
    view = name;
    document.querySelectorAll('.crm-view').forEach((el) => {
      el.hidden = el.id !== 'view-' + name;
    });
    document.querySelectorAll('.crm-nav .nav-btn').forEach((navBtn) => {
      navBtn.classList.toggle('is-active', navBtn.dataset.view === name);
    });
    if (name === 'pipeline') renderPipeline();
    if (name === 'contacts') renderContacts();
    if (name === 'deals') renderDeals();
    if (name === 'payments') renderPayments();
    if (name === 'activity') renderActivity();
    if (name === 'data') renderData();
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
      stats: listed.stats || null,
      stages: listed.stages || [],
      mailConfigured: Boolean(listed.mailConfigured),
    };
    if (listed.actor) setActor(listed.actor);
    applyNav();
    showView(view);
  }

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

  function renderContacts() {
    const tb = document.querySelector('#contacts-table tbody');
    if (!tb) return;
    tb.innerHTML = bundle.contacts
      .map(
        (c) => `<tr data-open-contact="${escapeHtml(c.id)}">
        <td><strong>${escapeHtml(c.name)}</strong>${c.doNotCall ? ' <span class="meta">Do not call</span>' : ''}</td>
        <td>${escapeHtml(c.kind === 'prospect' ? 'Prospect' : 'Client')}</td>
        <td>${escapeHtml(c.email || '—')}</td>
        <td>${escapeHtml(c.phone || '—')}</td>
        <td>${escapeHtml(c.company || '—')}</td>
        <td>${escapeHtml(c.source || '—')}</td>
        <td>${escapeHtml((c.updatedAt || '').slice(0, 10))}</td>
      </tr>`,
      )
      .join('') || '<tr><td colspan="7">No contacts yet.</td></tr>';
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
    $('crm-drawer').hidden = false;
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

  function openContact(id) {
    const c = bundle.contacts.find((x) => x.id === id);
    if (!c) return;
    const deals = bundle.deals.filter((d) => d.contactId === id);
    openDrawer(
      c.name,
      `<div class="drawer-kv">
        <div><span>Kind</span><strong>${escapeHtml(c.kind === 'prospect' ? 'Prospect' : 'Client')}</strong></div>
        <div><span>Email</span><strong>${c.email ? `<a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a>` : '—'}</strong></div>
        <div><span>Company</span><strong>${escapeHtml(c.company || '—')}</strong></div>
        <div><span>Phone</span><strong>${escapeHtml(c.phone || '—')}</strong></div>
        <div><span>Website</span><strong>${c.website ? `<a href="${escapeHtml(c.website)}" target="_blank" rel="noopener">${escapeHtml(c.website)}</a>` : '—'}</strong></div>
        <div><span>Calls</span><strong>${c.doNotCall ? 'Do not call' : 'Allowed'}</strong></div>
        <div><span>Source</span><strong>${escapeHtml(c.source || '—')}</strong></div>
        <div><span>Notes</span><strong>${escapeHtml(c.notes || '—')}</strong></div>
      </div>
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
      <div class="drawer-actions">
        ${can('calls') && c.phone && !c.doNotCall ? `<button type="button" class="btn btn-primary" data-call-contact="${escapeHtml(c.id)}">Call</button>` : ''}
        ${c.kind === 'prospect' && can('crm') ? `<button type="button" class="btn" data-promote-contact="${escapeHtml(c.id)}">Make client</button>` : ''}
        ${can('crm') ? `<button type="button" class="btn btn-primary" data-new-deal-for="${escapeHtml(c.id)}">New scope</button>` : ''}
        <button type="button" class="btn" data-add-note-contact="${escapeHtml(c.id)}">Add note</button>
        ${can('crm') ? `<button type="button" class="btn btn-ghost" data-dnc-contact="${escapeHtml(c.id)}">${c.doNotCall ? 'Allow calls' : 'Do not call'}</button>` : ''}
      </div>`,
    );
  }

  function openForm(title, sub, fieldsHtml, onSubmit) {
    $('form-title').textContent = title;
    $('form-sub').textContent = sub;
    $('form-body').innerHTML =
      fieldsHtml +
      `<div class="modal-actions" style="margin-top:1rem">
        <button type="button" class="btn btn-ghost" id="form-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="form-submit">Save</button>
      </div>`;
    $('form-modal').hidden = false;
    $('form-cancel').onclick = () => {
      $('form-modal').hidden = true;
    };
    $('form-submit').onclick = async () => {
      try {
        await onSubmit();
        $('form-modal').hidden = true;
        await refresh();
      } catch (e) {
        showToast(String(e.message || e));
      }
    };
  }

  function formNewContact() {
    openForm(
      'Add client',
      'Name and email are required before invoices',
      `<div class="form-grid two">
        <div><label>Name *</label><input id="f-name" type="text" required /></div>
        <div><label>Email *</label><input id="f-email" type="email" required /></div>
        <div><label>Company</label><input id="f-company" type="text" /></div>
        <div><label>Phone</label><input id="f-phone" type="tel" /></div>
        <div><label>Website</label><input id="f-website" type="url" placeholder="https://" /></div>
        <div><label>Source</label><input id="f-source" type="text" value="manual" /></div>
      </div>
      <div style="margin-top:0.75rem"><label>Notes</label><textarea id="f-notes" rows="3"></textarea></div>
      <label class="check-row"><input id="f-open-deal" type="checkbox" /> Open an Inquiry scope</label>`,
      async () => {
        const saved = await api(null, {
          action: 'upsertContact',
          contact: {
            kind: 'client',
            name: $('f-name').value.trim(),
            email: $('f-email').value.trim(),
            company: $('f-company').value.trim(),
            phone: $('f-phone').value.trim(),
            website: $('f-website').value.trim(),
            source: $('f-source').value.trim() || 'manual',
            notes: $('f-notes').value.trim(),
          },
        });
        if ($('f-open-deal')?.checked && saved.contact) {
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
        showToast('Client saved');
      },
    );
  }

  function formNewProspect() {
    openForm(
      'Add prospect',
      'Company, plus a phone or a website. Email can wait.',
      `<div class="form-grid two">
        <div><label>Company *</label><input id="f-company" type="text" required /></div>
        <div><label>Contact name</label><input id="f-name" type="text" /></div>
        <div><label>Phone</label><input id="f-phone" type="tel" /></div>
        <div><label>Website</label><input id="f-website" type="url" placeholder="https://" /></div>
      </div>
      <div style="margin-top:0.75rem"><label>Notes</label><textarea id="f-notes" rows="3"></textarea></div>`,
      async () => {
        await api(null, {
          action: 'upsertContact',
          contact: {
            kind: 'prospect',
            name: $('f-name').value.trim(),
            company: $('f-company').value.trim(),
            phone: $('f-phone').value.trim(),
            website: $('f-website').value.trim(),
            source: 'manual',
            notes: $('f-notes').value.trim(),
          },
        });
        showToast('Prospect saved');
      },
    );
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
      setAuthed(true);
      view = 'today';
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
      showView(viewBtn.dataset.view);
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
      api(null, {action: 'upsertContact', contact: {id: row.id, name: row.name, email: row.email, doNotCall: !row.doNotCall}})
        .then(async () => {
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
      if (!confirm('Void this invoice?')) return;
      api(null, {action: 'voidInvoice', invoiceId: voidInv.dataset.voidInv})
        .then(async () => {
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
    $('form-close')?.addEventListener('click', () => {
      $('form-modal').hidden = true;
    });
    $('btn-new-contact')?.addEventListener('click', formNewContact);
    $('btn-new-contact-2')?.addEventListener('click', formNewContact);
    $('btn-new-prospect')?.addEventListener('click', formNewProspect);
    $('btn-new-deal')?.addEventListener('click', () => formNewDeal());
    $('btn-new-deal-2')?.addEventListener('click', () => formNewDeal());
    $('btn-add-note')?.addEventListener('click', () => formNote({}));
    $('btn-export-json')?.addEventListener('click', () => exportJson().catch((e) => showToast(String(e.message || e))));
    $('btn-export-csv')?.addEventListener('click', exportCsv);
    $('btn-import-merge')?.addEventListener('click', () =>
      runImport('merge').catch((e) => showToast(String(e.message || e))),
    );
    $('btn-import-replace')?.addEventListener('click', () => {
      if (!confirm('Replace ALL CRM data with this file?')) return;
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
