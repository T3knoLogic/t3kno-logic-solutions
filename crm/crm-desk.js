/**
 * Solutions desk surfaces: today, calls, call desk, finder, people, me.
 * Depends on window.T3KNO_CRM from crm.js.
 */
(function () {
  'use strict';

  const DISPOSITIONS = [
    ['no_answer', 'No answer'],
    ['gatekeeper', 'Gatekeeper'],
    ['not_interested', 'Not interested'],
    ['send_one_page', 'Sent info'],
    ['booked_discovery', 'Booked a call'],
    ['do_not_call', 'Do not call again'],
  ];

  /** What the caller tagged on the current call; sent with the disposition. */
  const callTags = {contactId: '', objections: new Set(), superpower: '', industry: ''};

  function tagsFor(contactId) {
    if (callTags.contactId !== contactId) {
      callTags.contactId = contactId;
      callTags.objections = new Set();
      callTags.superpower = '';
      callTags.industry = '';
    }
    return callTags;
  }

  function tagPayload(contactId) {
    if (!contactId || callTags.contactId !== contactId) return {};
    return {objections: [...callTags.objections], superpower: callTags.superpower, industryScript: callTags.industry};
  }

  function clearTags() {
    callTags.contactId = '';
    callTags.objections = new Set();
    callTags.superpower = '';
    callTags.industry = '';
  }

  let peopleTab = 'directory';
  let outreachFilter = 'open';
  let outreachQuery = '';

  const QUICK_TRADES = ['HVAC contractor', 'Electrician', 'Plumber', 'Dentist', 'Roofer'];
  const STAR_KEY = 't3kno_call_stars';
  const FOCUS_KEY = 't3kno_outreach_focus';

  function digits(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function loadStars() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STAR_KEY) || '[]');
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (e) {
      return new Set();
    }
  }

  function saveStars(stars) {
    localStorage.setItem(STAR_KEY, JSON.stringify([...stars]));
  }

  function setOutreachFocus(contactId) {
    try {
      sessionStorage.setItem(FOCUS_KEY, contactId || '');
    } catch (e) {
      /* private mode */
    }
  }

  function getOutreachFocus() {
    try {
      return sessionStorage.getItem(FOCUS_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function siteChip(verdict, website) {
    if (!website) return '<span class="site-chip none">No site</span>';
    const v = String(verdict || '');
    if (v === 'dated') return '<span class="site-chip dated">Dated</span>';
    if (v === 'modern') return '<span class="site-chip current">Current</span>';
    if (v === 'mixed') return '<span class="site-chip mixed">Mixed</span>';
    if (v === 'disqualify' || v === 'refused') return '<span class="site-chip skip">Skip</span>';
    if (v === 'unread') return '<span class="site-chip unread">Unread</span>';
    return '<span class="site-chip unread">Has site</span>';
  }

  function cardForContact(cards, contact) {
    const phone = digits(contact && contact.phone);
    const site = String((contact && contact.website) || '').replace(/\/$/, '').toLowerCase();
    const company = String((contact && (contact.company || contact.name)) || '').trim().toLowerCase();
    return (
      (cards || []).find((card) => phone && digits(card.phone) === phone) ||
      (cards || []).find((card) => site && String(card.website || '').replace(/\/$/, '').toLowerCase() === site) ||
      (cards || []).find((card) => company && String(card.name || '').trim().toLowerCase() === company) ||
      null
    );
  }

  function crm() {
    return window.T3KNO_CRM;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return crm().escapeHtml(value);
  }

  function moneyCents(cents) {
    return '$' + (Number(cents || 0) / 100).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2});
  }

  function sayError(error) {
    const msg = String(error && error.message ? error.message : error || '');
    const known = {
      voice_number_required: 'Save your Google Voice number on Calls before dialing.',
      disposition_required: 'Log the open call before you dial again.',
      do_not_call: 'This contact is marked do not call.',
      phone_required: 'This contact needs a phone number.',
      outside_calling_hours: 'Outside US campaign / prospect-local calling hours.',
      outside_local_hours: 'Prospect is outside Mon–Fri 09:00–17:00 local time.',
      not_us_nanp: 'Number is not a US NANP business line.',
      daily_cap: 'Dialer daily call cap reached.',
      hourly_cap: 'Dialer hourly call cap reached.',
      state_cap: 'Per-state dial cap reached.',
      max_attempts: 'Max dial attempts for this number.',
      open_leg_exists: 'Another Dialer call is still open.',
      queue_empty: 'No eligible US prospects in local hours — check Finder or wait for next zone.',
      cold_caller_killed: 'KILL_COLD_CALLER is on.',
      live_ai_not_armed: 'Live AI dialer is not armed.',
      twilio_not_configured: 'Twilio Account SID / Auth Token / caller ID missing on bridge.',
      twilio_not_configured: 'Twilio is not configured on the bridge.',
      places_not_configured: 'Google Places is not configured. You can still read one homepage you name.',
      daily_cap: 'Homepage cap for today is used. Look with your own eyes, or wait until tomorrow.',
      finder_refused: 'That card is not a prospect. Do not add it.',
      places_failed: 'Places search failed. Try again or read one homepage.',
      places_forbidden:
        'Places API is forbidden on this key. Enable Places API (New) in Google Cloud, paste GOOGLE_PLACES_API_KEY, rebuild the bridge.',
      no_routes_today: 'No finder routes for today. Edit solutions-finder-routes.json.',
      zero_successful_routes: 'Morning batch ran zero successful Places queries.',
      report_not_found: 'That morning report was not found.',
      deposit_not_paid: 'The deposit invoice is not paid yet.',
      pto_balance: 'Not enough PTO balance.',
      password_too_short: 'Password needs at least 8 characters.',
      forbidden: 'Your role cannot do that.',
      payroll_fields_not_stored: 'SSNs and bank numbers are not stored here.',
    };
    crm().showToast(known[msg] || msg);
  }

  async function dial(contactId, returnView) {
    setOutreachFocus(contactId);
    try {
      const snapshot = await crm().api(null, {action: 'me'});
      if (snapshot.me?.employee?.dialer === 'twilio') {
        await crm().api(null, {action: 'twilioToken'});
      }
      const data = await crm().api(null, {action: 'startCall', contactId});
      if (data.dialer === 'twilio') {
        await placeTwilioCall(data.to);
      } else if (window.solutionsDesk && window.solutionsDesk.openVoice) {
        await window.solutionsDesk.openVoice({
          employeeId: (crm().getActor() && crm().getActor().employeeId) || 'operator',
          url: data.dialUrl,
        });
      } else {
        window.open(data.dialUrl, 'google-voice', 'noopener,noreferrer,width=1100,height=800');
      }
      crm().showToast('Call opened. Log the disposition before the next dial.');
      crm().showView(returnView || 'calls');
    } catch (error) {
      sayError(error);
      const msg = String(error && error.message ? error.message : error || '');
      crm().showView(msg === 'voice_number_required' ? 'calls' : returnView || 'calls');
    }
  }

  function loadTwilioSdk() {
    if (window.Twilio && window.Twilio.Device) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/@twilio/voice-sdk@2.12.3/dist/twilio.min.js';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Twilio script did not load'));
      document.head.appendChild(script);
    });
  }

  async function placeTwilioCall(to) {
    const token = await crm().api(null, {action: 'twilioToken'});
    await loadTwilioSdk();
    const device = new window.Twilio.Device(token.token, {logLevel: 'error'});
    await device.register();
    await device.connect({params: {To: to}});
  }

  function dispositionForm(openCall) {
    if (!openCall) return '';
    const options = DISPOSITIONS.map(
      ([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`,
    ).join('');
    return `<div class="panel desk-card">
      <h3>Disposition required</h3>
      <p class="meta">Calling ${esc(openCall.meta && openCall.meta.to)} · ${esc(openCall.meta && openCall.meta.dialer)}. You cannot start another call until this is saved.</p>
      <div class="form-grid">
        <div><label>Outcome</label><select id="disp-outcome" class="stage-select">${options}</select></div>
        <div><label>Notes</label><textarea id="disp-notes" rows="3" placeholder="What they said"></textarea></div>
        <label class="check-row"><input id="disp-follow" type="checkbox" /> Call back</label>
        <div><label>Callback date</label><input id="disp-when" type="date" /></div>
      </div>
      ${objectionChips(openCall.contactId)}
      <button type="button" class="btn btn-primary" id="disp-save">Save disposition</button>
    </div>`;
  }

  async function saveDisposition(activityId) {
    const open = (crm().getBundle().activities || []).find((a) => a.id === activityId);
    await crm().api(null, {
      action: 'completeCall',
      activityId,
      disposition: $('disp-outcome').value,
      notes: $('disp-notes').value.trim(),
      followUp: Boolean($('disp-follow') && $('disp-follow').checked),
      callbackOn: $('disp-when') ? $('disp-when').value : '',
      ...tagPayload(open && open.contactId),
    });
    clearTags();
    crm().showToast('Call logged');
    await crm().refresh();
  }

  function callScriptCard() {
    const pb = window.T3KNO_PLAYBOOK;
    return `<div class="panel desk-card">
      <h3>Call script (30 seconds)</h3>
      <ol class="desk-script">
        <li>Hi, this is <strong>[your name]</strong> with <strong>Bonsai Solutions</strong>. I know I'm calling out of the blue. Do you have a moment?</li>
        <li>We help businesses improve their online presence and make running the business easier through technology.</li>
        <li>${esc(pb ? pb.HOOKS[0] : 'What is the one superpower your business needs right now?')}</li>
        <li>If there's interest: book the <strong>free 15-minute discovery call</strong>. If they're ready: the <strong>$250 strategy consultation</strong> with Robert.</li>
      </ol>
      <p class="meta">Open a business on Calls for the industry script, objection replies, and booking buttons. Do not invent a problem the page does not show. Cold calls stay manual, no auto-dial.</p>
    </div>`;
  }

  function objectionChips(contactId) {
    const pb = window.T3KNO_PLAYBOOK;
    if (!pb || !contactId) return '';
    const tags = tagsFor(contactId);
    return `<p class="section-kicker pb-kicker">Objections: tap what you heard</p>
      <div class="disp-chips pb-objections">${pb.OBJECTIONS.map(
        (o) =>
          `<button type="button" class="btn btn-sm pb-obj${tags.objections.has(o.id) ? ' is-on' : ''}" data-pb-objection="${esc(o.id)}" data-contact="${esc(contactId)}" aria-pressed="${tags.objections.has(o.id)}">${esc(o.label)}</button>`,
      ).join('')}</div>
      <div class="pb-reply" data-pb-reply hidden></div>`;
  }

  function industryText(row, card) {
    const contact = ((crm().getBundle() && crm().getBundle().contacts) || []).find((c) => c.id === row.contactId);
    return [row.industry, contact && contact.profile && contact.profile.industry, card && card.trade, card && card.query, row.company, row.name]
      .filter(Boolean)
      .join(' ');
  }

  function industryBody(id) {
    const ind = window.T3KNO_PLAYBOOK.industry(id);
    return `<p class="pb-line">${esc(ind.opener)}</p>
      ${ind.questions.length ? `<p class="meta">Then ask one:</p><ul class="pb-list">${ind.questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}
      <p class="meta">Potential opportunities: ${esc(ind.opportunities.join(' · '))}</p>
      ${
        ind.painPoints
          ? `<table class="pb-table"><thead><tr><th>Their problem</th><th>What we can offer</th></tr></thead><tbody>${ind.painPoints
              .map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`)
              .join('')}</tbody></table>`
          : ''
      }`;
  }

  function playbookPanel(row, card, say) {
    const pb = window.T3KNO_PLAYBOOK;
    if (!pb) return '';
    const tags = tagsFor(row.contactId);
    if (!tags.industry) tags.industry = pb.matchIndustry(industryText(row, card));
    const list = (items) => `<ul class="pb-list">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    return `<div class="pb">
      <div class="pb-head">
        <label for="pb-industry">Script for</label>
        <select id="pb-industry" class="stage-select">${pb.INDUSTRIES.map(
          (i) => `<option value="${esc(i.id)}"${i.id === tags.industry ? ' selected' : ''}>${esc(i.label)}</option>`,
        ).join('')}</select>
      </div>
      <p class="pb-line"><strong>${esc(pb.OPENERS.standard[0].replace('[your name]', (crm().getActor() && crm().getActor().name) || '[your name]'))}</strong></p>
      <div id="pb-industry-body">${industryBody(tags.industry)}</div>
      ${say ? `<p class="meta">From the homepage read: ${esc(say)}</p>` : '<p class="meta">No homepage read. Do not invent a problem.</p>'}
      <details class="pb-more"><summary>Power opener</summary>${list(pb.OPENERS.power)}</details>
      <details class="pb-more"><summary>Hooks that start a conversation</summary>${list(pb.HOOKS)}</details>
      <details class="pb-more"><summary>Discovery and budget questions</summary>${list(pb.GENERAL_QUESTIONS)}<p class="meta">Budget (ask before booking the $250):</p>${list(pb.BUDGET_QUESTIONS)}</details>
      <details class="pb-more"><summary>If they say…</summary>
        <table class="pb-table"><tbody>${pb.RESPONSES.map(([a, b]) => `<tr><td>“${esc(a)}”</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table>
        <p class="meta"><strong>“We already have a website.”</strong> ${esc(pb.ALREADY_HAVE_SITE)}</p>
        <p class="meta"><strong>“What do you do?”</strong> ${esc(pb.WHAT_WE_DO)}</p>
        <p class="meta"><strong>“What makes you different?”</strong> ${esc(pb.DIFFERENT)}</p>
      </details>
      <details class="pb-more"><summary>Explain the two steps</summary>${list(pb.TWO_STEP.map((l) => l.replace('{discovery}', '15')))}</details>
      ${objectionChips(row.contactId)}
      <div class="form-grid two pb-tags">
        <div><label for="pb-superpower">Superpower they want first</label>
          <select id="pb-superpower" class="stage-select"><option value="">Not asked yet</option>${pb.SUPERPOWERS.map(
            ([id, label]) => `<option value="${esc(id)}"${tags.superpower === id ? ' selected' : ''}>${esc(label)}</option>`,
          ).join('')}</select></div>
      </div>
      <div class="hero-ctas pb-actions">
        <button type="button" class="btn btn-sm btn-primary" data-pb-book="discovery" data-contact="${esc(row.contactId)}">Book free discovery call</button>
        <button type="button" class="btn btn-sm" data-pb-book="strategy" data-contact="${esc(row.contactId)}">Book $250 strategy consultation</button>
        <button type="button" class="btn btn-sm btn-ghost" data-pb-info data-contact="${esc(row.contactId)}">Send info email</button>
      </div>
    </div>`;
  }

  document.addEventListener('click', (event) => {
    const pb = window.T3KNO_PLAYBOOK;
    const obj = event.target.closest('[data-pb-objection]');
    if (obj && pb) {
      const tags = tagsFor(obj.getAttribute('data-contact'));
      const id = obj.getAttribute('data-pb-objection');
      const on = !tags.objections.has(id);
      if (on) tags.objections.add(id);
      else tags.objections.delete(id);
      obj.classList.toggle('is-on', on);
      obj.setAttribute('aria-pressed', String(on));
      const box = obj.closest('.desk-card, .pb, .panel')?.querySelector('[data-pb-reply]');
      const o = pb.OBJECTIONS.find((row) => row.id === id);
      if (box && o) {
        box.hidden = !on;
        box.innerHTML = on
          ? `<p><strong>Say:</strong> ${esc(o.reply)}</p><p class="meta">${esc(o.tip)}</p>${
              o.action === 'info' ? `<button type="button" class="btn btn-sm" data-pb-info data-contact="${esc(tags.contactId)}">Send info email</button>` : ''
            }`
          : '';
      }
      return;
    }
    const book = event.target.closest('[data-pb-book]');
    if (book && window.T3KNO_CAL) {
      const contactId = book.getAttribute('data-contact');
      window.T3KNO_CAL.formBook({contactId, kind: book.getAttribute('data-pb-book'), superpower: tagsFor(contactId).superpower});
      return;
    }
    const sprint = event.target.closest('[data-sprint-deposit]');
    if (sprint) {
      sendSprintDeposit(sprint.getAttribute('data-sprint-deposit'));
      return;
    }
    const touch = event.target.closest('[data-first-touch]');
    if (touch) {
      openFirstTouch(touch.getAttribute('data-first-touch'));
      return;
    }
    if (event.target.closest('[data-batch-load]')) {
      loadBatch();
      return;
    }
    if (event.target.closest('[data-batch-send]')) {
      sendBatch();
      return;
    }
    const nurtureOn = event.target.closest('[data-nurture-start], [data-nurture-stop]');
    if (nurtureOn) {
      const start = nurtureOn.hasAttribute('data-nurture-start');
      setNurtureEnrollment(nurtureOn.getAttribute(start ? 'data-nurture-start' : 'data-nurture-stop'), start);
      return;
    }
    const pause = event.target.closest('[data-nurture-pause]');
    if (pause) {
      crm()
        .api(null, {action: 'setNurturePaused', paused: pause.getAttribute('data-nurture-pause') === '1'})
        .then((n) => {
          crm().showToast(n.paused ? 'All follow-up emails paused.' : 'Follow-up emails resumed.');
          renderToday();
        })
        .catch(sayOffer);
      return;
    }
    const outSet = event.target.closest('[data-outreach-set]');
    if (outSet) {
      const [key, val] = outSet.getAttribute('data-outreach-set').split(':');
      const on = val === '1';
      (async () => {
        if (key === 'enabled' && on) {
          const ok = await crm().confirmDialog({
            title: 'Turn on outreach autopilot?',
            body: '<p>It will email new Finder prospects on its own from your name, starting at 5 a day and growing slowly. You can pause it anytime here.</p>',
            confirmLabel: 'Turn on',
          });
          if (!ok) return;
        }
        try {
          await crm().api(null, {action: 'setOutreach', [key]: on});
          crm().showToast(key === 'enabled' ? (on ? 'Autopilot is on.' : 'Autopilot is off.') : on ? 'Autopilot paused.' : 'Autopilot resumed.');
          renderToday();
        } catch (error) {
          sayOffer(error);
        }
      })();
      return;
    }
    const replied = event.target.closest('[data-replied]');
    if (replied) {
      const interested = replied.getAttribute('data-replied-interested') === '1';
      const contactId = replied.getAttribute('data-replied');
      crm()
        .api(null, {action: 'markReplied', contactId, interested})
        .then(async (r) => {
          crm().showToast(
            interested
              ? r.nurture
                ? 'Logged. Sprint follow-up emails start in two days.'
                : 'Logged as interested.'
              : 'Logged. No more email to them.',
          );
          await crm().refresh();
          crm().openContact(contactId);
        })
        .catch(sayOffer);
      return;
    }
    const openC = event.target.closest('[data-open-contact]');
    if (openC) {
      crm().openContact(openC.getAttribute('data-open-contact'));
      return;
    }
    const info = event.target.closest('[data-pb-info]');
    if (info && window.T3KNO_CAL) {
      const tags = tagsFor(info.getAttribute('data-contact'));
      const reason = ['email_me', 'no_budget', 'think', 'too_busy'].find((id) => tags.objections.has(id)) || 'email_me';
      window.T3KNO_CAL.formSendInfo({contactId: tags.contactId, reason});
    }
  });

  document.addEventListener('change', (event) => {
    if (event.target.id === 'pb-industry' && window.T3KNO_PLAYBOOK) {
      callTags.industry = event.target.value;
      const body = $('pb-industry-body');
      if (body) body.innerHTML = industryBody(event.target.value);
    } else if (event.target.id === 'pb-superpower') {
      callTags.superpower = event.target.value;
    }
  });

  const SPRINT_ERRORS = {
    contact_email_required: 'Add the business email to the profile first. Stripe sends the receipt there.',
    sprint_deposit_already_paid: 'This business already paid the sprint deposit. Check Payments.',
    sprint_week_full: 'Both sprint spots are booked this week. Offer next week, or the owner can override.',
    postal_address_required: 'Email is locked until the business postal address is set on the bridge (CAN-SPAM).',
    email_opted_out: 'This business asked for no emails.',
    do_not_contact: 'This business is marked do not call. Do not email them either.',
    first_touch_already_sent: 'A first-touch email already went to this business. Follow up by phone instead.',
    first_touch_daily_cap: 'The team hit today’s first-touch email cap. Send the rest tomorrow.',
    first_touch_incomplete: 'Add a subject and a real message before sending.',
    customer_email_required: 'Add an email address first.',
    first_touch_batch_empty: 'Tick at least one draft.',
    email_bounced: 'This address bounced before. Add a corrected email, or call instead.',
  };

  function sayOffer(error) {
    const msg = String(error && error.message ? error.message : error || '');
    if (SPRINT_ERRORS[msg]) crm().showToast(SPRINT_ERRORS[msg]);
    else sayError(error);
  }

  function contactById(contactId) {
    return ((crm().getBundle() && crm().getBundle().contacts) || []).find((c) => c.id === contactId) || null;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function sendSprintDeposit(contactId, override = false) {
    const c = contactById(contactId);
    if (!c) return;
    if (!c.email) {
      crm().showToast(SPRINT_ERRORS.contact_email_required);
      return;
    }
    const ok = await crm().confirmDialog({
      title: 'Send the $750 sprint deposit link?',
      sub: `${c.company || c.name} · 72-Hour Setup Sprint · $1,500 flat`,
      body: `<p>This emails a Stripe checkout link for the <strong>$750 deposit</strong> to <strong>${esc(c.email)}</strong> and adds a sprint scope with the $750 balance due at handoff.</p>
        <p class="meta">Send it only after they said yes on the call. The 72-hour clock starts when the deposit clears and their logo and brand assets arrive.</p>`,
      confirmLabel: 'Send deposit link',
    });
    if (!ok) return;
    try {
      const r = await crm().api(null, {action: 'startSprintDeposit', contactId, override});
      const copied = await copyText(r.checkoutUrl);
      crm().showToast(
        r.reused
          ? `Deposit link already sent today${copied ? ' · copied again' : ''}.`
          : `${r.mail && r.mail.skipped ? 'Email is off on the bridge; link created' : `Deposit link emailed to ${c.email}`}${copied ? ' · link copied' : ''}.`,
      );
      await crm().refresh();
      crm().openContact(contactId);
    } catch (error) {
      if (String(error && error.message) === 'sprint_week_full' && crm().getActor()?.role === 'owner') {
        const force = await crm().confirmDialog({
          title: 'Both sprint spots are booked this week',
          body: '<p>Taking a third sprint risks the 72-hour promise. Override only if delivery has room.</p>',
          confirmLabel: 'Override and send',
          danger: true,
        });
        if (force) return sendSprintDeposit(contactId, true);
        return;
      }
      sayOffer(error);
    }
  }

  async function openFirstTouch(contactId) {
    let draft;
    try {
      draft = await crm().api(null, {action: 'previewFirstTouch', contactId});
    } catch (error) {
      sayOffer(error);
      return;
    }
    if (draft.optedOut) return crm().showToast(SPRINT_ERRORS.email_opted_out);
    if (draft.doNotContact) return crm().showToast(SPRINT_ERRORS.do_not_contact);
    if (draft.alreadySentAt) return crm().showToast(SPRINT_ERRORS.first_touch_already_sent);
    const read = draft.finderRead;
    crm().openForm(
      'First-touch email',
      `One email per business · ${draft.sentToday}/${draft.dailyCap} sent by the team today`,
      `${draft.postalReady ? '' : `<p class="due-now">${esc(SPRINT_ERRORS.postal_address_required)}</p>`}
      ${read ? `<p class="meta"><strong>Finder read:</strong> ${esc(read.summary)}${read.dont ? ` <br /><strong>Don’t:</strong> ${esc(read.dont)}` : ''}</p>` : ''}
      <div class="form-grid">
        <div><label>To *</label><input id="ft-to" type="email" value="${esc(draft.to)}" placeholder="owner@business.com (from their contact page)" /></div>
        <div><label>Subject *</label><input id="ft-subject" type="text" maxlength="150" value="${esc(draft.subject)}" /></div>
        <div><label>Message * (read it, make it yours)</label><textarea id="ft-body" rows="12" maxlength="3000">${esc(draft.body)}</textarea></div>
      </div>
      <p class="meta">Added under your message, every time:<br />${esc(draft.footer).replace(/\n/g, '<br />')}</p>
      <p class="meta">If they reply “no thanks”, open Edit profile and tick “No info / follow-up emails”.</p>`,
      async () => {
        let r;
        try {
          if (!draft.postalReady) throw new Error('postal_address_required');
          r = await crm().api(null, {
            action: 'sendFirstTouch',
            contactId,
            to: $('ft-to').value.trim(),
            subject: $('ft-subject').value.trim(),
            body: $('ft-body').value.trim(),
          });
        } catch (error) {
          const msg = String(error && error.message ? error.message : error || '');
          throw new Error(SPRINT_ERRORS[msg] || msg);
        }
        crm().showToast(r.skipped ? 'Email is off on the bridge. Logged only.' : `Sent to ${r.to}. Follow-up set for 3 days.`);
        return r;
      },
      {submitLabel: 'Send email', wide: true, after: () => crm().openContact(contactId)},
    );
    if (!draft.postalReady) $('form-submit').disabled = true;
  }

  function scoreboardHtml(sb) {
    if (!sb) return '';
    const stat = (label, value, hint = '') =>
      `<div class="crm-stat"><span>${esc(label)}</span><strong>${esc(String(value))}</strong>${hint ? `<small class="meta">${esc(hint)}</small>` : ''}</div>`;
    return `<div class="panel desk-card scoreboard">
        <h3>Today’s scoreboard <span class="meta">· ${esc(sb.day)} Pacific</span></h3>
        <div class="crm-stats">
          ${stat('Calls logged', sb.calls)}
          ${stat('Marked called', sb.calledMarks)}
          ${stat('Discovery booked', sb.discoveryBooked)}
          ${stat('Strategy booked', sb.strategyBooked)}
          ${stat('First-touch emails', sb.firstTouchSent)}
          ${stat('Deposit links sent', sb.depositLinksSent)}
          ${stat('Deposits paid', sb.depositsPaid, sb.depositsPaidCents ? moneyCents(sb.depositsPaidCents) : '')}
          ${stat('Sprint spots this week', `${sb.sprint.booked}/${sb.sprint.cap}`)}
        </div>
      </div>`;
  }

  const NURTURE_STOPS = {
    unsubscribed: 'unsubscribed',
    do_not_contact: 'marked do not contact',
    booked: 'booked a call',
    deal_closed: 'deal closed',
    paid: 'paid',
    manual: 'stopped by staff',
    no_email: 'no email',
  };

  function shortWhen(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  }

  function emailDeskHtml(n, isOwner) {
    if (!n) return '';
    const blockers = [
      !n.configured ? 'listmonk is not connected on the bridge' : '',
      !n.postalReady ? 'the postal address is not set (CAN-SPAM)' : '',
      n.paused ? `paused${n.pausedBy ? ` by ${n.pausedBy}` : ''}` : '',
    ].filter(Boolean);
    const active = (n.active || [])
      .slice(0, 8)
      .map(
        (r) =>
          `<li><button type="button" class="linkish" data-open-contact="${esc(r.contactId)}">${esc(r.company || r.email)}</button> · email ${r.step + 1} of ${n.steps} · ${esc(shortWhen(r.nextAt))}</li>`,
      )
      .join('');
    const finished = (n.finished || [])
      .slice(0, 5)
      .map((r) => `<li>${esc(r.company || r.email)} · ${r.status === 'completed' ? 'all 3 sent' : esc(NURTURE_STOPS[r.stopReason] || r.stopReason || 'stopped')}</li>`)
      .join('');
    return `<div class="panel desk-card email-desk">
        <h3>Email desk</h3>
        <div class="email-desk-grid">
          <div>
            <h4>Morning first-touch batch</h4>
            <p class="meta">Finder prospects with an email on their own site who have never been emailed. Read each draft, untick any you would not send, then approve. One email per business, through hello@bonsaios.app.</p>
            <button type="button" class="btn btn-primary" data-batch-load>Load today’s drafts</button>
            <div id="batch-host"></div>
          </div>
          <div>
            <h4>Sprint follow-up emails</h4>
            <p class="meta">Warm leads only: anyone who got an info email, or that you added from their profile. Three emails over nine days via listmonk and Brevo, sent on weekdays 9–4 in their time zone. Each one stops by itself when they book, pay, or unsubscribe.</p>
            <p class="meta">${n.active.length} active · ${n.sentToday}/${n.dailyCap} sent today${blockers.length ? ` · <strong class="due-now">On hold: ${esc(blockers.join('; '))}</strong>` : ''}</p>
            ${active ? `<ul class="email-desk-list">${active}</ul>` : '<p class="meta">Nobody is in the sequence yet.</p>'}
            ${finished ? `<details><summary class="meta">Recently finished</summary><ul class="email-desk-list">${finished}</ul></details>` : ''}
            ${isOwner ? `<button type="button" class="btn btn-ghost btn-sm" data-nurture-pause="${n.paused ? '0' : '1'}">${n.paused ? 'Resume follow-up emails' : 'Pause all follow-up emails'}</button>` : ''}
          </div>
        </div>
      </div>`;
  }

  const DELIVERY_LABELS = {sent: 'sending', delivered: 'delivered', bounced: 'bounced', complained: 'marked spam', suppressed: 'blocked earlier', delivery_delayed: 'delayed', opened: 'delivered'};

  function autopilotHtml(o, isOwner) {
    if (!o) return '';
    const h = o.health || {};
    const pct = (x) => `${((x || 0) * 100).toFixed(1)}%`;
    let state;
    if (!o.enabled) state = 'Off';
    else if (o.paused) state = `Paused: ${o.pauseReason || 'by hand'}`;
    else if (!o.postalReady) state = 'On hold until the postal address is set on the bridge (CAN-SPAM)';
    else state = o.sentToday >= o.todaysLimit ? 'Done for today' : 'Running';
    const recent = (o.recent || [])
      .slice(0, 8)
      .map(
        (r) =>
          `<li><button type="button" class="linkish" data-open-contact="${esc(r.contactId)}">${esc(r.company || 'Contact')}</button> · ${
            r.kind === 'first_touch_bump' ? 'nudge' : 'first email'
          } · ${esc(DELIVERY_LABELS[r.event] || r.event)} · ${esc(shortWhen(r.at))}</li>`,
      )
      .join('');
    const ownerButtons = !isOwner
      ? ''
      : !o.enabled
        ? '<button type="button" class="btn btn-primary btn-sm" data-outreach-set="enabled:1">Turn on autopilot</button>'
        : `${
            o.paused
              ? '<button type="button" class="btn btn-primary btn-sm" data-outreach-set="paused:0">Resume</button>'
              : '<button type="button" class="btn btn-sm" data-outreach-set="paused:1">Pause</button>'
          } <button type="button" class="btn btn-ghost btn-sm" data-outreach-set="enabled:0">Turn off</button>`;
    return `<div class="panel desk-card autopilot${o.paused ? ' is-paused' : ''}">
        <h3>Outreach autopilot <span class="meta">· ${esc(state)}</span></h3>
        <p class="meta">Sends the first email to new Finder prospects by itself, then one friendly nudge 4 days later if they have not answered. Plain text from you, one at a time, 9–4 on weekdays in their time zone. It warms up slowly so Gmail and Outlook learn to trust us, and it stops itself if anyone marks us as spam or too many emails bounce.</p>
        <div class="crm-stats">
          <div class="crm-stat"><span>Sent today</span><strong>${esc(`${o.sentToday}/${o.todaysLimit}`)}</strong><small class="meta">${o.warmupDay ? `warm-up day ${esc(String(o.warmupDay))}, max ${esc(String(o.dailyMax))}` : `starts at ${esc(String(o.todaysLimit))}/day`}</small></div>
          <div class="crm-stat"><span>Waiting</span><strong>${esc(String(o.queued))}</strong><small class="meta">${esc(String(o.bumpsDue))} nudges due</small></div>
          <div class="crm-stat"><span>Delivered (7 days)</span><strong>${esc(`${h.delivered || 0}/${h.sent || 0}`)}</strong></div>
          <div class="crm-stat"><span>Bounces</span><strong>${esc(pct(h.bounceRate))}</strong><small class="meta">pauses over 3%</small></div>
          <div class="crm-stat"><span>Spam reports</span><strong>${esc(String(h.complained || 0))}</strong><small class="meta">any one pauses</small></div>
        </div>
        ${o.nextSendAt && o.enabled && !o.paused ? `<p class="meta">Next send no earlier than ${esc(shortWhen(o.nextSendAt))}.</p>` : ''}
        ${recent ? `<details><summary class="meta">Recent autopilot emails</summary><ul class="email-desk-list">${recent}</ul></details>` : ''}
        <p class="meta">When someone replies, open their profile and click <strong>Replied: interested</strong> (starts the sprint follow-ups) or <strong>Replied: not interested</strong> (no more email). That also cancels their nudge.</p>
        ${ownerButtons}
      </div>`;
  }

  let batchDrafts = [];

  async function loadBatch() {
    const host = $('batch-host');
    if (!host) return;
    host.innerHTML = '<p class="meta">Drafting…</p>';
    let r;
    try {
      r = await crm().api(null, {action: 'firstTouchBatch'});
    } catch (error) {
      host.innerHTML = '';
      sayOffer(error);
      return;
    }
    batchDrafts = r.drafts || [];
    if (!r.postalReady) {
      host.innerHTML = `<p class="due-now">${esc(SPRINT_ERRORS.postal_address_required)}</p>`;
      return;
    }
    if (!batchDrafts.length) {
      host.innerHTML = `<p class="meta">Nothing to send. ${r.sentToday}/${r.dailyCap} first-touch emails went out today. Run the Finder, or add an email to a prospect’s profile.</p>`;
      return;
    }
    host.innerHTML = `<p class="meta">${batchDrafts.length} drafts${r.waiting > batchDrafts.length ? ` (${r.waiting} waiting; today’s cap leaves room for ${batchDrafts.length})` : ''} · ${r.sentToday}/${r.dailyCap} sent today</p>
      ${batchDrafts
        .map(
          (d, i) => `<div class="batch-item">
            <label class="batch-head"><input type="checkbox" data-batch-pick="${i}" checked /> <strong>${esc(d.company)}</strong> · ${esc(d.to)}</label>
            <p class="meta">${esc(d.summary)}${d.dont ? ` · Don’t: ${esc(d.dont)}` : ''}${d.emailSourceUrl ? ` · <a href="${esc(d.emailSourceUrl)}" target="_blank" rel="noopener">where the email was published</a>` : ''}</p>
            <details><summary class="meta">Read / edit the draft</summary>
              <input type="text" maxlength="150" data-batch-subject="${i}" value="${esc(d.subject)}" />
              <textarea rows="9" maxlength="3000" data-batch-body="${i}">${esc(d.body)}</textarea>
            </details>
          </div>`,
        )
        .join('')}
      <button type="button" class="btn btn-primary" data-batch-send>Approve &amp; send selected</button>`;
  }

  async function sendBatch() {
    const host = $('batch-host');
    const items = batchDrafts
      .map((d, i) => {
        if (!host.querySelector(`[data-batch-pick="${i}"]`)?.checked) return null;
        return {
          contactId: d.contactId,
          to: d.to,
          subject: host.querySelector(`[data-batch-subject="${i}"]`).value.trim(),
          body: host.querySelector(`[data-batch-body="${i}"]`).value.trim(),
        };
      })
      .filter(Boolean);
    if (!items.length) return crm().showToast('Tick at least one draft.');
    const ok = await crm().confirmDialog({
      title: `Send ${items.length} first-touch email${items.length === 1 ? '' : 's'}?`,
      body: `<p>Each goes out once, from you, through hello@bonsaios.app with the postal address and “reply no thanks” line. Replies come to your inbox.</p>`,
      confirmLabel: `Send ${items.length}`,
    });
    if (!ok) return;
    host.querySelector('[data-batch-send]').disabled = true;
    host.insertAdjacentHTML('beforeend', '<p class="meta" id="batch-progress">Sending, about one per second…</p>');
    try {
      const r = await crm().api(null, {action: 'sendFirstTouchBatch', items});
      const failed = r.results.filter((x) => !x.ok);
      crm().showToast(
        `${r.sent} sent${failed.length ? ` · ${failed.length} not sent (${[...new Set(failed.map((f) => SPRINT_ERRORS[f.error] || f.error))].join('; ')})` : ''}.`,
      );
      await crm().refresh();
      renderToday();
    } catch (error) {
      sayOffer(error);
      renderToday();
    }
  }

  async function setNurtureEnrollment(contactId, on) {
    try {
      await crm().api(null, {action: on ? 'enrollNurture' : 'stopNurture', contactId, reason: 'manual'});
      crm().showToast(on ? 'Added. The first follow-up goes out in two days.' : 'Follow-up emails stopped.');
      await crm().refresh();
      crm().openContact(contactId);
    } catch (error) {
      sayOffer(error);
    }
  }

  async function renderToday() {
    const host = $('today-body');
    if (!host) return;
    host.innerHTML = '<p class="meta">Loading today…</p>';
    try {
      const [me, finder, scoreboard, nurture, outreach] = await Promise.all([
        crm().api(null, {action: 'me'}),
        crm().can('finder') ? crm().api(null, {action: 'finderList'}).catch(() => ({cards: []})) : Promise.resolve(null),
        crm().can('crm') || crm().can('calls') ? crm().api(null, {action: 'todayScoreboard'}).catch(() => null) : Promise.resolve(null),
        crm().can('crm') ? crm().api(null, {action: 'nurtureStatus'}).catch(() => null) : Promise.resolve(null),
        crm().can('crm') ? crm().api(null, {action: 'outreachStatus'}).catch(() => null) : Promise.resolve(null),
      ]);
      const waiting = finder ? (finder.cards || []).filter((card) => card.status === 'review').length : 0;
      const callbacks = me.callbacks || [];
      const open = me.openCall;
      const queue = (me.dialerQueue && me.dialerQueue.queue) || me.callQueue || [];
      const welcome = me.welcomePending || [];
      const drafts = me.agentDrafts || [];
      const role = (me.actor && me.actor.role) || '';
      const pk = me.pathkeeper || {};
      const dialer = me.dialer || {};
      const scout = me.scout || {};
      const closer = me.closer || {};
      const steward = me.steward || {};
      const qm = me.quartermaster || {};
      const scoutBriefs = me.scoutBriefs || [];
      const isOwner = role === 'owner';
      host.innerHTML = `
        ${dispositionForm(open)}
        ${scoreboardHtml(scoreboard)}
        ${autopilotHtml(outreach, role === 'owner')}
        ${emailDeskHtml(nurture, role === 'owner')}
        <div class="crm-stats">
          <div class="crm-stat"><span>Eligible now</span><strong>${esc(String(dialer.eligibleNow ?? queue.filter((q) => q.eligibleNow).length))}</strong></div>
          <div class="crm-stat"><span>Dialer queue</span><strong>${queue.length}</strong></div>
          <div class="crm-stat"><span>Scout briefs</span><strong>${scoutBriefs.length || scout.briefCount || 0}</strong></div>
          <div class="crm-stat"><span>Callbacks</span><strong>${callbacks.length}</strong></div>
          ${finder ? `<div class="crm-stat"><span>Finder waiting</span><strong>${waiting}</strong></div>` : ''}
          <div class="crm-stat"><span>Welcome pending</span><strong>${welcome.length}</strong></div>
          <div class="crm-stat"><span>Agent drafts</span><strong>${drafts.length}</strong></div>
        </div>
        <div class="panel desk-card">
          <h3>Dialer US National ${dialer.phase === 'live_ai' ? '· LIVE AI' : '· Assist'}</h3>
          <p class="meta">
            ${dialer.killed ? 'KILL_COLD_CALLER on — dials stopped. ' : ''}
            ${dialer.dryRun ? 'Dry-run on. ' : 'Dry-run off. '}
            Prospect-local Mon–Fri 09:00–17:00 (federal holidays off) ·
            Today ${esc(String(dialer.callsToday ?? 0))}/${esc(String((dialer.caps && dialer.caps.perDay) || 40))} ·
            ${dialer.campaignWindowOpen ? 'Campaign window open' : 'All US zones outside hours'} ·
            Twilio ${dialer.twilioConfigured ? 'ready' : 'not configured'}
          </p>
          <div class="hero-ctas">
            <button type="button" class="btn btn-primary" id="dialer-next">Dial next (eligible)</button>
            ${isOwner ? `<button type="button" class="btn" id="dialer-heartbeat">Refresh Dialer heartbeat</button>` : ''}
            ${isOwner ? `<button type="button" class="btn btn-ghost" id="dialer-scheduler">Scheduler tick</button>` : ''}
          </div>
        </div>
        <div class="panel desk-card">
          <h3>Pathkeeper</h3>
          <p class="meta">
            ${pk.killed ? 'KILL_PATHKEEPER on. ' : ''}
            ${pk.dryRun !== false ? 'Dry-run on (set PATHKEEPER_DRY_RUN=false to write). ' : 'Live writes. '}
            Last beat: ${esc((pk.lastHeartbeatAt || 'never').toString().slice(0, 19))} ·
            Rank: ${esc(String(pk.rankCount ?? 0))} · SOWs today: ${esc(String(pk.sowDraftsToday ?? 0))}
          </p>
          ${
            (pk.lastJobs || [])
              .slice(0, 6)
              .map((j) => `<span class="finder-chip">${esc(j.job || '')}</span>`)
              .join(' ') || '<p class="meta">No jobs yet — run heartbeat.</p>'
          }
          ${
            isOwner
              ? `<div class="hero-ctas" style="margin-top:0.75rem">
                  <button type="button" class="btn btn-primary" id="pk-heartbeat-dry">Pathkeeper dry-run</button>
                  <button type="button" class="btn" id="pk-heartbeat-live">Pathkeeper live beat</button>
                </div>`
              : ''
          }
        </div>
        <div class="panel desk-card">
          <h3>Crew · Scout · Closer · Steward · Quartermaster</h3>
          <p class="meta">
            Scout ${scout.killed ? 'KILL · ' : ''}${scout.dryRun !== false ? 'dry-run' : 'live'} · briefs ${esc(String(scout.briefsToday ?? 0))} today ·
            Closer ${closer.killed ? 'KILL · ' : ''}${closer.dryRun !== false ? 'dry-run' : 'live'} · proposals ${esc(String(closer.proposalsToday ?? 0))} ·
            Steward ${steward.killed ? 'KILL · ' : ''}${steward.dryRun !== false ? 'dry-run' : 'live'} · jobs ${esc(String(steward.jobsToday ?? 0))} ·
            QM ${qm.killed ? 'KILL · ' : ''}${qm.dryRun !== false ? 'dry-run' : 'live'} · Finder review ${esc(String(qm.finderReviewWaiting ?? waiting ?? 0))}
          </p>
          ${
            scoutBriefs
              .slice(0, 4)
              .map(
                (b) =>
                  `<p><strong>${esc(b.company || b.name)}</strong>
                    <span class="meta"> · ${esc((b.packageGuess && b.packageGuess.name) || '')}
                    ${b.eligibleNow ? ' · eligible now' : ''}
                    ${b.localTime ? ` · local ${esc(b.localTime)}` : ''}</span></p>`,
              )
              .join('') || '<p class="meta">No Scout briefs yet — run Scout heartbeat.</p>'
          }
          ${
            isOwner
              ? `<div class="hero-ctas" style="margin-top:0.75rem">
                  <button type="button" class="btn btn-primary" id="scout-heartbeat">Scout dry-run</button>
                  <button type="button" class="btn" id="closer-heartbeat">Closer dry-run</button>
                  <button type="button" class="btn" id="steward-heartbeat">Steward dry-run</button>
                  <button type="button" class="btn btn-ghost" id="qm-heartbeat">Quartermaster status</button>
                </div>`
              : ''
          }
        </div>
        ${role === 'sales' || role === 'owner' ? callScriptCard() : ''}
        <div class="panel desk-card">
          <h3>Call queue</h3>
          <p class="meta">Ranked by Pathkeeper when available. Dial, then log disposition before the next call.</p>
          ${
            queue
              .map(
                (row) =>
                  `<div class="desk-queue-row">
                    <div>
                      <strong>${esc(row.name)}</strong>
                      ${row.company ? ` · ${esc(row.company)}` : ''}
                      ${row.eligibleNow ? '<span class="finder-chip call">Eligible now</span>' : ''}
                      <span class="meta"> · ${esc(row.phone)}${
                        row.localTime
                          ? ` · local ${esc(row.localTime)}`
                          : row.timezone
                            ? ` · ${esc(row.region || '')} ${esc(row.timezone)}`
                            : ''
                      }${
                        row.timezone && row.localTime ? ` · ${esc(row.region || '')}` : ''
                      }${row.stage ? ` · ${esc(row.stage)}` : ''}${
                        row.lastDisposition ? ` · last: ${esc(row.lastDisposition)}` : ''
                      }${!row.eligibleNow && row.eligibleReason ? ` · ${esc(row.eligibleReason)}` : ''}</span>
                    </div>
                    <div class="hero-ctas" style="margin:0">
                      <button type="button" class="btn btn-primary btn-sm" data-dial="${esc(row.contactId)}">Dial</button>
                      <button type="button" class="btn btn-sm" data-open-contact="${esc(row.contactId)}">Open</button>
                    </div>
                  </div>`,
              )
              .join('') || '<p class="meta">No dial-ready contacts yet. Promote Finder cards or add a phone on a contact.</p>'
          }
        </div>
        <div class="panel desk-card">
          <h3>Callbacks</h3>
          ${
            callbacks
              .map(
                (row) =>
                  `<p><button type="button" class="btn btn-sm" data-open-contact="${esc(row.contactId)}">${esc(row.body)}</button> <span class="meta">${esc(row.meta && row.meta.callbackOn)}</span></p>`,
              )
              .join('') || '<p class="meta">No callbacks flagged.</p>'
          }
        </div>
        <div class="panel desk-card">
          <h3>Welcome emails</h3>
          <p class="meta">Auto-sends when discovery is paid or booked (if Resend is configured). Deposit unlocks the full onboarding welcome. You can also send manually.</p>
          ${
            welcome
              .map(
                (row) =>
                  `<div class="desk-queue-row">
                    <div><strong>${esc(row.name)}</strong> · ${esc(row.title)} <span class="meta">${esc(row.kind)} · ${esc(row.email)}</span></div>
                    <button type="button" class="btn btn-sm btn-primary" data-welcome="${esc(row.dealId)}" data-welcome-kind="${esc(row.kind)}">Send now</button>
                  </div>`,
              )
              .join('') || '<p class="meta">No pending welcomes.</p>'
          }
        </div>
        <div class="panel desk-card">
          <h3>Agent drafts (approve before send)</h3>
          <p class="meta">Solutions agent parks outreach here. Humans send — no cold auto-email.</p>
          ${
            drafts
              .map(
                (row) =>
                  `<article class="desk-draft">
                    <p><strong>${esc((row.meta && row.meta.subject) || 'Draft')}</strong>
                      <span class="meta">${esc((row.meta && row.meta.channel) || '')} · ${esc((row.meta && row.meta.business) || '')}</span></p>
                    <pre class="desk-draft-body">${esc((row.body || '').slice(0, 600))}</pre>
                    <div class="hero-ctas">
                      <button type="button" class="btn btn-sm" data-draft-status="${esc(row.id)}" data-status="approved">Mark approved</button>
                      <button type="button" class="btn btn-sm" data-draft-status="${esc(row.id)}" data-status="sent">Mark sent</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-draft-status="${esc(row.id)}" data-status="discarded">Discard</button>
                      ${row.contactId ? `<button type="button" class="btn btn-sm" data-open-contact="${esc(row.contactId)}">Open contact</button>` : ''}
                    </div>
                  </article>`,
              )
              .join('') || '<p class="meta">No agent drafts waiting.</p>'
          }
        </div>
        <p class="meta">B2B published numbers only. Honor DNC. Do not invent a problem the page does not show.</p>`;
      $('disp-save') && ($('disp-save').onclick = () => saveDisposition(open.id).catch(sayError));
      const dialNext = $('dialer-next');
      if (dialNext) {
        dialNext.onclick = async () => {
          try {
            const data = await crm().api(null, {action: 'dialerAssistNext'});
            if (data.dryRun) {
              crm().showToast('Dry-run: ' + ((data.next && data.next.name) || 'next') + ' — no dial placed');
              return;
            }
            if (data.dialer === 'twilio') {
              await placeTwilioCall(data.to);
            } else if (window.solutionsDesk && window.solutionsDesk.openVoice) {
              await window.solutionsDesk.openVoice({
                employeeId: (crm().getActor() && crm().getActor().employeeId) || 'operator',
                url: data.dialUrl,
              });
            } else if (data.dialUrl) {
              window.open(data.dialUrl, 'google-voice', 'noopener,noreferrer,width=1100,height=800');
            }
            crm().showToast('Dial opened — log disposition before next');
            crm().showView('calls');
          } catch (error) {
            sayError(error);
          }
        };
      }
      const dh = $('dialer-heartbeat');
      if (dh) {
        dh.onclick = async () => {
          try {
            await crm().api(null, {action: 'coldCallerHeartbeat', forceBrief: true});
            crm().showToast('Dialer heartbeat ok');
            await renderToday();
          } catch (error) {
            sayError(error);
          }
        };
      }
      const ds = $('dialer-scheduler');
      if (ds) {
        ds.onclick = async () => {
          try {
            const data = await crm().api(null, {action: 'dialerSchedulerTick'});
            const auto = data.autoDial || {};
            crm().showToast(
              auto.ok
                ? 'Scheduler placed dial ' + (auto.callSid || '')
                : 'Scheduler · ' + (auto.skipped ? auto.reason : auto.error || 'ok'),
            );
            await renderToday();
          } catch (error) {
            sayError(error);
          }
        };
      }
      const pkDry = $('pk-heartbeat-dry');
      if (pkDry) {
        pkDry.onclick = async () => {
          try {
            const data = await crm().api(null, {action: 'pathkeeperHeartbeat', dryRun: true});
            crm().showToast('Pathkeeper dry-run · ' + (data.jobCount || 0) + ' jobs');
            await renderToday();
          } catch (error) {
            sayError(error);
          }
        };
      }
      const pkLive = $('pk-heartbeat-live');
      if (pkLive) {
        pkLive.onclick = async () => {
          try {
            const data = await crm().api(null, {action: 'pathkeeperHeartbeat', dryRun: false});
            crm().showToast('Pathkeeper live · ' + (data.jobCount || 0) + ' jobs');
            await renderToday();
          } catch (error) {
            sayError(error);
          }
        };
      }
      const bindBeat = (id, action, label) => {
        const el = $(id);
        if (!el) return;
        el.onclick = async () => {
          try {
            const data = await crm().api(null, {action, dryRun: true, forceBrief: true});
            crm().showToast(`${label} · ${data.jobCount ?? (data.jobs && data.jobs.length) ?? 0} jobs`);
            await renderToday();
          } catch (error) {
            sayError(error);
          }
        };
      };
      bindBeat('scout-heartbeat', 'scoutHeartbeat', 'Scout');
      bindBeat('closer-heartbeat', 'closerHeartbeat', 'Closer');
      bindBeat('steward-heartbeat', 'stewardHeartbeat', 'Steward');
      bindBeat('qm-heartbeat', 'quartermasterHeartbeat', 'Quartermaster');
      host.querySelectorAll('[data-dial]').forEach((btn) => {
        btn.onclick = () => dial(btn.getAttribute('data-dial')).catch(sayError);
      });
      host.querySelectorAll('[data-welcome]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            const dealId = btn.getAttribute('data-welcome');
            const kind = btn.getAttribute('data-welcome-kind');
            if (kind === 'onboard') await crm().api(null, {action: 'sendWelcomeEmail', dealId});
            else await crm().api(null, {action: 'sendDiscoveryWelcome', dealId, trigger: 'manual'});
            crm().showToast('Welcome email queued');
            await renderToday();
          } catch (error) {
            sayError(error);
          }
        };
      });
      host.querySelectorAll('[data-draft-status]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await crm().api(null, {
              action: 'resolveAgentDraft',
              activityId: btn.getAttribute('data-draft-status'),
              status: btn.getAttribute('data-status'),
            });
            crm().showToast('Draft updated');
            await renderToday();
          } catch (error) {
            sayError(error);
          }
        };
      });
    } catch (error) {
      host.innerHTML = '';
      sayError(error);
    }
  }

  async function renderCalls() {
    const host = $('calls-body');
    if (!host) return;
    host.innerHTML = '<p class="meta">Loading calls…</p>';
    try {
      const me = await crm().api(null, {action: 'me'});
      const employee = (me.me && me.me.employee) || {};
      const calls = (crm().getBundle().activities || []).filter((row) => row.type === 'call').slice(0, 20);
      const twilio = employee.dialer === 'twilio';
      host.innerHTML = `
        ${dispositionForm(me.openCall)}
        <div class="panel desk-card">
          <h3>${twilio ? 'Twilio line' : 'Google Voice'}</h3>
          <p class="meta">${twilio ? 'This employee opted into Twilio. Caller ID is the Twilio number, or a Voice number only after Twilio verifies it.' : 'Sign into your own Google account in the Voice window. The desk cannot read the number from Google, so confirm it here. The company (909) line stays the public inbound number.'}</p>
          <div class="form-grid two">
            <div><label>Google account email</label><input id="line-google" type="email" value="${esc(employee.googleEmail || '')}" ${twilio ? '' : ''} /></div>
            <div><label>Your Voice number</label><input id="line-voice" type="tel" value="${esc(employee.voiceE164 || '')}" placeholder="+19095550100" /></div>
          </div>
          <div class="hero-ctas" style="margin-top:0.8rem">
            <button type="button" class="btn btn-primary" id="line-save">Save my line</button>
            <button type="button" class="btn" id="line-google-open">Open Google Voice</button>
            <button type="button" class="btn btn-ghost" id="line-chrome">Open in Chrome</button>
          </div>
        </div>
        <div class="panel desk-card">
          <h3>Recent calls</h3>
          ${
            calls
              .map(
                (row) =>
                  `<p><strong>${esc((row.meta && row.meta.disposition) || row.meta && row.meta.status || 'call')}</strong> ${esc(row.body)} <span class="meta">${esc((row.createdAt || '').slice(0, 16))}</span></p>`,
              )
              .join('') || '<p class="meta">No calls logged yet.</p>'
          }
        </div>`;
      if (me.openCall) $('disp-save').onclick = () => saveDisposition(me.openCall.id).catch(sayError);
      $('line-save').onclick = async () => {
        try {
          await crm().api(null, {
            action: 'updateMyLine',
            googleEmail: $('line-google').value.trim(),
            voiceE164: $('line-voice').value.trim(),
          });
          crm().showToast('Line saved');
          await crm().refresh();
        } catch (error) {
          sayError(error);
        }
      };
      $('line-google-open').onclick = async () => {
        const actor = crm().getActor() || {};
        if (window.solutionsDesk && window.solutionsDesk.connectGoogle) {
          try {
            const info = await window.solutionsDesk.connectGoogle({employeeId: actor.employeeId || 'operator'});
            if (info && info.email && $('line-google')) $('line-google').value = info.email;
            crm().showToast(info && info.email ? 'Connected ' + info.email : 'Voice window opened. Sign in, then save the email and number.');
          } catch (error) {
            sayError(error);
          }
        } else {
          window.open('https://voice.google.com/', 'google-voice', 'noopener,noreferrer,width=1100,height=800');
        }
      };
      $('line-chrome').onclick = () => {
        const url = 'https://voice.google.com/';
        if (window.solutionsDesk && window.solutionsDesk.openExternal) window.solutionsDesk.openExternal(url);
        else window.open(url, '_blank', 'noopener,noreferrer');
      };
    } catch (error) {
      host.innerHTML = '';
      sayError(error);
    }
  }

  let finderFilter = 'all';

  function strategyBlock(card) {
    const strat = card.strategy || {};
    const primary = strat.primary?.serviceTitle || card.serviceTitle;
    const tooling = Array.isArray(strat.tooling) ? strat.tooling : [];
    const ideas = Array.isArray(strat.ideas) ? strat.ideas : [];
    const chips = ideas
      .slice(0, 4)
      .map((idea) => `<span class="finder-chip idea">${esc(idea.name || '')}</span>`)
      .join('');
    const toolLines = tooling
      .slice(0, 4)
      .map((row) => `<li>${esc(row.serviceTitle || row.title || '')}</li>`)
      .join('');
    if (!primary && !toolLines && !chips) {
      return '<p class="meta">No pitch from this page — do not invent a problem.</p>';
    }
    return `
      ${primary ? `<p><strong>${esc(primary)}</strong>${strat.packageName ? ` · ${esc(strat.packageName)}` : ''}${
        card.estimateUsd || strat.estimateUsd ? ` · ~$${esc(String(card.estimateUsd || strat.estimateUsd))}` : ''
      }</p>` : '<p class="meta">No website pitch.</p>'}
      ${toolLines ? `<p class="meta">Tooling</p><ul class="finder-tooling">${toolLines}</ul>` : ''}
      ${chips ? `<div class="finder-chips">${chips}</div>` : ''}
    `;
  }

  function bookContactForCard(card) {
    const contacts = crm().getBundle().contacts || [];
    if (card.contactId) {
      const byId = contacts.find((c) => c.id === card.contactId);
      if (byId) return byId;
    }
    const phone = digits(card.phone);
    return (phone && contacts.find((c) => digits(c.phone).slice(-10) === phone.slice(-10))) || null;
  }

  function calledCell(card) {
    const contact = bookContactForCard(card);
    if (!contact) return '<span class="meta">New</span>';
    const s = contact.callSummary || {};
    const count = Number(s.count) || 0;
    if (contact.doNotCall) return '<span class="status-chip dnc">Do not call</span>';
    if (!count && contact.called) {
      const by = contact.calledBy && contact.calledBy.name ? ` by ${contact.calledBy.name}` : '';
      return `<button type="button" class="link-btn called-chip" data-open-contact="${esc(contact.id)}">Marked called${esc(by)}</button>`;
    }
    if (!count) return `<button type="button" class="link-btn" data-open-contact="${esc(contact.id)}">On file · not called</button>`;
    const label = (DISPOSITIONS.find(([id]) => id === s.lastDisposition) || [null, s.lastDisposition || 'Logged'])[1];
    const when = s.lastAt ? new Date(s.lastAt).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) : '';
    return `<button type="button" class="link-btn called-chip" data-open-contact="${esc(contact.id)}">Called ${count}× · ${esc(label)}${when ? ' · ' + esc(when) : ''}</button>`;
  }

  function finderResultsTable(cards) {
    const list = cards || [];
    if (!list.length) return '';
    const rows = list
      .slice(0, 40)
      .map((card) => {
        const blocked = card.verdict === 'disqualify' || card.verdict === 'refused' || card.status === 'dnc';
        let action = '<span class="meta">Skip</span>';
        if (!blocked && card.status === 'prospect' && card.contactId) {
          action = `<button type="button" class="btn btn-sm" data-finder-open="${esc(card.contactId)}">Open profile</button> <button type="button" class="btn btn-sm btn-ghost" data-first-touch="${esc(card.contactId)}">Draft email</button>`;
        } else if (!blocked && card.phone) {
          action = `<button type="button" class="btn btn-sm btn-primary" data-finder-queue="${esc(card.id)}">Queue call</button>`;
        } else if (!blocked) {
          action = '<span class="meta">No phone</span>';
        }
        return `<tr>
          <td><strong>${esc(card.name)}</strong><div class="meta">${esc(card.address || card.trade || '')}</div></td>
          <td>${siteChip(card.verdict, card.website)}</td>
          <td>${esc(card.phone || '—')}</td>
          <td>${calledCell(card)}</td>
          <td>${action}</td>
        </tr>`;
      })
      .join('');
    return `<div class="panel table-wrap">
      <h3 class="crm-subhead">Results · ${list.length}</h3>
      <p class="meta">Site chip is the public homepage read. History shows whether we already have the business on file and how the last call went. Queue call adds the prospect and opens its profile. Open profile goes straight to a business already in the book. Neither one dials. Draft email opens a reviewed first-touch note you edit and send yourself.</p>
      <table class="crm-table">
        <thead><tr><th>Business</th><th>Site</th><th>Phone</th><th>History</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }

  function finderCard(card) {
    const blocked = card.verdict === 'disqualify' || card.verdict === 'refused' || card.status === 'dnc';
    const badge = card.source === 'morning' ? '<span class="finder-chip morning">Morning</span>' : '';
    const ready = card.callReady ? '<span class="finder-chip call">Call-ready</span>' : card.softOnly ? '<span class="finder-chip soft">Soft</span>' : '';
    return `<article class="panel desk-card finder-card" data-bucket="${esc(card.bucket || '')}" data-source="${esc(card.source || '')}" data-verdict="${esc(card.verdict || '')}">
      <header class="finder-card-head">
        <h3>${esc(card.name)}</h3>
        <span class="meta">${esc(card.verdict || 'unread')} · ${esc(card.status)}</span>
      </header>
      <div class="finder-chips">${badge}${ready}</div>
      <p>${esc(card.address || '')}</p>
      <p class="meta">${esc(card.phone || 'No listing phone')} · ${card.website ? `<a href="${esc(card.website)}" target="_blank" rel="noopener">${esc(card.website)}</a>` : 'No website'}${
        card.noSolicit
          ? ' · <strong>Site says no solicitation: do not email</strong>'
          : card.publishedEmail
            ? ` · Email on their site: <a href="${esc(card.emailSourceUrl || card.website)}" target="_blank" rel="noopener">${esc(card.publishedEmail)}</a>`
            : ''
      }</p>
      ${strategyBlock(card)}
      <p>${esc(card.say || card.summary || '')}</p>
      ${card.dont ? `<p class="meta">${esc(card.dont)}</p>` : ''}
      ${card.attribution ? `<p class="meta">Listing data: ${esc(card.attribution)}</p>` : ''}
      <div class="hero-ctas">
        ${blocked || card.status === 'prospect' ? '' : `<button type="button" class="btn btn-primary" data-finder-add="${esc(card.id)}">Add prospect</button>`}
        ${blocked ? '' : card.status === 'prospect' && card.contactId ? `<button type="button" class="btn" data-finder-open="${esc(card.contactId)}">Open profile</button><button type="button" class="btn btn-ghost" data-first-touch="${esc(card.contactId)}">Draft email</button>` : card.phone ? `<button type="button" class="btn" data-finder-queue="${esc(card.id)}">Queue call</button>` : ''}
        ${card.status === 'review' ? `<button type="button" class="btn" data-finder-skip="${esc(card.id)}">Skip</button>` : ''}
        ${card.status !== 'dnc' ? `<button type="button" class="btn btn-ghost" data-finder-dnc="${esc(card.id)}">Do not call</button>` : ''}
      </div>
    </article>`;
  }

  function filterCards(cards) {
    const list = cards || [];
    if (finderFilter === 'morning') return list.filter((c) => c.source === 'morning');
    if (finderFilter === 'dated') return list.filter((c) => c.callReady || c.verdict === 'dated');
    if (finderFilter === 'soft') return list.filter((c) => c.softOnly);
    if (finderFilter === 'disqualify') {
      return list.filter((c) => c.verdict === 'disqualify' || c.verdict === 'refused' || c.bucket === 'skip');
    }
    return list;
  }

  async function renderFinder() {
    const host = $('finder-body');
    if (!host) return;
    host.innerHTML = '<p class="meta">Loading finder…</p>';
    try {
      const data = await crm().api(null, {action: 'finderList'});
      const isOwner = crm().getActor && crm().getActor()?.role === 'owner';
      const filtered = filterCards(data.cards || []);
      const latest = data.latestReport;
      host.innerHTML = `
        <div class="panel desk-card">
          <div class="form-grid two">
            <div><label>Trade</label><input id="finder-trade" type="text" placeholder="HVAC contractor" /></div>
            <div><label>City</label><input id="finder-city" type="text" placeholder="Rancho Cucamonga" /></div>
          </div>
          <div class="finder-filters" role="group" aria-label="Quick trades">
            ${QUICK_TRADES.map((trade) => `<button type="button" class="nav-btn" data-quick-trade="${esc(trade)}">${esc(trade.replace(' contractor', ''))}</button>`).join('')}
          </div>
          <div class="hero-ctas" style="margin-top:0.8rem">
            <button type="button" class="btn btn-primary" id="finder-search">Find businesses</button>
            ${isOwner ? `<button type="button" class="btn" id="finder-morning">Run morning batch now</button>` : ''}
            ${latest ? `<button type="button" class="btn btn-ghost" id="finder-report">Latest report (${esc(latest.date)})</button>` : ''}
            <span class="meta">${
              data.googlePlacesKeyPresent
                ? 'Google Places key is set (OSM fallback if Places API is blocked).'
                : data.placesConfigured
                  ? 'Business search ready via OpenStreetMap fallback.'
                  : 'Places key missing — homepage reader still works.'
            } ${data.readsLeft} desk reads left · ${data.morningReadsLeft ?? '—'} morning reads left.</span>
          </div>
          <div class="form-grid" style="margin-top:0.8rem">
            <div><label>Or read one public homepage</label><input id="finder-url" type="url" placeholder="https://example.com" /></div>
            <button type="button" class="btn" id="finder-audit">Read this page</button>
          </div>
          <div class="finder-filters" role="group" aria-label="Filter cards">
            ${['all', 'morning', 'dated', 'soft', 'disqualify']
              .map(
                (id) =>
                  `<button type="button" class="nav-btn${finderFilter === id ? ' is-active' : ''}" data-finder-filter="${id}">${
                    id === 'all' ? 'All' : id === 'dated' ? 'Call-ready' : id.charAt(0).toUpperCase() + id.slice(1)
                  }</button>`,
              )
              .join('')}
          </div>
          <p class="meta">One homepage. robots.txt is respected. No email harvest, no private networks, no auto-dial. Morning batch fills the queue — you still Add prospect.</p>
        </div>
        ${finderResultsTable(filtered)}
        <div class="finder-list">${filtered.map(finderCard).join('') || '<p class="meta">No cards for this filter.</p>'}</div>`;
      $('finder-search').onclick = async () => {
        try {
          await crm().api(null, {action: 'finderSearch', trade: $('finder-trade').value.trim(), city: $('finder-city').value.trim()});
          crm().showToast('Review the cards. Nothing was added to the CRM.');
          await renderFinder();
        } catch (error) {
          sayError(error);
        }
      };
      host.querySelectorAll('[data-quick-trade]').forEach((btn) => {
        btn.onclick = () => {
          const input = $('finder-trade');
          if (input) input.value = btn.getAttribute('data-quick-trade');
        };
      });
      $('finder-audit').onclick = async () => {
        try {
          await crm().api(null, {action: 'finderAudit', url: $('finder-url').value.trim()});
          await renderFinder();
        } catch (error) {
          sayError(error);
        }
      };
      const morningBtn = $('finder-morning');
      if (morningBtn) {
        morningBtn.onclick = async () => {
          const ok = await crm().confirmDialog({
            title: 'Run the morning Places batch now?',
            body: '<p>Cards stay in review. Nothing is dialed or added as a prospect.</p>',
            confirmLabel: 'Run batch',
          });
          if (!ok) return;
          morningBtn.disabled = true;
          try {
            const result = await crm().api(null, {action: 'finderMorningRun', sendEmail: true});
            crm().showToast(`Morning batch: ${(result.cards || []).length} cards. Check email for the report.`);
            await renderFinder();
          } catch (error) {
            sayError(error);
            morningBtn.disabled = false;
          }
        };
      }
      const reportBtn = $('finder-report');
      if (reportBtn && latest) {
        reportBtn.onclick = async () => {
          try {
            const report = await crm().api(null, {action: 'finderReport', date: latest.date});
            const blob = new Blob([report.markdown || ''], {type: 'text/markdown;charset=utf-8'});
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `morning-finder-${latest.date}.md`;
            a.click();
            URL.revokeObjectURL(url);
            crm().showToast('Report downloaded');
          } catch (error) {
            sayError(error);
          }
        };
      }
      host.querySelectorAll('[data-finder-filter]').forEach((btn) => {
        btn.onclick = () => {
          finderFilter = btn.dataset.finderFilter;
          renderFinder();
        };
      });
      host.querySelectorAll('[data-finder-add]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await crm().api(null, {action: 'promoteFinder', cardId: btn.dataset.finderAdd});
            crm().showToast('Prospect added');
            await crm().refresh();
            await renderFinder();
          } catch (error) {
            sayError(error);
          }
        };
      });
      host.querySelectorAll('[data-finder-skip]').forEach((btn) => {
        btn.onclick = async () => {
          await crm().api(null, {action: 'finderStatus', cardId: btn.dataset.finderSkip, status: 'skipped'});
          await renderFinder();
        };
      });
      host.querySelectorAll('[data-finder-dnc]').forEach((btn) => {
        btn.onclick = async () => {
          await crm().api(null, {action: 'finderStatus', cardId: btn.dataset.finderDnc, status: 'dnc'});
          await renderFinder();
        };
      });
      host.querySelectorAll('[data-finder-queue]').forEach((btn) => {
        btn.onclick = () => queueFinderCard(btn.getAttribute('data-finder-queue')).catch(sayError);
      });
      host.querySelectorAll('[data-finder-open]').forEach((btn) => {
        btn.onclick = () => openFinderProfile(btn.getAttribute('data-finder-open')).catch(sayError);
      });
    } catch (error) {
      host.innerHTML = '';
      sayError(error);
    }
  }

  function peopleNav() {
    const tabs = [
      ['directory', 'Directory'],
      ['time', 'Time'],
      ['pto', 'PTO'],
      ['commissions', 'Commissions'],
      ['pay', 'Pay runs'],
      ['documents', 'Documents'],
    ];
    return `<div class="people-tabs">${tabs
      .map(
        ([id, label]) =>
          `<button type="button" class="nav-btn${peopleTab === id ? ' is-active' : ''}" data-people="${id}">${label}</button>`,
      )
      .join('')}</div>`;
  }

  async function renderPeople() {
    const host = $('people-body');
    if (!host || !crm().can('hr')) return;
    host.innerHTML = '<p class="meta">Loading people…</p>';
    try {
      const data = await crm().api(null, {action: 'hrList'});
      const owner = crm().getActor() && crm().getActor().role === 'owner';
      const employees = data.employees || [];
      let body = '';
      if (peopleTab === 'directory') {
        body = `<div class="panel table-wrap"><table class="crm-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Type</th><th>Pay</th><th>Rate</th><th>PTO</th><th>Voice</th></tr></thead><tbody>
          ${employees
            .map(
              (row) =>
                `<tr><td>${esc(row.name)}${row.active ? '' : ' <span class="meta">inactive</span>'}</td><td>${esc(row.email)}</td><td>${esc(row.role)}</td><td>${esc(row.employmentType)} · ${esc(row.payType)}</td><td>${esc(row.payType)}</td><td>${moneyCents(row.payRateCents)}</td><td>${esc(row.ptoBalanceHours)} h</td><td>${esc(row.dialer)} ${esc(row.voiceE164 || '')}</td></tr>`,
            )
            .join('') || '<tr><td colspan="8">No employees yet.</td></tr>'}
        </tbody></table></div>
        ${
          owner
            ? `<div class="panel desk-card"><h3>Add or update an employee</h3>
            <div class="form-grid two">
              <div><label>Name</label><input id="emp-name" type="text" /></div>
              <div><label>Work email</label><input id="emp-email" type="email" /></div>
              <div><label>Role</label><select id="emp-role" class="stage-select"><option value="sales">Sales</option><option value="delivery">Delivery</option><option value="hr">HR</option><option value="owner">Owner</option></select></div>
              <div><label>Password</label><input id="emp-password" type="password" placeholder="8+ characters, blank keeps the current password" /></div>
              <div><label>Start date</label><input id="emp-start" type="date" /></div>
              <div><label>Employment</label><select id="emp-employment" class="stage-select"><option value="w2">W-2</option><option value="contractor">Contractor</option></select></div>
              <div><label>Pay type</label><select id="emp-pay-type" class="stage-select"><option value="hourly">Hourly</option><option value="salary">Salary</option></select></div>
              <div><label>Rate in cents</label><input id="emp-rate" type="number" min="0" step="1" placeholder="2500 = $25/hr, or annual cents if salary" /></div>
              <div><label>PTO hours balance</label><input id="emp-pto" type="number" min="0" step="0.5" value="0" /></div>
              <div><label>Dialer</label><select id="emp-dialer" class="stage-select"><option value="google-voice">Google Voice</option><option value="twilio">Twilio</option></select></div>
            </div>
            <p class="meta">Do not type an SSN, bank account, or tax form. Those stay with the payroll company. Twilio is off unless you choose it here.</p>
            <button type="button" class="btn btn-primary" id="emp-save">Save employee</button></div>`
            : ''
        }`;
      } else if (peopleTab === 'time') {
        body = `<div class="panel desk-card">${(data.timeEntries || [])
          .map(
            (row) =>
              `<p>${esc(row.date)} · ${esc(row.hours)} h · ${esc(row.status)} ${
                row.status === 'submitted'
                  ? `<button type="button" class="btn btn-sm" data-time-approve="${esc(row.id)}">Approve</button>`
                  : ''
              }</p>`,
          )
          .join('') || '<p class="meta">No time entries.</p>'}</div>`;
      } else if (peopleTab === 'pto') {
        body = `<div class="panel desk-card">${(data.ptoRequests || [])
          .map(
            (row) =>
              `<p>${esc(row.startDate)}–${esc(row.endDate)} · ${esc(row.hours)} h · ${esc(row.status)} ${
                row.status === 'pending'
                  ? `<button type="button" class="btn btn-sm" data-pto="approved" data-pto-id="${esc(row.id)}">Approve</button> <button type="button" class="btn btn-sm btn-ghost" data-pto="declined" data-pto-id="${esc(row.id)}">Decline</button>`
                  : ''
              }</p>`,
          )
          .join('') || '<p class="meta">No PTO requests.</p>'}</div>`;
      } else if (peopleTab === 'commissions') {
        const deals = (crm().getBundle().deals || []).filter((deal) =>
          ['won', 'delivery', 'delivered', 'retainer'].includes(deal.stage),
        );
        body = `<div class="panel desk-card"><h3>New commission</h3>
          <div class="form-grid two">
            <div><label>Employee</label><select id="com-emp" class="stage-select">${employees.map((row) => `<option value="${esc(row.id)}">${esc(row.name)}</option>`).join('')}</select></div>
            <div><label>Won scope</label><select id="com-deal" class="stage-select">${deals.map((deal) => `<option value="${esc(deal.id)}">${esc(deal.title)} · ${crm().money(deal.estimate)}</option>`).join('')}</select></div>
            <div><label>Mode</label><select id="com-mode" class="stage-select"><option value="percent">Percent of estimate</option><option value="flat">Flat cents</option></select></div>
            <div><label>Percent or flat cents</label><input id="com-amount" type="number" min="0" step="0.1" /></div>
          </div>
          <button type="button" class="btn btn-primary" id="com-save">Create commission</button>
          <div style="margin-top:1rem">${(data.commissions || [])
            .map(
              (row) =>
                `<p>${esc(row.status)} · ${moneyCents(row.amountCents)} · ${esc(row.dealId)} ${
                  row.status === 'pending'
                    ? `<button type="button" class="btn btn-sm" data-com-approve="${esc(row.id)}">Approve</button>`
                    : ''
                }</p>`,
            )
            .join('') || '<p class="meta">No commissions.</p>'}</div></div>`;
      } else if (peopleTab === 'pay') {
        body = `<div class="panel desk-card"><h3>Pay run</h3>
          <p class="meta">Hours times rate, plus approved commissions. Export the CSV and enter it in the payroll company. This desk does not file taxes or send ACH.</p>
          <div class="form-grid two">
            <div><label>Start</label><input id="pay-start" type="date" /></div>
            <div><label>End</label><input id="pay-end" type="date" /></div>
          </div>
          <button type="button" class="btn" id="pay-build">Build draft</button>
          ${(data.payRuns || [])
            .map(
              (run) =>
                `<div class="pay-row"><div><strong>${esc(run.start)} – ${esc(run.end)}</strong><span class="meta">${esc(run.status)} · ${(run.lines || []).length} people</span></div><div>${
                  run.status === 'draft' && owner
                    ? `<button type="button" class="btn btn-sm" data-pay-approve="${esc(run.id)}">Approve</button>`
                    : ''
                } ${owner ? `<button type="button" class="btn btn-sm btn-ghost" data-pay-csv="${esc(run.id)}">CSV</button>` : ''}</div></div>`,
            )
            .join('')}</div>`;
      } else {
        body = `<div class="panel desk-card"><h3>Document pointer</h3>
          <p class="meta">Title plus a private location. Do not put the file in the public site folder.</p>
          <div class="form-grid two">
            <div><label>Employee</label><select id="doc-emp" class="stage-select">${employees.map((row) => `<option value="${esc(row.id)}">${esc(row.name)}</option>`).join('')}</select></div>
            <div><label>Title</label><input id="doc-title" type="text" /></div>
            <div><label>Private pointer</label><input id="doc-pointer" type="text" placeholder="vault://offers/alex-2026" /></div>
          </div>
          <button type="button" class="btn" id="doc-save">Save pointer</button>
          ${(data.documents || []).map((row) => `<p>${esc(row.title)} · ${esc(row.pointer)}</p>`).join('') || '<p class="meta">No documents.</p>'}
          </div>`;
      }
      host.innerHTML = peopleNav() + body;
      host.querySelectorAll('[data-people]').forEach((btn) => {
        btn.onclick = () => {
          peopleTab = btn.dataset.people;
          renderPeople();
        };
      });
      if ($('emp-save')) {
        $('emp-save').onclick = async () => {
          try {
            await crm().api(null, {
              action: 'upsertEmployee',
              name: $('emp-name').value.trim(),
              email: $('emp-email').value.trim(),
              role: $('emp-role').value,
              password: $('emp-password').value,
              startDate: $('emp-start').value,
              employmentType: $('emp-employment').value,
              payType: $('emp-pay-type').value,
              payRateCents: Number($('emp-rate').value) || 0,
              ptoBalanceHours: Number($('emp-pto').value) || 0,
              dialer: $('emp-dialer').value,
            });
            crm().showToast('Employee saved');
            await renderPeople();
          } catch (error) {
            sayError(error);
          }
        };
      }
      host.querySelectorAll('[data-time-approve]').forEach((btn) => {
        btn.onclick = async () => {
          await crm().api(null, {action: 'setTimeStatus', id: btn.dataset.timeApprove, status: 'approved'});
          await renderPeople();
        };
      });
      host.querySelectorAll('[data-pto]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await crm().api(null, {action: 'decidePto', id: btn.dataset.ptoId, decision: btn.dataset.pto});
            await renderPeople();
          } catch (error) {
            sayError(error);
          }
        };
      });
      if ($('com-save')) {
        $('com-save').onclick = async () => {
          try {
            const mode = $('com-mode').value;
            await crm().api(null, {
              action: 'createCommission',
              employeeId: $('com-emp').value,
              dealId: $('com-deal').value,
              mode,
              percent: mode === 'percent' ? Number($('com-amount').value) : 0,
              flatCents: mode === 'flat' ? Number($('com-amount').value) : 0,
            });
            crm().showToast('Commission pending until the deposit is paid and you approve it');
            await renderPeople();
          } catch (error) {
            sayError(error);
          }
        };
      }
      host.querySelectorAll('[data-com-approve]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await crm().api(null, {action: 'approveCommission', id: btn.dataset.comApprove});
            crm().showToast('Commission approved');
            await renderPeople();
          } catch (error) {
            sayError(error);
          }
        };
      });
      if ($('pay-build')) {
        $('pay-build').onclick = async () => {
          try {
            await crm().api(null, {action: 'buildPayRun', start: $('pay-start').value, end: $('pay-end').value});
            await renderPeople();
          } catch (error) {
            sayError(error);
          }
        };
      }
      host.querySelectorAll('[data-pay-approve]').forEach((btn) => {
        btn.onclick = async () => {
          await crm().api(null, {action: 'approvePayRun', id: btn.dataset.payApprove});
          await renderPeople();
        };
      });
      host.querySelectorAll('[data-pay-csv]').forEach((btn) => {
        btn.onclick = async () => {
          const file = await crm().api(null, {action: 'payRunCsv', id: btn.dataset.payCsv});
          const blob = new Blob([file.csv], {type: 'text/csv'});
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = file.filename || 'pay-run.csv';
          link.click();
          URL.revokeObjectURL(link.href);
        };
      });
      if ($('doc-save')) {
        $('doc-save').onclick = async () => {
          try {
            await crm().api(null, {
              action: 'addDocument',
              employeeId: $('doc-emp').value,
              title: $('doc-title').value.trim(),
              pointer: $('doc-pointer').value.trim(),
            });
            await renderPeople();
          } catch (error) {
            sayError(error);
          }
        };
      }
    } catch (error) {
      host.innerHTML = '';
      sayError(error);
    }
  }

  async function renderMe() {
    const host = $('me-body');
    if (!host) return;
    host.innerHTML = '<p class="meta">Loading…</p>';
    try {
      const data = await crm().api(null, {action: 'hrList'});
      const me = await crm().api(null, {action: 'me'});
      const employee = (me.me && me.me.employee) || {};
      const next = me.me && me.me.nextPayday;
      host.innerHTML = `
        <div class="panel desk-card">
          <h3>${esc(employee.name || (crm().getActor() && crm().getActor().name) || 'You')}</h3>
          <p class="meta">${esc(employee.email || '')} · ${esc(employee.role || (crm().getActor() && crm().getActor().role) || '')}</p>
          <p>Google account: ${esc(employee.googleEmail || 'not saved')} · Voice: ${esc(employee.voiceE164 || 'not saved')} · Dialer: ${esc(employee.dialer || 'google-voice')}</p>
          <p>PTO balance: ${esc(me.me ? me.me.ptoBalanceHours : 0)} hours</p>
          <p>${next ? `Latest approved pay period ${esc(next.start)} – ${esc(next.end)} · ${esc(next.hours)} h · gross ${moneyCents(next.grossCents)} · commission ${moneyCents(next.commissionCents)}` : 'No approved pay run yet.'}</p>
          <div class="hero-ctas">
            <button type="button" class="btn" id="me-in">${me.me && me.me.openClock ? 'Clock is open' : 'Clock in'}</button>
            <button type="button" class="btn" id="me-out">Clock out</button>
          </div>
        </div>
        <div class="panel desk-card">
          <h3>Manual time</h3>
          <div class="form-grid two">
            <div><label>Date</label><input id="me-date" type="date" /></div>
            <div><label>Hours</label><input id="me-hours" type="number" min="0.25" max="24" step="0.25" /></div>
          </div>
          <button type="button" class="btn" id="me-time">Submit hours</button>
        </div>
        <div class="panel desk-card">
          <h3>Request PTO</h3>
          <div class="form-grid two">
            <div><label>Start</label><input id="me-pto-start" type="date" /></div>
            <div><label>End</label><input id="me-pto-end" type="date" /></div>
            <div><label>Hours</label><input id="me-pto-hours" type="number" min="0.5" step="0.5" /></div>
            <div><label>Note</label><input id="me-pto-note" type="text" /></div>
          </div>
          <button type="button" class="btn" id="me-pto">Request</button>
          ${(data.ptoRequests || []).map((row) => `<p>${esc(row.startDate)} · ${esc(row.hours)} h · ${esc(row.status)}</p>`).join('')}
        </div>`;
      $('me-in').onclick = async () => {
        try {
          await crm().api(null, {action: 'clockIn'});
          crm().showToast('Clock started');
          await renderMe();
        } catch (error) {
          sayError(error);
        }
      };
      $('me-out').onclick = async () => {
        try {
          await crm().api(null, {action: 'clockOut'});
          crm().showToast('Clock submitted for approval');
          await renderMe();
        } catch (error) {
          sayError(error);
        }
      };
      $('me-time').onclick = async () => {
        try {
          await crm().api(null, {action: 'addTime', date: $('me-date').value, hours: Number($('me-hours').value)});
          crm().showToast('Hours submitted');
          await renderMe();
        } catch (error) {
          sayError(error);
        }
      };
      $('me-pto').onclick = async () => {
        try {
          await crm().api(null, {
            action: 'requestPto',
            startDate: $('me-pto-start').value,
            endDate: $('me-pto-end').value,
            hours: Number($('me-pto-hours').value),
            note: $('me-pto-note').value.trim(),
          });
          crm().showToast('PTO requested');
          await renderMe();
        } catch (error) {
          sayError(error);
        }
      };
    } catch (error) {
      host.innerHTML = '';
      sayError(error);
    }
  }

  /** Finder → that business's own profile (Call, Called, notes, booking) instead of the whole call desk list. */
  async function openFinderProfile(contactId) {
    if (!contactId) return;
    setOutreachFocus(contactId);
    const known = () => ((crm().getBundle() && crm().getBundle().contacts) || []).some((c) => c.id === contactId);
    if (!known()) await crm().refresh();
    if (!known()) {
      crm().showToast('Profile not found. Clear the search box or check Customers.');
      return;
    }
    crm().openContact(contactId);
  }

  async function queueFinderCard(cardId) {
    const result = await crm().api(null, {action: 'promoteFinder', cardId});
    const contactId = result && result.contact && result.contact.id;
    crm().showToast('Queued on the call desk. Nothing was dialed.');
    await crm().refresh();
    if (contactId) await openFinderProfile(contactId);
  }

  function outreachStatus(row, openCall, last) {
    if (row.doNotCall) return {id: 'dnc', label: 'Do not call'};
    if (openCall && openCall.contactId === row.contactId) return {id: 'live', label: 'On the line'};
    const disposition = last && last.meta && last.meta.disposition;
    if (disposition === 'booked_discovery') return {id: 'booked', label: 'Discovery booked'};
    if (disposition === 'send_one_page' || disposition === 'gatekeeper') return {id: 'working', label: 'Working'};
    if (disposition === 'no_answer') return {id: 'no_answer', label: 'No answer'};
    if (disposition === 'not_interested') return {id: 'closed', label: 'Not now'};
    if (disposition === 'do_not_call') return {id: 'dnc', label: 'Do not call'};
    return {id: 'new', label: row.eligibleNow ? 'Ready' : 'New'};
  }

  function nextStepCopy(statusId) {
    if (statusId === 'booked') return 'Next step: the call is on the calendar. Do not pitch again on this call.';
    if (statusId === 'working') return 'Next step: send the info email, or ask once for the owner.';
    if (statusId === 'no_answer') return 'Next step: one more try inside their local weekday hours.';
    if (statusId === 'closed' || statusId === 'dnc') return 'Next step: leave this number alone.';
    if (statusId === 'live') return 'Log the outcome before you dial anyone else.';
    return 'Next step: one manual dial, then log what they actually said.';
  }

  async function renderOutreach() {
    const host = $('outreach-body');
    if (!host) return;
    const queryBox = $('outreach-q');
    if (queryBox) outreachQuery = queryBox.value;
    host.innerHTML = '<p class="meta">Loading call desk…</p>';
    try {
      const [me, finder, listed, objStats] = await Promise.all([
        crm().api(null, {action: 'me'}),
        crm().can('finder') ? crm().api(null, {action: 'finderList'}).catch(() => ({cards: []})) : Promise.resolve({cards: []}),
        crm().api(null, {action: 'listCallQueue', limit: 40}).catch(() => null),
        crm().api(null, {action: 'objectionStats', days: 30}).catch(() => null),
      ]);
      const cards = finder.cards || [];
      const queue =
        (listed && listed.queue && listed.queue.length && listed.queue) ||
        (me.dialerQueue && me.dialerQueue.queue) ||
        me.callQueue ||
        [];
      const activities = ((crm().getBundle() && crm().getBundle().activities) || []).filter((row) => row.type === 'call');
      const stars = loadStars();
      const open = me.openCall;
      const lastFor = (contactId) =>
        activities.find((row) => row.contactId === contactId && row.meta && row.meta.status !== 'open') || null;
      const enriched = queue.map((row) => {
        const card = cardForContact(cards, row);
        const last = lastFor(row.contactId);
        const status = outreachStatus(row, open, last);
        return {row, card, last, status, starred: stars.has(row.contactId)};
      });
      const q = outreachQuery.trim().toLowerCase();
      const visible = enriched.filter((item) => {
        if (q) {
          const blob = `${item.row.name || ''} ${item.row.company || ''} ${item.row.phone || ''}`.toLowerCase();
          if (!blob.includes(q)) return false;
        }
        if (outreachFilter === 'ready') return Boolean(item.row.eligibleNow) && item.status.id !== 'dnc';
        if (outreachFilter === 'working') return item.status.id === 'working';
        if (outreachFilter === 'starred') return item.starred;
        if (outreachFilter === 'notcalled') return !item.row.called;
        if (outreachFilter === 'called') return Boolean(item.row.called);
        if (outreachFilter === 'open') return !['dnc', 'closed', 'booked'].includes(item.status.id);
        return true;
      });
      const focus = getOutreachFocus();
      const selected =
        visible.find((item) => item.row.contactId === focus) ||
        enriched.find((item) => item.row.contactId === focus) ||
        visible[0] ||
        null;
      if (selected) setOutreachFocus(selected.row.contactId);
      const counts = {
        ready: enriched.filter((item) => item.row.eligibleNow && item.status.id !== 'dnc').length,
        fresh: enriched.filter((item) => item.status.id === 'new').length,
        working: enriched.filter((item) => item.status.id === 'working').length,
        booked: enriched.filter((item) => item.status.id === 'booked').length,
        called: enriched.filter((item) => item.row.called).length,
      };
      const waiting = cards.filter(
        (card) =>
          card.status === 'review' &&
          card.phone &&
          card.verdict !== 'disqualify' &&
          card.verdict !== 'refused' &&
          (card.callReady || !card.website),
      );
      host.innerHTML = `
        <div class="crm-stats">
          <div class="crm-stat"><span>Ready now</span><strong>${counts.ready}</strong></div>
          <div class="crm-stat"><span>New</span><strong>${counts.fresh}</strong></div>
          <div class="crm-stat"><span>Working</span><strong>${counts.working}</strong></div>
          <div class="crm-stat"><span>Discovery booked</span><strong>${counts.booked}</strong></div>
          <div class="crm-stat"><span>Called</span><strong>${counts.called}</strong></div>
        </div>
        <div class="call-desk">
          <div class="panel desk-card">
            <div class="call-desk-tools">
              <input type="search" id="outreach-q" value="${esc(outreachQuery)}" placeholder="Search name, town, phone" />
              <div class="finder-filters" role="group" aria-label="Call desk filters">
                ${[
                  ['open', 'Open'],
                  ['ready', 'Ready now'],
                  ['working', 'Working'],
                  ['notcalled', 'Not called'],
                  ['called', 'Called'],
                  ['starred', 'Starred'],
                  ['all', 'All'],
                ]
                  .map(
                    ([id, label]) =>
                      `<button type="button" class="nav-btn${outreachFilter === id ? ' is-active' : ''}" data-outreach-filter="${id}">${label}</button>`,
                  )
                  .join('')}
              </div>
            </div>
            <p class="meta">${visible.length} showing · ${enriched.length} in the book. Star a promising one. Call stays manual. Tick Called after you call a business.</p>
            <div class="table-wrap">
              <table class="crm-table outreach-table">
                <thead><tr><th></th><th>Business</th><th>Phone</th><th>Site</th><th>Status</th><th>Called</th><th></th></tr></thead>
                <tbody>
                  ${
                    visible
                      .map((item) => {
                        const on = selected && selected.row.contactId === item.row.contactId;
                        return `<tr class="${on ? 'is-selected' : ''}" data-outreach-row="${esc(item.row.contactId)}">
                          <td><button type="button" class="star-btn${item.starred ? ' is-on' : ''}" data-star="${esc(item.row.contactId)}" aria-label="Star">${item.starred ? '★' : '☆'}</button></td>
                          <td><strong>${esc(item.row.name || item.row.company)}</strong><div class="meta">${esc(item.row.company && item.row.company !== item.row.name ? item.row.company : '')}${item.row.eligibleNow ? ' · Eligible now' : ''}${item.row.localTime ? ` · local ${esc(item.row.localTime)}` : ''}</div></td>
                          <td>${esc(item.row.phone || '—')}</td>
                          <td>${siteChip(item.card && item.card.verdict, (item.card && item.card.website) || item.row.website)}</td>
                          <td><span class="status-chip ${esc(item.status.id)}">${esc(item.status.label)}</span></td>
                          <td>${calledBox(item.row)}</td>
                          <td><button type="button" class="btn btn-sm btn-primary" data-desk-dial="${esc(item.row.contactId)}">Call</button></td>
                        </tr>`;
                      })
                      .join('') || '<tr><td colspan="7"><p class="meta">No numbers in this filter. Queue a Finder card — that adds the prospect and does not dial.</p></td></tr>'
                  }
                </tbody>
              </table>
            </div>
            ${
              waiting.length
                ? `<h3>From Finder · not in the book yet</h3>
                  <p class="meta">Call-ready or no public site. Queue adds them. It does not dial.</p>
                  ${waiting
                    .slice(0, 8)
                    .map(
                      (card) =>
                        `<div class="desk-queue-row">
                          <div><strong>${esc(card.name)}</strong> ${siteChip(card.verdict, card.website)} <span class="meta">${esc(card.phone)}</span></div>
                          <button type="button" class="btn btn-sm" data-finder-queue="${esc(card.id)}">Queue call</button>
                        </div>`,
                    )
                    .join('')}`
                : ''
            }
          </div>
          <div class="panel desk-card" id="outreach-sheet">
            ${selected ? outreachSheet(selected, open) : '<h3>Prospect</h3><p class="meta">Select a business to see the line, the homepage read, and what to say.</p>'}
          </div>
        </div>
        <div class="panel desk-card">
          <h3>Call log</h3>
          <p class="meta">Latest outcomes. The next step stays on the prospect until you act. No SMS and no WhatsApp from this desk.</p>
          ${
            activities
              .filter((row) => row.meta && row.meta.status === 'logged')
              .slice(0, 8)
              .map((row) => {
                const who = enriched.find((item) => item.row.contactId === row.contactId);
                const name = (who && (who.row.name || who.row.company)) || 'Call';
                const when = row.meta && row.meta.callbackOn ? ` · call back ${esc(row.meta.callbackOn)}` : '';
                const dispositionId = (row.meta && row.meta.disposition) || '';
                const dispositionLabel =
                  (DISPOSITIONS.find(([id]) => id === dispositionId) || [dispositionId, dispositionId.replaceAll('_', ' ')])[1];
                return `<p><strong>${esc(dispositionLabel)}</strong> · ${esc(name)} <span class="meta">${esc((row.body || '').slice(0, 140))}${when}</span></p>`;
              })
              .join('') || '<p class="meta">No logged calls yet.</p>'
          }
        </div>
        ${objectionPanel(objStats)}`;
      const search = $('outreach-q');
      if (search) {
        search.oninput = () => {
          outreachQuery = search.value;
        };
        search.onchange = () => renderOutreach();
        search.onkeydown = (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            renderOutreach();
          }
        };
      }
      host.querySelectorAll('[data-outreach-filter]').forEach((btn) => {
        btn.onclick = () => {
          outreachFilter = btn.getAttribute('data-outreach-filter');
          renderOutreach();
        };
      });
      host.querySelectorAll('[data-called]').forEach((box) => {
        box.onclick = (event) => event.stopPropagation();
        box.onchange = async () => {
          const contactId = box.getAttribute('data-called');
          const called = box.checked;
          box.disabled = true;
          try {
            await crm().api(null, {action: 'setCalled', contactId, called});
            crm().showToast(called ? 'Marked called' : 'Called mark cleared');
            setOutreachFocus(contactId);
            await renderOutreach();
          } catch (error) {
            box.checked = !called;
            box.disabled = false;
            sayError(error);
          }
        };
      });
      host.querySelectorAll('[data-outreach-row]').forEach((rowEl) => {
        rowEl.onclick = (event) => {
          if (event.target.closest('button, input, label')) return;
          setOutreachFocus(rowEl.getAttribute('data-outreach-row'));
          renderOutreach();
        };
      });
      host.querySelectorAll('[data-star]').forEach((btn) => {
        btn.onclick = (event) => {
          event.stopPropagation();
          const id = btn.getAttribute('data-star');
          const next = loadStars();
          if (next.has(id)) next.delete(id);
          else next.add(id);
          saveStars(next);
          setOutreachFocus(id);
          renderOutreach();
        };
      });
      host.querySelectorAll('[data-desk-dial]').forEach((btn) => {
        btn.onclick = (event) => {
          event.stopPropagation();
          dial(btn.getAttribute('data-desk-dial'), 'outreach').catch(sayError);
        };
      });
      host.querySelectorAll('[data-finder-queue]').forEach((btn) => {
        btn.onclick = () => queueFinderCard(btn.getAttribute('data-finder-queue')).catch(sayError);
      });
      host.querySelectorAll('[data-desk-disp]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await crm().api(null, {
              action: 'completeCall',
              activityId: open.id,
              disposition: btn.getAttribute('data-desk-disp'),
              notes: $('desk-notes') ? $('desk-notes').value.trim() : '',
              followUp: Boolean($('desk-follow') && $('desk-follow').checked),
              callbackOn: $('desk-when') ? $('desk-when').value : '',
              ...tagPayload(open.contactId),
            });
            clearTags();
            crm().showToast('Call logged');
            await crm().refresh();
          } catch (error) {
            sayError(error);
          }
        };
      });
    } catch (error) {
      host.innerHTML = '';
      sayError(error);
    }
  }

  function objectionPanel(stats) {
    if (!stats) return '';
    const rows = stats.rows || [];
    const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
    return `<div class="panel desk-card">
      <h3>Objections · last ${esc(String(stats.days))} days</h3>
      <p class="meta">${esc(String(stats.totalCalls))} logged calls · ${esc(String(stats.withObjection))} with an objection tagged. "Booked after" counts businesses that later booked a discovery call or consultation.</p>
      ${
        rows.length
          ? `<div class="table-wrap"><table class="crm-table"><thead><tr><th>Objection</th><th>Heard</th><th>Booked after</th><th>Rate</th></tr></thead><tbody>${rows
              .map((r) => `<tr><td>${esc(r.label)}</td><td>${r.count}</td><td>${r.booked}</td><td>${pct(r.booked, r.count)}</td></tr>`)
              .join('')}</tbody></table></div>`
          : '<p class="meta">No objections tagged yet. Tap the objection chips on a live call and they show up here.</p>'
      }
      ${
        (stats.superpowers || []).length
          ? `<p class="meta">Superpower asked for first: ${stats.superpowers.map((s) => `${esc(s.label)} (${s.count})`).join(' · ')}</p>`
          : ''
      }
    </div>`;
  }

  function calledWhen(iso) {
    return iso ? new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) : '';
  }

  /** Manual "Called" checkbox. Saved on the contact by setCalled; the dial button never ticks it. */
  function calledBox(row, withDetail) {
    const on = Boolean(row.called);
    const detail = on && withDetail ? [row.calledBy, calledWhen(row.calledAt)].filter(Boolean).join(' · ') : '';
    return `<label class="check-row called-check${on ? ' is-on' : ''}" title="${on ? 'Already called' : 'Tick after you call this business'}">
      <input type="checkbox" data-called="${esc(row.contactId)}"${on ? ' checked' : ''} /> Called${detail ? ` <span class="meta">${esc(detail)}</span>` : ''}
    </label>`;
  }

  function outreachSheet(item, openCall) {
    const row = item.row;
    const card = item.card;
    const say = (card && (card.say || card.summary)) || '';
    const primary = (card && card.strategy && card.strategy.primary && card.strategy.primary.serviceTitle) || (card && card.serviceTitle) || '';
    const mine = openCall && openCall.contactId === row.contactId;
    const blocked = openCall && !mine;
    const chips = DISPOSITIONS.map(
      ([id, label]) =>
        `<button type="button" class="btn btn-sm" data-desk-disp="${esc(id)}" ${mine ? '' : 'disabled'}>${esc(label)}</button>`,
    ).join('');
    return `
      <header class="finder-card-head">
        <h3>${esc(row.name || row.company)}</h3>
        <span class="status-chip ${esc(item.status.id)}">${esc(item.status.label)}</span>
      </header>
      <p class="meta">${esc(row.phone || 'No phone')}${row.localTime ? ` · local ${esc(row.localTime)}` : ''}${row.eligibleReason && !row.eligibleNow ? ` · ${esc(row.eligibleReason)}` : ''}</p>
      <p>${siteChip(card && card.verdict, (card && card.website) || row.website)} ${
        (card && card.website) || row.website
          ? `<a href="${esc((card && card.website) || row.website)}" target="_blank" rel="noopener">${esc((card && card.website) || row.website)}</a>`
          : ''
      }</p>
      ${primary ? `<p><strong>${esc(primary)}</strong></p>` : ''}
      <p>${esc(say || 'No homepage line yet. Do not invent a problem.')}</p>
      ${card && card.dont ? `<p class="meta">${esc(card.dont)}</p>` : ''}
      ${
        window.T3KNO_PLAYBOOK
          ? playbookPanel(row, card, say)
          : `<ol class="desk-script">
              <li>Hi, this is <strong>[your name]</strong> with <strong>Bonsai Solutions</strong>.</li>
              <li>${say ? esc(say) : 'I looked at the public listing. I will not pretend the site is broken.'}</li>
              <li>Would a free 15-minute discovery call this week help?</li>
            </ol>`
      }
      <p class="meta">${esc(nextStepCopy(item.status.id))}</p>
      <div class="hero-ctas">
        <button type="button" class="btn btn-primary" data-desk-dial="${esc(row.contactId)}" ${blocked || row.doNotCall ? 'disabled' : ''}>Call</button>
        ${calledBox(row, true)}
      </div>
      ${
        blocked
          ? '<p class="meta">Another call is still open. Log that outcome before this one.</p>'
          : `<div class="disp-chips" role="group" aria-label="Call outcome">${chips}</div>
            <div class="form-grid">
              <div><label>What they said</label><textarea id="desk-notes" rows="3" placeholder="Only what you heard"></textarea></div>
              <label class="check-row"><input id="desk-follow" type="checkbox" /> Call back</label>
              <div><label>Callback date</label><input id="desk-when" type="date" /></div>
            </div>
            ${mine ? '' : '<p class="meta">Dial first. Outcome buttons unlock on the open call.</p>'}`
      }`;
  }

  window.T3KNO_DESK = {renderToday, renderCalls, renderFinder, renderOutreach, renderPeople, renderMe, dial};
})();
