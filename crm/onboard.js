(function () {
  'use strict';

  const API = 'https://stripe.bonsaios.app/solutions-crm/onboard';
  const FIELDS = [
    'businessName',
    'contactName',
    'email',
    'phone',
    'whatBusinessDoes',
    'goals',
    'brandingNotes',
    'logoNotes',
    'colors',
    'imagesNotes',
    'exampleSites',
    'domainHosting',
    'socialLinks',
    'contentNeeds',
    'launchDate',
    'decisionMaker',
  ];

  function $(id) {
    return document.getElementById(id);
  }

  function tokenFromUrl() {
    try {
      return new URLSearchParams(location.search).get('t') || '';
    } catch (_) {
      return '';
    }
  }

  function setError(msg) {
    const el = $('onboard-error');
    if (el) el.textContent = msg || '';
  }

  function fillForm(fields) {
    for (const k of FIELDS) {
      const el = $('f-' + k);
      if (el) el.value = fields[k] || '';
    }
  }

  function readForm() {
    const fields = {};
    for (const k of FIELDS) {
      const el = $('f-' + k);
      fields[k] = el ? el.value.trim() : '';
    }
    return fields;
  }

  function setProgress(pct) {
    const wrap = $('onboard-progress');
    const bar = $('onboard-progress-bar');
    const label = $('onboard-progress-label');
    if (!wrap) return;
    wrap.hidden = false;
    const n = Math.max(0, Math.min(100, Number(pct) || 0));
    if (bar) bar.style.width = n + '%';
    if (label) label.textContent = n + '% complete';
  }

  function showSubmitted(data) {
    $('onboard-form').hidden = true;
    $('onboard-done').hidden = false;
    $('onboard-lead').textContent = 'Submitted' + (data.submittedAt ? ' · ' + String(data.submittedAt).slice(0, 10) : '');
    setProgress(100);
  }

  async function load() {
    const token = tokenFromUrl();
    if (!token) {
      setError('Missing invite link. Open the URL from your welcome email.');
      return;
    }
    const res = await fetch(API + '?token=' + encodeURIComponent(token), {
      headers: {Accept: 'application/json'},
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      setError(data.error || 'Invalid or expired invite link.');
      return;
    }
    $('onboard-title').textContent = data.dealTitle
      ? 'Onboarding · ' + data.dealTitle
      : 'Project questionnaire';
    $('onboard-lead').textContent = data.contactName
      ? 'Hi ' + data.contactName + ' — tell us about the project so we can kick off cleanly.'
      : 'Tell us about the project so we can kick off cleanly.';
    fillForm(data.fields || {});
    setProgress(data.completionPct || 0);
    if (data.status === 'submitted') {
      showSubmitted(data);
      return;
    }
    $('onboard-form').hidden = false;
  }

  async function save({submit}) {
    setError('');
    const token = tokenFromUrl();
    const res = await fetch(API, {
      method: 'POST',
      headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
      body: JSON.stringify({token, fields: readForm(), submit: Boolean(submit)}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      setError(
        data.error && String(data.error).startsWith('required_')
          ? 'Please fill required fields marked *.'
          : data.error || 'Save failed',
      );
      return;
    }
    setProgress(data.completionPct || 0);
    if (data.status === 'submitted') showSubmitted(data);
    else {
      const lead = $('onboard-lead');
      if (lead) lead.textContent = submit ? 'Submitted.' : 'Draft saved — you can return to this link anytime.';
    }
  }

  $('btn-save-draft')?.addEventListener('click', () => {
    save({submit: false}).catch((e) => setError(String(e.message || e)));
  });
  $('onboard-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    save({submit: true}).catch((err) => setError(String(err.message || err)));
  });

  load().catch((e) => setError(String(e.message || e)));
})();
