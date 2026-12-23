/**
 * Consultation calendar — booking, week view, meeting room with live notes.
 * Uses window.T3KNO_CRM from crm.js. Server enforces every slot rule; this UI only shows them.
 */
(function () {
  'use strict';

  const crm = () => window.T3KNO_CRM;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => crm().escapeHtml(s == null ? '' : String(s));

  let cal = null;
  let weekStart = '';
  let room = null;
  let roomTimer = null;
  let roomDirty = false;
  let roomSaving = false;

  const STATUS_LABELS = {
    held: 'Awaiting $250',
    confirmed: 'Confirmed',
    in_progress: 'In progress',
    completed: 'Completed',
    no_show: 'No-show',
    canceled: 'Canceled',
    expired: 'Hold expired',
  };

  const PACKAGES = [
    ['', 'Not yet'],
    ['site-launch', 'Website Launch'],
    ['business-site', 'Business Site'],
    ['storefront', 'Online Store'],
    ['starter', 'Builder Starter'],
    ['growth', 'Growth stack'],
    ['retainer', 'Ops Retainer stack'],
    ['custom', 'Custom scope'],
  ];

  const ERRORS = {
    already_booked_reschedule_instead: 'This customer already has a consultation on the calendar. Reschedule that one instead.',
    slot_booked: 'That time was just booked. Pick another slot.',
    slot_buffer: 'That time is inside the 30-minute buffer around another consultation.',
    slot_lunch: 'That time overlaps lunch.',
    slot_blocked: 'Robert is out at that time.',
    slot_past: 'That time is too soon to book.',
    slot_full: 'That day already has the maximum number of consultations.',
    day_closed: 'Consultations are not held that day.',
    day_is_holiday: 'That day is a federal holiday.',
    beyond_booking_horizon: 'That date is too far out to book.',
    not_a_valid_slot: 'Pick a time from the list.',
    looking_for_required: 'Fill in what the customer is looking for.',
    too_soon_to_hold_unpaid: 'Too close to the meeting to hold it unpaid. Collect the $250 first or pick a later slot.',
    owner_required_to_cancel_paid: 'This consultation is paid. Only Robert can cancel it.',
    cannot_reschedule_this_status: 'Only upcoming consultations can be moved.',
    slot_taken_reschedule_first: 'The original time is taken now. Reschedule first, then mark it paid.',
    move_or_cancel_consultation_first: 'A consultation is booked in that window. Move or cancel it first.',
    cancel_consultation_first: 'Cancel this customer’s upcoming consultation before deleting the profile.',
    inside_change_window: 'This paid consultation is inside the change window. Only Robert can move or cancel it now.',
    late_reschedule_needs_override: 'This is inside the change window. Confirm the late change to continue.',
    late_cancel_needs_override: 'This is inside the change window. Confirm the late cancel to continue.',
    policy_not_acknowledged: 'Confirm you told the customer the fee is non-refundable and the change policy.',
    no_payment_on_file: 'No unused $250 payment is on file for this customer.',
    consultation_closed: 'This consultation is closed.',
    contact_not_found: 'That customer no longer exists.',
    forbidden: 'Your role cannot do that.',
    qualify_need: 'Confirm there is a real need we can solve before booking the $250 consultation.',
    qualify_authority: 'Say whether the decision maker will be on the call.',
    qualify_urgency: 'Pick their timeline.',
    qualify_budget: 'Ask about budget and pick a range. "Not sure yet" is allowed.',
    outcome_not_for_discovery: 'That outcome is for strategy consultations. Pick a discovery outcome.',
    outcome_not_for_strategy: 'That outcome is for discovery calls. Pick a strategy outcome.',
    assessment_strategy_only: 'Written assessments are for strategy consultations only.',
    assessment_after_meeting: 'Start the meeting before sending the assessment.',
    assessment_incomplete: 'Fill in the summary, needs and recommended scope first.',
    assessment_already_sent: 'The assessment was already sent. Use Resend to send it again.',
    customer_email_required: 'This customer has no email on file.',
    email_opted_out: 'This customer asked not to be emailed.',
    info_already_sent_today: 'Info was already emailed to this customer today.',
    mail_failed: 'The email did not send. Try again in a minute.',
  };

  function say(e) {
    const msg = String((e && e.message) || e || '');
    return ERRORS[msg] || msg;
  }

  async function call(payload) {
    return crm().api(null, payload);
  }

  function settings() {
    return (cal && cal.settings) || {timezone: 'America/Los_Angeles', durationMin: 60, services: [], budgets: [], timelines: [], outcomes: []};
  }

  function fmt(iso, tz, opts = {}) {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: tz || settings().timezone,
        ...(opts.time === false ? {} : {hour: 'numeric', minute: '2-digit'}),
        ...(opts.date === false ? {} : {weekday: 'short', month: 'short', day: 'numeric'}),
        ...(opts.zone === false ? {} : {timeZoneName: 'short'}),
      }).format(new Date(iso));
    } catch (_) {
      return iso;
    }
  }

  function statusChip(status) {
    return `<span class="consult-chip consult-${esc(status)}">${esc(STATUS_LABELS[status] || status)}</span>`;
  }

  function labelOf(list, id) {
    const row = (list || []).find(([key]) => key === id);
    return row ? row[1] : id || '';
  }

  function isOwner() {
    return (crm().getActor()?.role || 'owner') === 'owner';
  }

  function contactsForPicker() {
    return (crm().getBundle().contacts || [])
      .filter((c) => !c.deletedAt)
      .slice()
      .sort((a, b) => String(a.company || a.name).localeCompare(String(b.company || b.name)));
  }

  function contactLabel(c) {
    const biz = c.company || c.name || 'Customer';
    return c.name && c.name !== c.company ? `${biz} · ${c.name}` : biz;
  }

  async function loadCalendar() {
    cal = await call({action: 'consultCalendar', weekStart});
    weekStart = cal.weekStart;
    return cal;
  }

  /* ---------- week view ---------- */

  async function renderCalendar() {
    const host = $('calendar-body');
    if (!host) return;
    if (!cal) host.innerHTML = '<p class="meta">Loading calendar…</p>';
    try {
      await loadCalendar();
    } catch (e) {
      host.innerHTML = `<p class="meta">${esc(say(e))}</p>`;
      return;
    }
    const s = settings();
    const owner = isOwner();
    const upcoming = cal.upcoming || [];
    const lastDay = cal.days[cal.days.length - 1];

    host.innerHTML = `
      <div class="panel consult-rules">
        <span><strong>${esc(s.durationMin)} min</strong> $250 strategy consults</span>
        <span><strong>${esc(s.discoveryDurationMin || 15)} min</strong> free discovery calls (max ${esc(s.discoveryMaxPerDay || 6)}/day)</span>
        <span><strong>${esc(s.bufferMin)} min</strong> buffer between</span>
        <span><strong>${esc(s.dayStart)}–${esc(s.dayEnd)}</strong> ${esc(shortZone(s.timezone))}</span>
        <span>Max <strong>${esc(s.maxPerDay)}</strong> per day</span>
        <span>Unpaid holds last <strong>${esc(s.holdHours)} h</strong></span>
        <span>Fee <strong>non-refundable</strong> · changes need <strong>${esc(s.changeNoticeHours)} h</strong> notice</span>
        <span>Briefing to <strong>${esc(s.ownerEmail)}</strong> at ${esc(s.digestTime)}</span>
        ${s.mailConfigured ? '' : '<span class="text-danger">Email is off on the bridge</span>'}
      </div>

      <div class="panel">
        <div class="consult-head">
          <h3 class="crm-subhead">Upcoming (${upcoming.length})</h3>
        </div>
        <div class="consult-list">
          ${upcoming.length ? upcoming.map(upcomingRow).join('') : '<p class="meta">Nothing booked yet. Pick an open slot below or use Book consultation.</p>'}
        </div>
      </div>

      <div class="panel">
        <div class="consult-head">
          <h3 class="crm-subhead">Week of ${esc(cal.days[0]?.label || '')} – ${esc(lastDay?.label || '')}</h3>
          <div class="consult-week-nav">
            <button type="button" class="btn btn-sm btn-ghost" data-cal-week="-7">← Prev</button>
            <button type="button" class="btn btn-sm btn-ghost" data-cal-week="0">This week</button>
            <button type="button" class="btn btn-sm btn-ghost" data-cal-week="7">Next →</button>
          </div>
        </div>
        <div class="consult-legend">
          <span class="slot-open">Open</span><span class="slot-held">Awaiting $250</span><span class="slot-confirmed">Confirmed</span>
          <span class="slot-buffer">Buffer</span><span class="slot-closed">Unavailable</span>
        </div>
        <div class="consult-week">${cal.days.map(dayColumn).join('')}</div>
      </div>

      ${
        owner
          ? `<div class="panel">
              <div class="consult-head">
                <h3 class="crm-subhead">Time off</h3>
                <button type="button" class="btn btn-sm" data-cal-block>Block time</button>
              </div>
              ${
                (cal.blocks || []).length
                  ? cal.blocks
                      .map(
                        (b) => `<div class="pay-row">
                          <div><strong>${esc(b.allDay ? fmt(b.startAt, s.timezone, {time: false, zone: false}) + ' · all day' : b.label)}</strong><span class="meta">${esc(b.reason || 'Unavailable')}</span></div>
                          <div></div>
                          <div><button type="button" class="btn btn-sm btn-ghost" data-cal-unblock="${esc(b.id)}">Remove</button></div>
                        </div>`,
                      )
                      .join('')
                  : '<p class="meta">No time off. Block a day or a few hours and those slots close.</p>'
              }
            </div>`
          : ''
      }`;
  }

  function shortZone(tz) {
    try {
      return new Intl.DateTimeFormat('en-US', {timeZone: tz, timeZoneName: 'short'}).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || tz;
    } catch (_) {
      return tz;
    }
  }

  function changeNote(c) {
    const s = settings();
    if (!c.paid || !['confirmed', 'in_progress'].includes(c.status) || !c.changeDeadline) return '';
    return c.changeLocked
      ? `<span class="text-danger">Changes locked (inside ${esc(s.changeNoticeHours)} h)</span>`
      : `Changes allowed until ${esc(fmt(c.changeDeadline, s.timezone))}`;
  }

  function canChange(c) {
    return isOwner() || !c.changeLocked;
  }

  /** Same rule as the bridge: Robert runs every room; a caller runs only their own discovery calls. */
  function canRunRoom(c) {
    if (isOwner()) return true;
    const me = crm().getActor() || {};
    return c.kind === 'discovery' && c.host?.kind === 'caller' && Boolean(me.employeeId) && c.host.employeeId === me.employeeId;
  }

  function kindChip(c) {
    return c.kind === 'discovery'
      ? `<span class="consult-kind consult-kind-discovery">Free discovery · ${esc(c.hostName || 'Robert')}</span>`
      : '<span class="consult-kind consult-kind-strategy">$250 strategy</span>';
  }

  function upcomingRow(c) {
    const s = settings();
    const owner = isOwner();
    const live = ['held', 'confirmed', 'in_progress'].includes(c.status) && canChange(c);
    const hold = c.status === 'held' ? `Pay by ${fmt(c.holdUntil, s.timezone)}` : changeNote(c);
    return `<div class="consult-row ${c.needsReschedule ? 'needs-attn' : ''}">
      <div class="consult-when">
        <strong>${esc(fmt(c.startAt, s.timezone))}</strong>
        <span class="meta">${esc(c.customerWhen && c.customerTimezone !== s.timezone ? 'Their time ' + c.customerWhen : '')}</span>
      </div>
      <div class="consult-who">
        <button type="button" class="link-btn" data-consult-open="${esc(c.id)}"><strong>${esc(c.company || c.contactName || 'Customer')}</strong></button>
        ${kindChip(c)}
        <span class="meta">${esc(c.brief?.lookingFor || '').slice(0, 140)}</span>
        <span class="meta">Booked by ${esc(c.bookedBy?.name || '—')}${hold ? ' · ' + (c.status === 'held' ? esc(hold) : hold) : ''}${c.needsReschedule ? ' · <span class="text-danger">Paid after hold expired. Reschedule.</span>' : ''}</span>
      </div>
      <div class="consult-status">${statusChip(c.status)}</div>
      <div class="pay-row-actions">
        ${canRunRoom(c) && ['confirmed', 'in_progress', 'completed'].includes(c.status) ? `<button type="button" class="btn btn-sm btn-primary" data-consult-room="${esc(c.id)}">Meeting room</button>` : ''}
        ${c.status === 'held' && c.payUrl ? `<button type="button" class="btn btn-sm" data-consult-paylink="${esc(c.id)}">Copy pay link</button>` : ''}
        ${owner && (c.status === 'held' || c.status === 'expired') ? `<button type="button" class="btn btn-sm" data-consult-markpaid="${esc(c.id)}">Mark paid</button>` : ''}
        ${live || c.needsReschedule ? `<button type="button" class="btn btn-sm btn-ghost" data-consult-move="${esc(c.id)}">Reschedule</button>` : ''}
        ${live ? `<button type="button" class="btn btn-sm btn-ghost btn-danger-ghost" data-consult-cancel="${esc(c.id)}">Cancel</button>` : ''}
      </div>
    </div>`;
  }

  function dayColumn(d) {
    const s = settings();
    const byId = new Map((cal.consultations || []).map((c) => [c.id, c]));
    const body = d.closed
      ? `<div class="slot slot-closed slot-day-closed">${esc(d.closed === 'holiday' ? 'Holiday' : 'Closed')}</div>`
      : d.slots
          .map((slot) => {
            const time = fmt(slot.startAt, s.timezone, {date: false, zone: false});
            if (slot.state === 'booked') {
              const c = byId.get(slot.consultationId);
              const cls = c?.status === 'held' ? 'slot-held' : 'slot-confirmed';
              return `<button type="button" class="slot ${cls}" data-consult-open="${esc(slot.consultationId)}" title="${esc(c?.brief?.lookingFor || '')}"><span>${esc(time)}${c?.kind === 'discovery' ? ' · free call' : ''}</span><strong>${esc(c?.company || c?.contactName || 'Booked')}</strong></button>`;
            }
            if (slot.state === 'open') {
              return `<button type="button" class="slot slot-open" data-cal-book="${esc(slot.startAt)}"><span>${esc(time)}</span><strong>Open</strong></button>`;
            }
            const word = {lunch: 'Lunch', buffer: 'Buffer', blocked: 'Out', past: '—', full: 'Day full'}[slot.state] || slot.state;
            return `<div class="slot ${slot.state === 'buffer' ? 'slot-buffer' : 'slot-closed'}"><span>${esc(time)}</span><strong>${esc(word)}</strong></div>`;
          })
          .join('');
    return `<div class="consult-day ${d.isToday ? 'is-today' : ''}">
      <div class="consult-day-head">${esc(d.label)}</div>
      <div class="consult-day-slots">${body}</div>
    </div>`;
  }

  /* ---------- booking ---------- */

  function checkboxes(name, list, selected = []) {
    return `<div class="consult-checks">${list
      .map(
        ([id, label]) =>
          `<label class="consult-check"><input type="checkbox" name="${esc(name)}" value="${esc(id)}"${selected.includes(id) ? ' checked' : ''} /> ${esc(label)}</label>`,
      )
      .join('')}</div>`;
  }

  function options(list, selected) {
    return list.map(([id, label]) => `<option value="${esc(id)}"${id === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
  }

  function customerTimeLabel(iso, contact) {
    const tz = contact?.timezone;
    if (!tz || tz === settings().timezone) return '';
    return ` · their time ${fmt(iso, tz, {date: false})}`;
  }

  function lastConsultFor(contactId) {
    return (
      (crm().getBundle().consultations || [])
        .filter((c) => c.contactId === contactId)
        .sort((a, b) => String(b.startAt).localeCompare(String(a.startAt)))[0] || null
    );
  }

  /** Mirrors the server's qualifyFlags so the caller sees the same watch-outs before booking. */
  function qualifyHints(budget, timeline, decisionMaker, need) {
    const out = [];
    if (need === 'unsure') out.push('Need is not confirmed yet.');
    if (decisionMaker === 'no') out.push('The decision maker will not be on the call.');
    if (budget === 'unsure') out.push('No budget range yet.');
    if (budget === 'under_1k') out.push('Budget is under $1,000. Most builds start above that.');
    if (timeline === 'exploring') out.push('Just exploring. No urgency yet.');
    return out;
  }

  function qualifySection(s, pb, p) {
    const blank = [['', 'Choose…']];
    const P = window.T3KNO_PLAYBOOK;
    const keep = (v, soft) => (v && v !== soft ? v : '');
    return `<p class="section-kicker consult-form-kicker">Qualify before booking (required)</p>
      <p class="meta">Ask: ${esc(P ? P.BUDGET_QUESTIONS.join(' ') : 'Have you set aside a budget for this? Do you have a range in mind?')}</p>
      <div class="form-grid two">
        <div><label>Is the decision maker on the call? *</label><select id="bk-decisionMaker" class="stage-select">${options(
          [...blank, ['yes', 'Yes'], ['no', 'No, but we know who decides']],
          keep(pb.decisionMaker, 'unsure') || (p.dmName ? 'yes' : ''),
        )}</select></div>
        <div><label>Timeline / urgency *</label><select id="bk-timeline" class="stage-select">${options([...blank, ...(s.timelines || [])], keep(pb.timeline, 'exploring'))}</select></div>
        <div><label>Budget range *</label><select id="bk-budget" class="stage-select">${options([...blank, ...(s.budgets || [])], keep(pb.budget, 'unsure'))}</select></div>
      </div>
      <p class="meta text-warn" id="bk-flags"></p>`;
  }

  async function formBook({contactId = '', startAt = '', kind = 'strategy', host = 'owner', superpower = ''} = {}) {
    if (!cal) await loadCalendar();
    const s = settings();
    const discovery = kind === 'discovery';
    const owner = isOwner();
    const hostChoice = discovery && !owner && host === 'caller' ? 'caller' : 'owner';
    const hostName = s.hostName || 'Robert';
    let slotDays = [];
    try {
      slotDays = (await call({action: 'consultSlots', days: 60, kind, host: hostChoice})).days || [];
    } catch (e) {
      crm().showToast(say(e));
      return;
    }
    if (!slotDays.length) {
      crm().showToast('No open slots in the booking window.');
      return;
    }
    const contacts = contactsForPicker();
    const pre = contacts.find((c) => c.id === contactId);
    const p = pre?.profile || {};
    const pb = (pre && lastConsultFor(pre.id)?.brief) || {};
    const startDay = startAt ? slotDays.find((d) => d.slots.some((x) => x.startAt === startAt))?.date : '';
    const dur = discovery ? s.discoveryDurationMin || 15 : s.durationMin;
    const superpowers = s.superpowers || [];
    const spSel = superpower || pb.superpower || '';
    const reopen = (over) =>
      formBook({
        contactId: $('bk-contact')?.value || contactId,
        kind,
        host: hostChoice,
        superpower: $('bk-superpower')?.value || superpower,
        ...over,
      });

    crm().openForm(
      discovery ? 'Book free discovery call' : 'Book $250 strategy consultation',
      discovery
        ? `Free ${dur}-minute fit call · ${hostChoice === 'caller' ? 'you run it' : `with ${hostName}`}`
        : `${hostName} · ${dur} minutes · written assessment included`,
      `<p class="meta consult-kind-switch">${discovery ? 'Ready to pay now?' : 'Not ready for $250 yet?'} <button type="button" class="link-btn" id="bk-switch">${
        discovery ? 'Book the $250 strategy consultation instead' : 'Book a free discovery call instead'
      }</button></p>
      <div class="form-grid two">
        <div class="span-2"><label>Customer *</label>
          <input type="search" id="bk-find" placeholder="Filter by name, phone, city…" />
          <select id="bk-contact" class="stage-select" size="1">
            <option value="">Choose a customer…</option>
            ${contacts.map((c) => `<option value="${esc(c.id)}"${c.id === contactId ? ' selected' : ''}>${esc(contactLabel(c))}${c.city ? ' · ' + esc(c.city) : ''}${c.kind === 'prospect' ? ' · prospect' : ''}</option>`).join('')}
          </select>
          <p class="meta" id="bk-contact-meta"></p>
        </div>
        <div><label>Day *</label>
          <select id="bk-day" class="stage-select">${slotDays
            .map((d) => `<option value="${esc(d.date)}"${d.date === startDay ? ' selected' : ''}>${esc(fmt(d.slots[0].startAt, s.timezone, {time: false, zone: false}))} · ${d.slots.length} open</option>`)
            .join('')}</select>
        </div>
        <div><label>Time (${esc(shortZone(s.timezone))}) *</label><select id="bk-slot" class="stage-select"></select></div>
        ${
          discovery && !owner
            ? `<div class="span-2"><label>Who runs the call</label><select id="bk-host" class="stage-select">${options(
                [
                  ['owner', `${hostName} runs it`],
                  ['caller', 'I run it myself'],
                ],
                hostChoice,
              )}</select></div>`
            : ''
        }
      </div>

      <p class="section-kicker consult-form-kicker">What they want</p>
      <div><label>What are they looking for from us? *</label><textarea id="bk-lookingFor" rows="3" placeholder="In their words: the problem, the result they want, why now">${esc(pb.lookingFor || '')}</textarea></div>
      <div class="form-grid two">
        <div><label>Superpower they want first</label><select id="bk-superpower" class="stage-select">${options(
          [['', 'Not asked yet'], ...superpowers.map(([id, label]) => [id, label])],
          spSel,
        )}</select></div>
        <div><label>Is there a real need we can solve?${discovery ? '' : ' *'}</label><select id="bk-need" class="stage-select">${options(
          [...(discovery ? [] : [['', 'Choose…']]), ['yes', 'Yes, a clear need'], ['unsure', 'Not sure yet'], ['no', 'No']],
          pb.need || (discovery ? 'unsure' : ''),
        )}</select></div>
      </div>
      <label>Services they asked about</label>
      ${checkboxes('bk-services', s.services || [], pb.services || [])}
      <div class="form-grid two">
        <div><label>Other service</label><input id="bk-servicesOther" value="${esc(pb.servicesOther || '')}" /></div>
        <div><label>Current website</label><input id="bk-currentWebsite" value="${esc(pre?.website || pb.currentWebsite || '')}" placeholder="https://…" /></div>
        <div class="span-2"><label>What's wrong with the current site / setup?</label><textarea id="bk-websiteIssues" rows="2">${esc(pb.websiteIssues || '')}</textarea></div>
        ${
          discovery
            ? `<div><label>Budget (if they say)</label><select id="bk-budget" class="stage-select">${options(s.budgets || [], pb.budget || 'unsure')}</select></div>
        <div><label>Timeline</label><select id="bk-timeline" class="stage-select">${options(s.timelines || [], pb.timeline || 'exploring')}</select></div>`
            : ''
        }
      </div>

      ${discovery ? '' : qualifySection(s, pb, p)}

      <p class="section-kicker consult-form-kicker">Who will be there</p>
      <div class="form-grid two">
        ${
          discovery
            ? `<div><label>Is the decision maker attending?</label><select id="bk-decisionMaker" class="stage-select">${options(
                [
                  ['yes', 'Yes'],
                  ['no', 'No'],
                  ['unsure', 'Not sure'],
                ],
                pb.decisionMaker || (p.dmName ? 'yes' : 'unsure'),
              )}</select></div>`
            : ''
        }
        <div><label>Attendees (names, roles)</label><input id="bk-attendees" value="${esc(pb.attendees || [p.dmName, p.dmTitle].filter(Boolean).join(', '))}" /></div>
        <div><label>Customer email (for invite + reminders)</label><input id="bk-email" type="email" value="${esc(pre?.email || p.dmEmail || '')}" /></div>
        <div><label>Meet by</label><select id="bk-mode" class="stage-select">${options(
          [
            ['video', 'Video call (private link)'],
            ['phone', hostChoice === 'caller' ? 'Phone call (you call them)' : `Phone call (${hostName} calls them)`],
          ],
          discovery ? 'phone' : 'video',
        )}</select></div>
        <div><label>Number to call / backup</label><input id="bk-dial" value="${esc(pre?.phone || '')}" /></div>
        <div><label>How they found us</label><input id="bk-howFound" placeholder="Cold call, referral, Google…" value="${esc(pb.howFound || 'Cold call')}" /></div>
      </div>

      <p class="section-kicker consult-form-kicker">${discovery ? 'Prep notes' : `Prep for ${esc(hostName)}`}</p>
      <div class="form-grid two">
        <div><label>Goals</label><textarea id="bk-goals" rows="2">${esc(pb.goals || p.goals || '')}</textarea></div>
        <div><label>Pain points</label><textarea id="bk-painPoints" rows="2">${esc(pb.painPoints || p.painPoints || '')}</textarea></div>
        <div><label>Competitors they mentioned</label><textarea id="bk-competitors" rows="2">${esc(pb.competitors || p.competitors || '')}</textarea></div>
        <div><label>Questions they want answered</label><textarea id="bk-questions" rows="2">${esc(pb.questions || '')}</textarea></div>
        <div class="span-2"><label>Caller notes (tone, objections, anything ${esc(hostName)} should know)</label><textarea id="bk-callerNotes" rows="3">${esc(pb.callerNotes || '')}</textarea></div>
      </div>

      ${
        discovery
          ? `<p class="meta">Free call. No payment and no fee policy. The customer gets a confirmation email and calendar invite right away. If it is a fit, book the $250 strategy consultation from the meeting room.</p>`
          : `<div class="consult-policy">
        <p><strong>Read this to the customer:</strong> “The $250 strategy consultation is a one-hour session with our technical architect. You get a written assessment and a recommended scope afterward. The fee is non-refundable. If you need to reschedule or cancel, give us at least ${esc(s.changeNoticeHours)} hours' notice and the fee moves to your new time. Less notice, or a missed meeting, forfeits the fee. If you go ahead with a qualifying project, the $250 is credited toward the build.”</p>
        <label class="consult-check"><input type="checkbox" id="bk-policy" /> I told the customer this policy and they agreed *</label>
      </div>
      <label class="consult-check consult-paylink"><input type="checkbox" id="bk-sendpay" checked /> Email the customer the $250 pay link now (the slot is held until they pay)</label>`
      }
      <p class="meta" id="bk-credit"></p>`,
      async () => {
        const id = $('bk-contact').value;
        const slot = $('bk-slot').value;
        const lookingFor = $('bk-lookingFor').value.trim();
        if (!id) throw new Error('Choose a customer.');
        if (!slot) throw new Error('Pick a time.');
        if (!lookingFor) throw new Error('Fill in what the customer is looking for.');
        const need = $('bk-need').value;
        const budget = $('bk-budget').value;
        const timeline = $('bk-timeline').value;
        const decisionMaker = $('bk-decisionMaker').value;
        if (!discovery) {
          if (need !== 'yes') throw new Error('qualify_need');
          if (!['yes', 'no'].includes(decisionMaker)) throw new Error('qualify_authority');
          if (!timeline) throw new Error('qualify_urgency');
          if (!budget) throw new Error('qualify_budget');
          if (!$('bk-policy').checked) throw new Error('policy_not_acknowledged');
        }
        const contact = contacts.find((c) => c.id === id);
        const email = $('bk-email').value.trim();
        const sendPay = !discovery && $('bk-sendpay').checked && Boolean(email);
        const hints = discovery ? [] : qualifyHints(budget, timeline, decisionMaker, need);
        const ok = await crm().confirmDialog({
          title: discovery ? 'Book this discovery call?' : 'Book this strategy consultation?',
          sub: contactLabel(contact),
          body: discovery
            ? `<p><strong>${esc(fmt(slot, s.timezone))}</strong>${esc(customerTimeLabel(slot, contact))}</p>
            <p>Free ${esc(dur)}-minute call, ${hostChoice === 'caller' ? 'you run it' : `with ${esc(hostName)}`}. ${
              email
                ? `Confirmation and calendar invite go to <strong>${esc(email)}</strong>.`
                : '<span class="text-danger">No customer email.</span> They will not get a confirmation.'
            }</p>`
            : `<p><strong>${esc(fmt(slot, s.timezone))}</strong>${esc(customerTimeLabel(slot, contact))}</p>
            <p>${esc(s.durationMin)} minutes with ${esc(hostName)}. ${
              sendPay
                ? `The $250 pay link goes to <strong>${esc(email)}</strong>. The slot holds for up to ${esc(s.holdHours)} hours, then opens again if unpaid.`
                : email
                  ? 'No pay link email. Copy the link from Upcoming and send it yourself.'
                  : '<span class="text-danger">No customer email.</span> Copy the pay link from Upcoming and send it yourself.'
            }</p>
            <p>The customer agreed: $250 is non-refundable; changes need ${esc(s.changeNoticeHours)} hours' notice.</p>
            ${hints.length ? `<p class="text-warn">Watch-outs for ${esc(hostName)}: ${esc(hints.join(' '))}</p>` : ''}`,
          confirmLabel: 'Book it',
        });
        if (!ok) return false;
        const services = [...document.querySelectorAll('input[name="bk-services"]:checked')].map((el) => el.value);
        const data = await call({
          action: 'bookConsultation',
          kind,
          host: hostChoice,
          contactId: id,
          startAt: slot,
          customerEmail: email,
          meetingMode: $('bk-mode').value,
          dialNumber: $('bk-dial').value.trim(),
          sendPayLink: sendPay,
          policyAcknowledged: !discovery,
          brief: {
            lookingFor,
            need,
            superpower: $('bk-superpower').value,
            services,
            servicesOther: $('bk-servicesOther').value.trim(),
            currentWebsite: $('bk-currentWebsite').value.trim(),
            websiteIssues: $('bk-websiteIssues').value.trim(),
            budget: $('bk-budget').value,
            timeline: $('bk-timeline').value,
            decisionMaker: $('bk-decisionMaker').value,
            attendees: $('bk-attendees').value.trim(),
            goals: $('bk-goals').value.trim(),
            painPoints: $('bk-painPoints').value.trim(),
            competitors: $('bk-competitors').value.trim(),
            questions: $('bk-questions').value.trim(),
            callerNotes: $('bk-callerNotes').value.trim(),
            howFound: $('bk-howFound').value.trim(),
          },
        });
        const c = data.consultation;
        if (discovery) crm().showToast(email ? 'Discovery call booked. Confirmation sent.' : 'Discovery call booked.');
        else if (c.status === 'confirmed') crm().showToast('Booked and confirmed. $250 was already paid.');
        else if (sendPay) crm().showToast(data.payLinkEmail?.skipped ? 'Booked. Email is off, so copy the pay link.' : 'Booked. Pay link emailed.');
        else crm().showToast('Booked. Copy the pay link from Upcoming.');
        return c;
      },
      {
        wide: true,
        submitLabel: discovery ? 'Book discovery call' : 'Book strategy consultation',
        after: async () => {
          cal = null;
          if (document.getElementById('view-calendar') && !$('view-calendar').hidden) await renderCalendar();
        },
      },
    );

    const fillSlots = () => {
      const day = slotDays.find((d) => d.date === $('bk-day').value) || slotDays[0];
      const contact = contacts.find((c) => c.id === $('bk-contact').value);
      $('bk-slot').innerHTML = day.slots
        .map(
          (x) =>
            `<option value="${esc(x.startAt)}"${x.startAt === startAt ? ' selected' : ''}>${esc(fmt(x.startAt, s.timezone, {date: false}))}${esc(customerTimeLabel(x.startAt, contact))}</option>`,
        )
        .join('');
    };
    const fillContact = () => {
      const contact = contacts.find((c) => c.id === $('bk-contact').value);
      const metaEl = $('bk-contact-meta');
      if (!contact) {
        metaEl.textContent = '';
        fillSlots();
        return;
      }
      const prof = contact.profile || {};
      metaEl.textContent = [contact.phone, contact.email || prof.dmEmail, [contact.city, contact.state].filter(Boolean).join(', '), contact.timezone]
        .filter(Boolean)
        .join(' · ');
      if (!$('bk-email').value) $('bk-email').value = contact.email || prof.dmEmail || '';
      if (!$('bk-currentWebsite').value) $('bk-currentWebsite').value = contact.website || '';
      if (!$('bk-dial').value) $('bk-dial').value = contact.phone || '';
      const paid = (crm().getBundle().activities || []).some(
        (a) => a.contactId === contact.id && a.type === 'payment' && a.meta?.kind === 'discovery_retainer_paid',
      );
      $('bk-credit').textContent =
        paid && !discovery ? 'This customer has a $250 payment on file. If it is unused, the booking confirms right away.' : '';
      fillSlots();
    };
    const fillFlags = () => {
      const el = $('bk-flags');
      if (!el) return;
      const hints = qualifyHints($('bk-budget').value, $('bk-timeline').value, $('bk-decisionMaker').value, $('bk-need').value);
      el.textContent = hints.length ? `Watch-outs (shown to ${hostName}): ${hints.join(' ')}` : '';
    };
    const tickSuperpower = () => {
      const row = superpowers.find(([id]) => id === $('bk-superpower').value);
      const boxes = [...document.querySelectorAll('input[name="bk-services"]')];
      if (!row || !Array.isArray(row[2]) || boxes.some((b) => b.checked)) return;
      boxes.forEach((b) => {
        if (row[2].includes(b.value)) b.checked = true;
      });
    };
    ['bk-budget', 'bk-timeline', 'bk-decisionMaker', 'bk-need'].forEach((elId) => $(elId).addEventListener('change', fillFlags));
    $('bk-superpower').addEventListener('change', tickSuperpower);
    $('bk-switch').addEventListener('click', () => reopen({kind: discovery ? 'strategy' : 'discovery'}));
    if ($('bk-host')) $('bk-host').addEventListener('change', (e) => reopen({host: e.target.value}));
    $('bk-day').addEventListener('change', fillSlots);
    $('bk-contact').addEventListener('change', fillContact);
    $('bk-find').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      const sel = $('bk-contact');
      [...sel.options].forEach((opt) => {
        if (!opt.value) return;
        opt.hidden = Boolean(q) && !opt.textContent.toLowerCase().includes(q);
      });
      const first = [...sel.options].find((opt) => opt.value && !opt.hidden);
      if (q && first && (!sel.value || sel.selectedOptions[0]?.hidden)) {
        sel.value = first.value;
        fillContact();
      }
    });
    fillContact();
    fillFlags();
    tickSuperpower();
  }

  /* ---------- consultation detail ---------- */

  function findLoaded(id) {
    const pools = [cal?.upcoming || [], cal?.consultations || [], crm().getBundle().consultations || []];
    for (const pool of pools) {
      const hit = pool.find((c) => c.id === id);
      if (hit) return hit;
    }
    return null;
  }

  function briefHtml(c, liveContact) {
    const s = settings();
    const b = c.brief || {};
    const snap = {...(c.snapshot || {})};
    if (liveContact) {
      const p = liveContact.profile || {};
      Object.assign(snap, {
        company: liveContact.company || snap.company,
        name: liveContact.name || snap.name,
        title: p.dmTitle || snap.title,
        phone: liveContact.phone || snap.phone,
        email: liveContact.email || p.dmEmail || snap.email,
        website: liveContact.website || snap.website,
        industry: p.industry || snap.industry,
        city: liveContact.city || snap.city,
        state: liveContact.state || snap.state,
        employees: p.employees || snap.employees,
        yearsInBusiness: p.yearsInBusiness || snap.yearsInBusiness,
        hours: p.hours || snap.hours,
        serviceArea: p.serviceArea || snap.serviceArea,
        websitePlatform: p.websitePlatform || snap.websitePlatform,
        services: Array.isArray(p.services) && p.services.length ? p.services : snap.services,
      });
    }
    const rows = [
      ['Looking for', b.lookingFor],
      ['Superpower first', labelOf(s.superpowers, b.superpower)],
      ['Real need', {yes: 'Yes, confirmed', unsure: 'Not sure yet', no: 'No'}[b.need] || ''],
      ['Services', [...(b.services || []).map((id) => labelOf(s.services, id)), b.servicesOther].filter(Boolean).join(', ')],
      ['Current site', b.currentWebsite],
      ['Site problems', b.websiteIssues],
      ['Budget', labelOf(s.budgets, b.budget)],
      ['Timeline', labelOf(s.timelines, b.timeline)],
      ['Decision maker attending', {yes: 'Yes', no: 'No', unsure: 'Not sure'}[b.decisionMaker] || ''],
      ['Attendees', b.attendees],
      ['Goals', b.goals],
      ['Pain points', b.painPoints],
      ['Competitors', b.competitors],
      ['Their questions', b.questions],
      ['Caller notes', b.callerNotes],
      ['How they found us', b.howFound],
    ].filter(([, v]) => v && String(v).trim());
    const biz = [
      ['Business', snap.company],
      ['Contact', [snap.name, snap.title].filter(Boolean).join(' · ')],
      ['Phone', snap.phone],
      ['Email', c.customerEmail || snap.email],
      ['Website', snap.website],
      ['Built on', snap.websitePlatform],
      ['Industry', snap.industry],
      ['Location', [snap.city, snap.state].filter(Boolean).join(', ')],
      ['Service area', snap.serviceArea],
      ['In business', snap.yearsInBusiness ? `${snap.yearsInBusiness} yrs` : ''],
      ['Employees', snap.employees],
      ['Hours', snap.hours],
      ['Their time zone', c.customerTimezone],
    ].filter(([, v]) => v && String(v).trim());
    const kv = (list) =>
      `<div class="profile-kv">${list.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('')}</div>`;
    const services = (snap.services || []).filter((x) => x && x.name);
    const servicesHtml = services.length
      ? `<section class="profile-section"><p class="section-kicker">Their services &amp; rates</p><div class="profile-kv">${services
          .map((x) => `<div><span>${esc(x.name)}</span><strong>${esc([x.rate ? (/^\d/.test(x.rate) ? '$' + x.rate : x.rate) : '', x.unit ? '/ ' + x.unit : ''].filter(Boolean).join(' ') || '—')}</strong></div>`)
          .join('')}</div></section>`
      : '';
    const flags = (c.flags || []).length
      ? `<p class="text-warn consult-flags">Watch-outs: ${esc(c.flags.join(' '))}</p>`
      : '';
    return `<section class="profile-section"><p class="section-kicker">What they want from us</p>${flags}${rows.length ? kv(rows) : '<p class="meta">No brief.</p>'}</section>
      <section class="profile-section"><p class="section-kicker">The business</p>${kv(biz)}</section>
      ${servicesHtml}`;
  }

  function historyHtml(c) {
    return (c.history || []).length
      ? `<section class="profile-section"><p class="section-kicker">Timeline</p><div class="profile-history">${c.history
          .slice()
          .reverse()
          .map((h) => `<div class="profile-history-row"><span class="activity-type">${esc(h.by || '')}</span><span>${esc(h.what)}</span><span class="activity-when">${esc(fmt(h.at, settings().timezone, {zone: false}))}</span></div>`)
          .join('')}</div></section>`
      : '';
  }

  async function openConsult(id) {
    let c = findLoaded(id);
    let liveContact = null;
    try {
      const data = await call({action: 'getConsultation', id});
      c = data.consultation;
      liveContact = data.contact;
      if (!cal) cal = {settings: data.settings};
    } catch (e) {
      if (!c) {
        crm().showToast(say(e));
        return;
      }
    }
    const s = settings();
    const owner = isOwner();
    const live = ['held', 'confirmed', 'in_progress'].includes(c.status) && canChange(c);
    const note = changeNote(c);
    const discovery = c.kind === 'discovery';
    crm().openDrawer(
      `${discovery ? 'Discovery call' : 'Strategy consultation'} · ${c.company || c.contactName || 'Customer'}`,
      `<div class="profile-head">${statusChip(c.status)}${kindChip(c)}<span class="meta">${esc(fmt(c.startAt, s.timezone))} – ${esc(fmt(c.endAt, s.timezone, {date: false, zone: false}))}</span></div>
      ${c.customerWhen && c.customerTimezone !== s.timezone ? `<p class="meta">Their time: ${esc(c.customerWhen)}</p>` : ''}
      ${c.status === 'held' ? `<p class="meta">Held until ${esc(fmt(c.holdUntil, s.timezone))}. Opens again if the $250 is not paid by then.</p>` : ''}
      ${note ? `<p class="meta">${note}${c.changeLocked && !owner ? '. Ask Robert if the customer needs to change.' : ''}</p>` : ''}
      ${c.feeForfeited ? '<p class="text-danger">Late cancel: $250 fee forfeited.</p>' : ''}
      ${c.needsReschedule ? '<p class="text-danger">Paid after the hold expired and the slot was taken. Reschedule, then it confirms.</p>' : ''}
      <div class="drawer-actions profile-actions">
        ${canRunRoom(c) && ['confirmed', 'in_progress', 'completed', 'no_show'].includes(c.status) ? `<button type="button" class="btn btn-primary" data-consult-room="${esc(c.id)}">Meeting room</button>` : ''}
        ${c.meetingMode === 'video' && c.meetingUrl && live ? `<a class="btn" href="${esc(c.meetingUrl)}" target="_blank" rel="noopener">Join video</a>` : ''}
        ${c.status === 'held' && c.payUrl ? `<button type="button" class="btn" data-consult-paylink="${esc(c.id)}">Copy pay link</button>` : ''}
        ${owner && (c.status === 'held' || c.status === 'expired') ? `<button type="button" class="btn" data-consult-markpaid="${esc(c.id)}">Mark paid</button>` : ''}
        ${live || c.needsReschedule ? `<button type="button" class="btn btn-ghost" data-consult-move="${esc(c.id)}">Reschedule</button>` : ''}
        <button type="button" class="btn btn-ghost" data-open-contact="${esc(c.contactId)}">Open profile</button>
      </div>
      <section class="profile-section"><p class="section-kicker">Meeting</p>
        <div class="profile-kv">
          <div><span>How</span><strong>${esc(c.meetingMode === 'phone' ? 'Phone call' : 'Video call')}</strong></div>
          ${c.meetingMode === 'video' && c.meetingUrl ? `<div><span>Link</span><strong><a href="${esc(c.meetingUrl)}" target="_blank" rel="noopener">${esc(c.meetingUrl.replace(/^https?:\/\//, ''))}</a></strong></div>` : ''}
          ${c.dialNumber ? `<div><span>Number</span><strong>${esc(c.dialNumber)}</strong></div>` : ''}
          <div><span>Runs it</span><strong>${esc(c.hostName || 'Robert')}</strong></div>
          ${discovery ? '<div><span>Fee</span><strong>Free</strong></div>' : `<div><span>Paid</span><strong>${c.paid ? 'Yes · $250' : 'Not yet'}</strong></div>`}
          <div><span>Booked by</span><strong>${esc(c.bookedBy?.name || '—')}</strong></div>
          ${c.assessment ? `<div><span>Assessment</span><strong>Sent ${esc(fmt(c.assessment.sentAt, s.timezone, {zone: false}))} to ${esc(c.assessment.to)}</strong></div>` : ''}
        </div>
      </section>
      ${briefHtml(c, liveContact)}
      ${c.notes && (c.notes.summary || c.notes.live) && canRunRoom(c) ? `<section class="profile-section"><p class="section-kicker">Meeting notes</p><p class="profile-notes">${esc(c.notes.summary || '')}</p>${c.notes.live ? `<pre class="data-pre">${esc(c.notes.live)}</pre>` : ''}</section>` : ''}
      ${historyHtml(c)}
      ${live ? `<div class="drawer-actions profile-danger"><button type="button" class="btn btn-ghost btn-danger-ghost" data-consult-cancel="${esc(c.id)}">Cancel consultation</button></div>` : ''}`,
    );
  }

  /* ---------- actions ---------- */

  async function copyPayLink(id) {
    const c = findLoaded(id) || (await call({action: 'getConsultation', id})).consultation;
    if (!c?.payUrl) return crm().showToast('No pay link. This consultation is not awaiting payment.');
    try {
      await navigator.clipboard.writeText(c.payUrl);
      crm().showToast('Pay link copied');
    } catch (_) {
      crm().showToast(c.payUrl);
    }
  }

  async function afterChange() {
    cal = null;
    await crm().refresh();
    if (!$('view-calendar')?.hidden) await renderCalendar();
  }

  async function formReschedule(id) {
    const c = findLoaded(id) || (await call({action: 'getConsultation', id})).consultation;
    if (!cal) await loadCalendar();
    const s = settings();
    const slotDays = (await call({action: 'consultSlots', days: 60})).days || [];
    if (!slotDays.length) return crm().showToast('No open slots in the booking window.');
    crm().openForm(
      'Reschedule consultation',
      `${c.company || c.contactName || 'Customer'} · now ${fmt(c.startAt, s.timezone)}`,
      `<div class="form-grid two">
        <div><label>New day</label><select id="rs-day" class="stage-select">${slotDays
          .map((d) => `<option value="${esc(d.date)}">${esc(fmt(d.slots[0].startAt, s.timezone, {time: false, zone: false}))} · ${d.slots.length} open</option>`)
          .join('')}</select></div>
        <div><label>New time (${esc(shortZone(s.timezone))})</label><select id="rs-slot" class="stage-select"></select></div>
      </div>
      <p class="meta">The customer gets an updated calendar invite and fresh reminders${c.status === 'held' ? ' once they pay' : ''}.</p>`,
      async () => {
        const startAt = $('rs-slot').value;
        const late = Boolean(c.changeLocked);
        const ok = await crm().confirmDialog({
          title: late ? 'Late reschedule. Override the policy?' : 'Move this consultation?',
          sub: c.company || c.contactName || '',
          body: `<p>From <strong>${esc(fmt(c.startAt, s.timezone))}</strong><br />to <strong>${esc(fmt(startAt, s.timezone))}</strong></p>
            ${
              late
                ? `<p class="text-danger">This is less than ${esc(s.changeNoticeHours)} hours before the meeting. Under the policy the fee would be forfeited. Moving it keeps their $250 on the new time as a courtesy.</p>`
                : c.paid
                  ? '<p>Their $250 fee moves to the new time.</p>'
                  : ''
            }`,
          confirmLabel: late ? 'Move anyway' : 'Move it',
          danger: late,
        });
        if (!ok) return false;
        await call({action: 'rescheduleConsultation', id: c.id, startAt, lateOverride: late});
        crm().showToast('Consultation moved');
        return true;
      },
      {submitLabel: 'Move', after: afterChange},
    );
    const fill = () => {
      const day = slotDays.find((d) => d.date === $('rs-day').value) || slotDays[0];
      $('rs-slot').innerHTML = day.slots.map((x) => `<option value="${esc(x.startAt)}">${esc(fmt(x.startAt, s.timezone, {date: false}))}</option>`).join('');
    };
    $('rs-day').addEventListener('change', fill);
    fill();
  }

  async function cancelFlow(id) {
    const c = findLoaded(id) || (await call({action: 'getConsultation', id})).consultation;
    const s = settings();
    const late = Boolean(c.changeLocked);
    const feeNote = !c.paid
      ? ''
      : late
        ? `<p class="text-danger">Late cancel: less than ${esc(s.changeNoticeHours)} hours before the meeting. The $250 fee is forfeited under the policy.</p>
           <label class="consult-check"><input type="checkbox" id="cx-keep" /> Keep the $250 as credit anyway (courtesy)</label>`
        : '<p class="meta">They paid $250. It is non-refundable but stays on their profile as credit, so the next booking confirms without paying again.</p>';
    const ok = await crm().confirmDialog({
      title: late ? 'Late cancel. Override the policy?' : 'Cancel this consultation?',
      sub: `${c.company || c.contactName || 'Customer'} · ${fmt(c.startAt, s.timezone)}`,
      body: `<label for="cx-reason">Reason</label><input id="cx-reason" type="text" placeholder="Customer asked to cancel…" />
        <label class="consult-check"><input type="checkbox" id="cx-notify"${c.customerEmail ? ' checked' : ' disabled'} /> Email the customer that it's canceled</label>
        ${feeNote}`,
      confirmLabel: 'Cancel consultation',
      danger: true,
    });
    if (!ok) return;
    try {
      const keepCredit = Boolean($('cx-keep')?.checked);
      await call({
        action: 'cancelConsultation',
        id: c.id,
        reason: $('cx-reason')?.value || '',
        notifyCustomer: Boolean($('cx-notify')?.checked),
        lateOverride: late,
        keepCredit,
      });
      crm().showToast(
        late && c.paid && !keepCredit ? 'Canceled. $250 forfeited under the policy. The slot is open again.' : 'Consultation canceled. The slot is open again.',
      );
      $('crm-drawer').hidden = true;
      await afterChange();
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  async function markPaidFlow(id) {
    const c = findLoaded(id) || (await call({action: 'getConsultation', id})).consultation;
    const ok = await crm().confirmDialog({
      title: 'Mark the $250 as paid?',
      sub: c.company || c.contactName || '',
      body: `<p>Only for money received outside Stripe. Stripe payments confirm on their own.</p>
        <label for="mp-method">How they paid</label>
        <select id="mp-method" class="stage-select"><option>Check</option><option>Cash</option><option>Zelle</option><option>Venmo</option><option>Other</option></select>`,
      confirmLabel: 'Mark paid',
    });
    if (!ok) return;
    try {
      await call({action: 'markConsultationPaid', id: c.id, method: $('mp-method')?.value || 'manual'});
      crm().showToast('Paid. Consultation confirmed and invite sent.');
      await afterChange();
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  function formBlock() {
    const s = settings();
    crm().openForm(
      'Block time',
      `No consultations can be booked in this window (${shortZone(s.timezone)})`,
      `<div class="form-grid two">
        <div><label>Date</label><input id="bl-date" type="date" /></div>
        <div><label class="consult-check"><input type="checkbox" id="bl-all" checked /> All day</label></div>
        <div><label>From</label><input id="bl-start" type="time" value="09:00" disabled /></div>
        <div><label>Until</label><input id="bl-end" type="time" value="17:00" disabled /></div>
        <div class="span-2"><label>Reason (private)</label><input id="bl-reason" placeholder="Vacation, appointment…" /></div>
      </div>`,
      async () => {
        await call({
          action: 'addConsultBlock',
          date: $('bl-date').value,
          allDay: $('bl-all').checked,
          start: $('bl-start').value,
          end: $('bl-end').value,
          reason: $('bl-reason').value,
        });
        crm().showToast('Time blocked');
        return true;
      },
      {submitLabel: 'Block', after: afterChange},
    );
    $('bl-all').addEventListener('change', (e) => {
      $('bl-start').disabled = e.target.checked;
      $('bl-end').disabled = e.target.checked;
    });
  }

  async function removeBlock(id) {
    const ok = await crm().confirmDialog({title: 'Remove this time off?', body: '<p>Those slots open for booking again.</p>', confirmLabel: 'Remove'});
    if (!ok) return;
    try {
      await call({action: 'removeConsultBlock', id});
      await afterChange();
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  function formSettings() {
    const s = settings();
    const days = [
      [1, 'Mon'],
      [2, 'Tue'],
      [3, 'Wed'],
      [4, 'Thu'],
      [5, 'Fri'],
      [6, 'Sat'],
      [0, 'Sun'],
    ];
    crm().openForm(
      'Consultation settings',
      'Changes apply to new bookings. Existing ones keep their times.',
      `<div class="form-grid two">
        <div><label>Meeting length (min)</label><input id="st-dur" type="number" min="30" max="180" step="15" value="${esc(s.durationMin)}" /></div>
        <div><label>Buffer between (min)</label><input id="st-buf" type="number" min="0" max="120" step="15" value="${esc(s.bufferMin)}" /></div>
        <div><label>Day starts</label><input id="st-start" type="time" value="${esc(s.dayStart)}" /></div>
        <div><label>Day ends</label><input id="st-end" type="time" value="${esc(s.dayEnd)}" /></div>
        <div><label>Lunch from</label><input id="st-lstart" type="time" value="${esc(s.lunchStart || '')}" /></div>
        <div><label>Lunch until</label><input id="st-lend" type="time" value="${esc(s.lunchEnd || '')}" /></div>
        <div><label>Max per day</label><input id="st-max" type="number" min="1" max="10" value="${esc(s.maxPerDay)}" /></div>
        <div><label>Minimum notice (hours)</label><input id="st-notice" type="number" min="0" max="72" value="${esc(s.minNoticeHours)}" /></div>
        <div><label>Unpaid hold (hours)</label><input id="st-hold" type="number" min="1" max="72" value="${esc(s.holdHours)}" /></div>
        <div><label>Book up to (days ahead)</label><input id="st-horizon" type="number" min="7" max="120" value="${esc(s.horizonDays)}" /></div>
        <div><label>Change notice required (hours)</label><input id="st-change" type="number" min="1" max="168" value="${esc(s.changeNoticeHours)}" /></div>
        <div><label>Free discovery call length (min)</label><input id="st-ddur" type="number" min="10" max="30" step="5" value="${esc(s.discoveryDurationMin || 15)}" /></div>
        <div><label>Buffer between discovery calls (min)</label><input id="st-dbuf" type="number" min="0" max="60" step="5" value="${esc(s.discoveryBufferMin ?? 15)}" /></div>
        <div><label>Max discovery calls per day (per host)</label><input id="st-dmax" type="number" min="1" max="16" value="${esc(s.discoveryMaxPerDay || 6)}" /></div>
        <div class="span-2"><label>Days</label><div class="consult-checks">${days
          .map(([n, l]) => `<label class="consult-check"><input type="checkbox" name="st-days" value="${n}"${(s.weekdays || []).includes(n) ? ' checked' : ''} /> ${l}</label>`)
          .join('')}</div></div>
        <div><label>Briefing email</label><input id="st-email" type="email" value="${esc(s.ownerEmail)}" /></div>
        <div><label>Morning briefing at</label><input id="st-digest" type="time" value="${esc(s.digestTime)}" /></div>
        <div><label>Your reminders (min before, comma list)</label><input id="st-orem" value="${esc((s.ownerReminderMinutes || []).join(', '))}" /></div>
        <div><label>Customer reminders (min before)</label><input id="st-crem" value="${esc((s.customerReminderMinutes || []).join(', '))}" /></div>
        <div><label>Video rooms</label><select id="st-mode" class="stage-select">${options(
          [
            ['jitsi', 'New private Jitsi room per meeting'],
            ['fixed', 'Always my own link (Zoom / Meet)'],
          ],
          s.meetingMode,
        )}</select></div>
        <div><label>My link (if "always my own")</label><input id="st-url" value="${esc(s.fixedMeetingUrl || '')}" placeholder="https://zoom.us/j/…" /></div>
        <div><label>Host name on invites</label><input id="st-host" value="${esc(s.hostName || '')}" /></div>
      </div>`,
      async () => {
        const nums = (v) =>
          String(v || '')
            .split(/[,\s]+/)
            .map(Number)
            .filter((n) => Number.isFinite(n) && n > 0);
        await call({
          action: 'saveConsultSettings',
          settings: {
            durationMin: Number($('st-dur').value),
            bufferMin: Number($('st-buf').value),
            dayStart: $('st-start').value,
            dayEnd: $('st-end').value,
            lunchStart: $('st-lstart').value,
            lunchEnd: $('st-lend').value,
            maxPerDay: Number($('st-max').value),
            minNoticeHours: Number($('st-notice').value),
            holdHours: Number($('st-hold').value),
            horizonDays: Number($('st-horizon').value),
            changeNoticeHours: Number($('st-change').value),
            discoveryDurationMin: Number($('st-ddur').value),
            discoveryBufferMin: Number($('st-dbuf').value),
            discoveryMaxPerDay: Number($('st-dmax').value),
            weekdays: [...document.querySelectorAll('input[name="st-days"]:checked')].map((el) => Number(el.value)),
            ownerEmail: $('st-email').value,
            digestTime: $('st-digest').value,
            ownerReminderMinutes: nums($('st-orem').value),
            customerReminderMinutes: nums($('st-crem').value),
            meetingMode: $('st-mode').value,
            fixedMeetingUrl: $('st-url').value,
            hostName: $('st-host').value,
          },
        });
        crm().showToast('Settings saved');
        return true;
      },
      {wide: true, after: afterChange},
    );
  }

  async function testBriefing() {
    const s = settings();
    const ok = await crm().confirmDialog({
      title: 'Send a test briefing?',
      body: `<p>Sends today's briefing to <strong>${esc(s.ownerEmail)}</strong>, marked [TEST].</p>`,
      confirmLabel: 'Send',
    });
    if (!ok) return;
    try {
      const r = await call({action: 'consultTestEmail'});
      crm().showToast(r.mail?.skipped ? 'Email is off on the bridge.' : `Test briefing sent to ${s.ownerEmail}`);
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  /* ---------- meeting room ---------- */

  async function openRoom(id) {
    await flushRoom();
    let data;
    try {
      data = await call({action: 'getConsultation', id});
    } catch (e) {
      crm().showToast(say(e));
      return;
    }
    if (!cal) cal = {settings: data.settings};
    room = data;
    roomDirty = false;
    $('crm-drawer').hidden = true;
    crm().showView('consult');
    renderRoom();
  }

  function renderRoom() {
    const host = $('consult-body');
    if (!host || !room) return;
    const c = room.consultation;
    const s = settings();
    const n = c.notes || {};
    const closed = ['completed', 'no_show'].includes(c.status);
    const editable = canRunRoom(c) && !['canceled', 'expired'].includes(c.status);
    const discovery = c.kind === 'discovery';
    const ro = editable ? '' : 'readonly';
    const allowed = (discovery ? s.discoveryOutcomes : s.strategyOutcomes) || [];
    const outcomes = (s.outcomes || []).filter(([id]) => !allowed.length || allowed.includes(id));
    const canAssess = !discovery && isOwner() && ['in_progress', 'completed'].includes(c.status);
    const callNotes = room.callNotes || [];
    $('consult-title').textContent = `${discovery ? 'Discovery call' : 'Strategy consultation'} · ${c.company || c.contactName || 'Customer'}`;
    $('consult-sub').textContent = `${fmt(c.startAt, s.timezone)} – ${fmt(c.endAt, s.timezone, {date: false, zone: false})}${
      c.customerWhen && c.customerTimezone !== s.timezone ? ` · their time ${c.customerWhen}` : ''
    }`;
    host.innerHTML = `
      <div class="consult-room-bar panel">
        ${statusChip(c.status)}${kindChip(c)}
        ${c.meetingMode === 'video' && c.meetingUrl ? `<a class="btn btn-primary" href="${esc(c.meetingUrl)}" target="_blank" rel="noopener" id="room-join">Join video</a>` : ''}
        ${c.dialNumber ? `<a class="btn" href="tel:${esc(String(c.dialNumber).replace(/[^\d+]/g, ''))}">Call ${esc(c.dialNumber)}</a>` : ''}
        ${c.status === 'confirmed' && editable ? '<button type="button" class="btn" id="room-start">Start meeting</button>' : ''}
        <button type="button" class="btn btn-ghost" data-open-contact="${esc(c.contactId)}">Open profile</button>
        <button type="button" class="btn btn-ghost" data-view="calendar">Back to calendar</button>
        <span class="meta" id="room-saved">${n && c.notesUpdatedAt ? 'Saved ' + esc(fmt(c.notesUpdatedAt, s.timezone, {date: false, zone: false})) : ''}</span>
      </div>
      ${c.meetingMode === 'video' && s.meetingMode !== 'fixed' ? '<p class="meta consult-room-tip">Join a minute early. Jitsi may ask you to sign in with Google to start the room as host, which keeps strangers out.</p>' : ''}
      <div class="consult-room">
        <div class="consult-room-brief panel">
          ${briefHtml(c, room.contact)}
          ${
            callNotes.length
              ? `<section class="profile-section"><p class="section-kicker">Call notes</p><div class="profile-history">${callNotes
                  .map((a) => `<div class="profile-history-row"><span class="activity-type">${esc(a.type)}</span><span>${esc(a.body)}</span><span class="activity-when">${esc(String(a.at).slice(0, 10))}</span></div>`)
                  .join('')}</div></section>`
              : ''
          }
        </div>
        <div class="consult-room-notes panel">
          <label for="rn-live">Live notes <span class="meta">(saves as you type)</span></label>
          <textarea id="rn-live" rows="14" ${ro} placeholder="Type while you talk. Everything here lands on their profile.">${esc(n.live || '')}</textarea>
          <div class="form-grid two">
            <div class="span-2"><label>Summary (one or two lines)${discovery ? '' : ' · goes in the assessment'}</label><textarea id="rn-summary" rows="2" ${ro}>${esc(n.summary || '')}</textarea></div>
            ${discovery ? '' : `<div class="span-2"><label>Where they are today (current state)</label><textarea id="rn-currentState" rows="2" ${ro}>${esc(n.currentState || '')}</textarea></div>`}
            <div><label>What they need</label><textarea id="rn-needs" rows="3" ${ro}>${esc(n.needs || '')}</textarea></div>
            <div><label>Concerns / objections</label><textarea id="rn-objections" rows="3" ${ro}>${esc(n.objections || '')}</textarea></div>
            ${
              discovery
                ? ''
                : `<div><label>Recommended package</label><select id="rn-package" class="stage-select" ${editable ? '' : 'disabled'}>${options(PACKAGES, n.recommendedPackage || '')}</select></div>
            <div><label>Estimate ($)</label><input id="rn-estimate" type="number" min="0" step="50" value="${esc(n.estimate || '')}" ${ro} /></div>
            <div class="span-2"><label>Recommended scope (what we would build)</label><textarea id="rn-scope" rows="3" ${ro}>${esc(n.scope || '')}</textarea></div>
            <div><label>Investment note (range, phases)</label><input id="rn-investmentNote" value="${esc(n.investmentNote || '')}" ${ro} placeholder="e.g. $4,500–$6,000 in two phases" /></div>
            <div><label>Timeframe</label><input id="rn-timeframe" value="${esc(n.timeframe || '')}" ${ro} placeholder="e.g. 4–6 weeks" /></div>`
            }
            <div class="span-2"><label>Next steps</label><textarea id="rn-nextSteps" rows="2" ${ro}>${esc(n.nextSteps || '')}</textarea></div>
            <div><label>Follow up on</label><input id="rn-followUp" type="date" value="${esc(n.followUp || '')}" ${ro} /></div>
            <div><label>Outcome</label><select id="rn-outcome" class="stage-select" ${editable ? '' : 'disabled'}>${options([['', 'Choose when done'], ...outcomes], n.outcome || '')}</select></div>
          </div>
          ${
            editable
              ? `<div class="drawer-actions">
                  <button type="button" class="btn" id="room-save">Save now</button>
                  <button type="button" class="btn btn-primary" id="room-finish">${closed ? 'Update profile notes' : 'Finish & save to profile'}</button>
                </div>`
              : ''
          }
          ${
            closed && n.outcome === 'book_strategy'
              ? `<div class="consult-next panel"><p><strong>Good fit.</strong> Book the $250 strategy consultation with ${esc(s.hostName || 'Robert')}. The brief carries over.</p><button type="button" class="btn btn-primary" id="room-book-strategy">Book strategy consultation</button></div>`
              : ''
          }
          ${
            closed && n.outcome === 'send_info'
              ? `<div class="consult-next panel"><p><strong>Not ready yet.</strong> Send the info email and set the follow-up date.</p><button type="button" class="btn btn-primary" id="room-send-info">Send info email</button></div>`
              : ''
          }
          ${
            canAssess
              ? `<div class="consult-next panel">
                  <p class="section-kicker">Written assessment</p>
                  <p class="meta">${
                    c.assessment
                      ? `Sent ${esc(fmt(c.assessment.sentAt, s.timezone, {zone: false}))} to ${esc(c.assessment.to)}.`
                      : 'Emails the customer what we heard, the recommended scope, investment and next steps. You get a copy. Needs a summary, what they need, and the scope.'
                  }</p>
                  <div class="drawer-actions">
                    <button type="button" class="btn" id="room-assess-preview">Preview</button>
                    <button type="button" class="btn btn-primary" id="room-assess-send">${c.assessment ? 'Resend assessment' : 'Send assessment'}</button>
                  </div>
                </div>`
              : ''
          }
        </div>
      </div>`;

    $('room-book-strategy')?.addEventListener('click', () => formBook({contactId: c.contactId, kind: 'strategy', superpower: c.brief?.superpower || ''}));
    $('room-send-info')?.addEventListener('click', () => formSendInfo({contactId: c.contactId, reason: 'think'}));
    if (!editable) return;
    $('room-assess-preview')?.addEventListener('click', previewAssessment);
    $('room-assess-send')?.addEventListener('click', sendAssessment);
    const fields = [
      'rn-live',
      'rn-summary',
      'rn-currentState',
      'rn-needs',
      'rn-objections',
      'rn-package',
      'rn-estimate',
      'rn-scope',
      'rn-investmentNote',
      'rn-timeframe',
      'rn-nextSteps',
      'rn-followUp',
      'rn-outcome',
    ];
    fields.forEach((fid) => {
      const el = $(fid);
      el?.addEventListener('input', markDirty);
      el?.addEventListener('change', markDirty);
    });
    $('room-save')?.addEventListener('click', () => saveRoom(true));
    $('room-finish')?.addEventListener('click', finishRoom);
    $('room-start')?.addEventListener('click', startRoom);
    $('room-join')?.addEventListener('click', () => {
      if (c.status === 'confirmed') startRoom();
    });
  }

  function readNotes() {
    return {
      live: $('rn-live')?.value || '',
      summary: $('rn-summary')?.value || '',
      currentState: $('rn-currentState')?.value || '',
      scope: $('rn-scope')?.value || '',
      investmentNote: $('rn-investmentNote')?.value || '',
      timeframe: $('rn-timeframe')?.value || '',
      needs: $('rn-needs')?.value || '',
      objections: $('rn-objections')?.value || '',
      recommendedPackage: $('rn-package')?.value || '',
      estimate: $('rn-estimate')?.value || '',
      nextSteps: $('rn-nextSteps')?.value || '',
      followUp: $('rn-followUp')?.value || '',
      outcome: $('rn-outcome')?.value || '',
    };
  }

  function markDirty() {
    roomDirty = true;
    const savedEl = $('room-saved');
    if (savedEl) savedEl.textContent = 'Unsaved changes…';
    clearTimeout(roomTimer);
    roomTimer = setTimeout(() => saveRoom(false), 2500);
  }

  async function saveRoom(manual) {
    if (!room || roomSaving) return;
    if (!roomDirty && !manual) return;
    clearTimeout(roomTimer);
    roomSaving = true;
    const notes = readNotes();
    roomDirty = false;
    try {
      const r = await call({action: 'saveConsultationNotes', id: room.consultation.id, notes});
      room.consultation = {...room.consultation, ...r.consultation};
      const savedEl = $('room-saved');
      if (savedEl) savedEl.textContent = 'Saved ' + fmt(r.savedAt, settings().timezone, {date: false, zone: false});
      if (manual) crm().showToast('Notes saved');
    } catch (e) {
      roomDirty = true;
      const savedEl = $('room-saved');
      if (savedEl) savedEl.textContent = 'Not saved. Retrying…';
      clearTimeout(roomTimer);
      roomTimer = setTimeout(() => saveRoom(false), 5000);
      if (manual) crm().showToast(say(e));
    } finally {
      roomSaving = false;
    }
  }

  async function flushRoom() {
    if (room && roomDirty) await saveRoom(false);
  }

  async function startRoom() {
    if (!room || room.consultation.status !== 'confirmed') return;
    try {
      const r = await call({action: 'startConsultation', id: room.consultation.id});
      room.consultation = {...room.consultation, ...r.consultation};
      if (!$('view-consult').hidden) {
        const keep = readNotes();
        renderRoom();
        restoreNotes(keep);
      }
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  function restoreNotes(n) {
    const map = {
      live: 'rn-live',
      summary: 'rn-summary',
      currentState: 'rn-currentState',
      needs: 'rn-needs',
      objections: 'rn-objections',
      recommendedPackage: 'rn-package',
      estimate: 'rn-estimate',
      scope: 'rn-scope',
      investmentNote: 'rn-investmentNote',
      timeframe: 'rn-timeframe',
      nextSteps: 'rn-nextSteps',
      followUp: 'rn-followUp',
      outcome: 'rn-outcome',
    };
    Object.entries(map).forEach(([key, fid]) => {
      if ($(fid)) $(fid).value = n[key] || '';
    });
  }

  async function finishRoom() {
    const notes = readNotes();
    const c = room.consultation;
    const s = settings();
    if (!notes.outcome) {
      crm().showToast('Pick an outcome first.');
      $('rn-outcome')?.focus();
      return;
    }
    const ok = await crm().confirmDialog({
      title: ['completed', 'no_show'].includes(c.status) ? 'Update the profile notes?' : 'Finish and save to the profile?',
      sub: c.company || c.contactName || '',
      body: `<p>Outcome: <strong>${esc(labelOf(s.outcomes, notes.outcome))}</strong>${notes.followUp ? ` · follow up ${esc(notes.followUp)}` : ''}</p>
        <p>The notes are added to the customer's history${notes.followUp ? ' and their next follow-up date is set' : ''}${
          notes.recommendedPackage || notes.estimate ? '. The package and estimate fill the scope if it is still empty' : ''
        }.</p>`,
      confirmLabel: 'Save to profile',
    });
    if (!ok) return;
    clearTimeout(roomTimer);
    try {
      const r = await call({action: 'completeConsultation', id: c.id, notes});
      room.consultation = {...room.consultation, ...r.consultation};
      roomDirty = false;
      crm().showToast('Saved to the profile');
      cal = null;
      await crm().refresh();
      crm().showView('consult');
      renderRoom();
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  async function previewAssessment() {
    if (!room) return;
    try {
      const r = await call({action: 'previewAssessment', id: room.consultation.id, notes: readNotes()});
      await crm().confirmDialog({
        title: 'Assessment preview',
        sub: `To ${r.to || 'no email on file'} · ${r.subject}`,
        body: `<iframe class="consult-mail-preview" sandbox="" title="Assessment preview" srcdoc="${esc(r.html)}"></iframe>`,
        confirmLabel: 'Close',
      });
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  async function sendAssessment() {
    if (!room) return;
    const c = room.consultation;
    const notes = readNotes();
    if (!notes.summary.trim() || !notes.needs.trim() || !notes.scope.trim()) {
      crm().showToast(say('assessment_incomplete'));
      return;
    }
    const to = c.customerEmail || room.contact?.email || '';
    const ok = await crm().confirmDialog({
      title: c.assessment ? 'Resend the written assessment?' : 'Send the written assessment?',
      sub: c.company || c.contactName || '',
      body: `<p>Goes to <strong>${esc(to || 'no email on file')}</strong>. You get a copy at ${esc(settings().ownerEmail || '')}.</p>
        <p>Check it with Preview first. The customer reads this as our recommendation.</p>`,
      confirmLabel: c.assessment ? 'Resend' : 'Send',
    });
    if (!ok) return;
    clearTimeout(roomTimer);
    try {
      const r = await call({action: 'sendAssessment', id: c.id, notes, resend: Boolean(c.assessment)});
      room.consultation = {...room.consultation, ...(r.consultation || {})};
      roomDirty = false;
      crm().showToast(r.mail?.skipped ? 'Email is off on the bridge. Assessment logged, not sent.' : `Assessment sent to ${r.consultation?.assessment?.to || to}`);
      renderRoom();
    } catch (e) {
      crm().showToast(say(e));
    }
  }

  const INFO_FOLLOW_UP_DAYS = {email_me: 3, no_budget: 60, think: 7, too_busy: 14, general: 7};

  function addDays(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  async function formSendInfo({contactId = '', reason = 'email_me'} = {}) {
    if (!cal) await loadCalendar().catch(() => null);
    const s = settings();
    const contact = (crm().getBundle().contacts || []).find((c) => c.id === contactId);
    if (!contact) {
      crm().showToast('Open a customer first.');
      return;
    }
    const reasons = s.infoReasons || Object.keys(INFO_FOLLOW_UP_DAYS).map((id) => [id, id]);
    const pick = reasons.some(([id]) => id === reason) ? reason : 'email_me';
    crm().openForm(
      'Send info email',
      `${contactLabel(contact)} · one email, then a follow-up date`,
      `<div class="form-grid two">
        <div class="span-2"><label>Email *</label><input id="si-email" type="email" value="${esc(contact.email || contact.profile?.dmEmail || '')}" /></div>
        <div><label>Why they want info</label><select id="si-reason" class="stage-select">${options(reasons, pick)}</select></div>
        <div><label>Follow up on</label><input id="si-follow" type="date" value="${esc(addDays(INFO_FOLLOW_UP_DAYS[pick] || 7))}" /></div>
        <div class="span-2"><label>What they care about (optional, one line in the email)</label><input id="si-focus" maxlength="200" placeholder="e.g. getting more calls from Google" /></div>
        <label class="check-row span-2"><input type="checkbox" id="si-nurture" checked /> Also send the 3 sprint follow-up emails (days 2, 5 and 9; they stop by themselves if they book, pay, or unsubscribe)</label>
      </div>
      <p class="meta">The email explains what Bonsai Solutions does, how the free discovery call works, and offers a one-reply opt-out. The follow-up date lands on the profile.</p>`,
      async () => {
        const email = $('si-email').value.trim();
        if (!email) throw new Error('customer_email_required');
        const r = await call({
          action: 'sendInfoEmail',
          contactId,
          email,
          reason: $('si-reason').value,
          followUpOn: $('si-follow').value,
          focus: $('si-focus').value.trim(),
          nurture: $('si-nurture').checked,
        });
        crm().showToast(
          `${r.skipped ? `Email is off on the bridge. Logged; follow up ${r.followUpOn}.` : `Info sent to ${r.to}. Follow up ${r.followUpOn}.`}${r.nurture ? ' Follow-up emails start in two days.' : ''}`,
        );
        return r;
      },
      {submitLabel: 'Send info email'},
    );
    $('si-reason').addEventListener('change', (e) => {
      $('si-follow').value = addDays(INFO_FOLLOW_UP_DAYS[e.target.value] || 7);
    });
  }

  window.addEventListener('beforeunload', (e) => {
    if (room && roomDirty) {
      saveRoom(false);
      e.preventDefault();
      e.returnValue = '';
    }
  });

  /* ---------- profile drawer section ---------- */

  function profileSection(contactId) {
    const list = (crm().getBundle().consultations || []).filter((c) => c.contactId === contactId);
    const s = settings();
    const owner = isOwner();
    const rows = list
      .map((c) => {
        const summary = owner && c.notes?.summary ? `<span class="meta">${esc(c.notes.summary)}</span>` : '';
        return `<div class="pay-row">
          <div><button type="button" class="link-btn" data-consult-open="${esc(c.id)}"><strong>${esc(fmt(c.startAt, s.timezone))}</strong></button>
          <span class="meta">${esc((c.brief?.lookingFor || '').slice(0, 120))}</span>${summary}</div>
          <div>${statusChip(c.status)}</div>
          <div>${owner && ['confirmed', 'in_progress', 'completed', 'no_show'].includes(c.status) ? `<button type="button" class="btn btn-sm" data-consult-room="${esc(c.id)}">Room</button>` : ''}</div>
        </div>`;
      })
      .join('');
    return `<section class="profile-section">
      <p class="section-kicker">Consultations (${list.length})</p>
      ${rows || '<p class="meta">None yet.</p>'}
    </section>`;
  }

  /* ---------- deep links ---------- */

  function handleDeepLink() {
    const params = new URLSearchParams(location.search);
    const consult = params.get('consult');
    const contact = params.get('contact');
    if (!consult && !contact) return;
    try {
      const u = new URL(location.href);
      u.searchParams.delete('consult');
      u.searchParams.delete('contact');
      history.replaceState({}, '', u.pathname + u.search + u.hash);
    } catch (_) {}
    if (consult && /^k_[0-9a-f]{16}$/.test(consult)) {
      if (isOwner()) openRoom(consult);
      else openConsult(consult);
    } else if (contact) {
      crm().showView('contacts');
      crm().openContact(contact);
    }
  }

  /* ---------- events ---------- */

  document.addEventListener('click', (e) => {
    const t = e.target;
    const hit = (sel) => t.closest(sel);
    let el;
    if ((el = hit('[data-cal-week]'))) {
      const n = Number(el.dataset.calWeek);
      if (!n) weekStart = '';
      else {
        const d = new Date(`${weekStart}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() + n);
        weekStart = d.toISOString().slice(0, 10);
      }
      renderCalendar();
    } else if ((el = hit('[data-cal-book]'))) {
      formBook({startAt: el.dataset.calBook});
    } else if ((el = hit('[data-book-consult]'))) {
      formBook({contactId: el.dataset.bookConsult});
    } else if ((el = hit('[data-book-discovery]'))) {
      formBook({contactId: el.dataset.bookDiscovery, kind: 'discovery'});
    } else if ((el = hit('[data-send-info]'))) {
      formSendInfo({contactId: el.dataset.sendInfo});
    } else if ((el = hit('[data-consult-open]'))) {
      openConsult(el.dataset.consultOpen);
    } else if ((el = hit('[data-consult-room]'))) {
      openRoom(el.dataset.consultRoom);
    } else if ((el = hit('[data-consult-paylink]'))) {
      copyPayLink(el.dataset.consultPaylink).catch((err) => crm().showToast(say(err)));
    } else if ((el = hit('[data-consult-markpaid]'))) {
      markPaidFlow(el.dataset.consultMarkpaid);
    } else if ((el = hit('[data-consult-move]'))) {
      formReschedule(el.dataset.consultMove).catch((err) => crm().showToast(say(err)));
    } else if ((el = hit('[data-consult-cancel]'))) {
      cancelFlow(el.dataset.consultCancel).catch((err) => crm().showToast(say(err)));
    } else if ((el = hit('[data-cal-block]'))) {
      formBlock();
    } else if ((el = hit('[data-cal-unblock]'))) {
      removeBlock(el.dataset.calUnblock);
    } else if (t.id === 'btn-book-consult') {
      formBook({});
    } else if (t.id === 'btn-book-discovery') {
      formBook({kind: 'discovery'});
    } else if (t.id === 'btn-consult-settings') {
      formSettings();
    } else if (t.id === 'btn-consult-test') {
      testBriefing();
    }
  });

  function onShow(name) {
    if (name !== 'consult') flushRoom();
    if (name === 'calendar') {
      const owner = isOwner();
      ['btn-consult-settings', 'btn-consult-test'].forEach((bid) => {
        if ($(bid)) $(bid).hidden = !owner;
      });
      renderCalendar();
    }
    if (name === 'consult' && !room) crm().showView('calendar', {replace: true});
  }

  window.T3KNO_CAL = {renderCalendar, onShow, formBook, formSendInfo, openConsult, openRoom, profileSection, handleDeepLink, sayError: say};
})();
