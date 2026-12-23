/**
 * T3kNo-Logic Solutions — public sales desk
 */
(function () {
  'use strict';

  function cfg() {
    return window.T3KNO_CONFIG || {};
  }

  const CART_STORAGE_KEY = 't3kno_solutions_estimator_cart';
  const THEME_STORAGE_KEY = 't3kno_solutions_theme';
  const SERVICES = () => (window.T3KNO_SOLUTIONS && window.T3KNO_SOLUTIONS.SERVICES) || [];
  const CATEGORIES = () => (window.T3KNO_SOLUTIONS && window.T3KNO_SOLUTIONS.CATEGORIES) || [];
  const PACKAGES = () => (window.T3KNO_SOLUTIONS && window.T3KNO_SOLUTIONS.PACKAGES) || [];

  const DEMO_LEADS = [
    { client: 'Aegis Security Group', email: 'contact@aegis-sec.io', service: 'ICP Canister Architecture & Deployment', value: 2800, status: 'Active', date: '2026-10-12' },
    { client: 'Neos Commerce Ltd', email: 'dev@neos.shop', service: 'Turnkey Print-On-Demand Store Engine', value: 1750, status: 'Retainer', date: '2026-09-28' },
    { client: 'VaporSynth Audio', email: 'alex@vaporsynth.fm', service: 'Custom AI Agent Deployment (ElizaOS)', value: 3200, status: 'Queued', date: '2026-10-16' },
  ];

  let currentTab = 'catalog';
  let currentCategory = 'web';
  let activePackage = null;
  let cart = new Set();
  let bookStep = 1;
  let pendingServices = [];
  let selectedSlot = '09:00 UTC';
  let lastBriefSent = false;
  /** @type {'care'|'turnkey'|null} */
  let blackFridayPath = null;

  function bfCampaign() {
    return cfg().BLACK_FRIDAY_2026 || null;
  }

  function isBlackFridayActive() {
    const c = bfCampaign();
    if (!c || c.ENABLED === false) return false;
    const now = Date.now();
    const start = Date.parse(c.START_ISO || '');
    const end = Date.parse(c.END_ISO || '');
    if (Number.isNaN(start) || Number.isNaN(end)) return false;
    return now >= start && now <= end;
  }

  function contactEmail() {
    return cfg().CONTACT_EMAIL || 'hello@bonsaios.app';
  }
  function contactPhone() {
    return cfg().CONTACT_PHONE || '+19092765764';
  }
  function contactPhoneDisplay() {
    return cfg().CONTACT_PHONE_DISPLAY || '(909) 276-5764';
  }

  function opsEnabled() {
    return new URLSearchParams(location.search).get('ops') === '1';
  }

  function loadCart() {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (raw) cart = new Set(JSON.parse(raw));
    } catch (_) {
      cart = new Set();
    }
  }

  function saveCart() {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(Array.from(cart)));
  }

  function money(n) {
    return '$' + Number(n || 0).toLocaleString();
  }

  function selectedServices() {
    return SERVICES().filter((s) => cart.has(s.id));
  }

  function maxLeadDays(list) {
    let max = 0;
    list.forEach((s) => {
      const d = parseInt(String(s.time), 10) || 0;
      if (d > max) max = d;
    });
    return max ? max + 2 : 0;
  }

  function packagePrice(pkg) {
    return pkg.serviceIds.reduce((sum, id) => {
      const s = SERVICES().find((x) => x.id === id);
      return sum + (s ? s.price : 0);
    }, 0);
  }

  function track(eventName, props) {
    try {
      if (typeof window.plausible === 'function') {
        window.plausible(eventName, props ? { props } : undefined);
      }
    } catch (_) {}
  }

  function showToast(message) {
    const container = document.getElementById('toast-container');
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

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function switchTab(tabId) {
    if (tabId === 'ops' && !opsEnabled()) {
      showToast('Ops demo is gated. Use ?ops=1');
      return;
    }
    currentTab = tabId;
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      const match = panel.id === 'tab-' + tabId;
      panel.classList.toggle('is-active', match);
      if (panel.id === 'tab-ops') panel.hidden = !opsEnabled() || !match;
    });
    document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
      const tabActive = tabId === 'catalog'
        ? btn.dataset.tab === 'catalog' && currentCategory === 'all'
        : btn.dataset.tab === tabId;
      btn.classList.toggle('is-active', tabActive);
    });
    document.querySelectorAll('.nav-btn[data-filter-cat]').forEach((btn) => {
      btn.classList.toggle(
        'is-active',
        tabId === 'catalog' && btn.dataset.filterCat === currentCategory
      );
    });
    if (tabId === 'estimator') {
      renderPackages();
      renderEstimator();
    }
    if (tabId === 'ops') renderOps();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.getElementById('mobile-nav')?.classList.remove('is-open');
  }

  function toggleMobileNav() {
    document.getElementById('mobile-nav')?.classList.toggle('is-open');
  }

  function catLabel(id) {
    const found = CATEGORIES().find((c) => c.id === id);
    return found ? found.label : id;
  }

  function renderPackages() {
    const hosts = [
      document.getElementById('package-bar'),
      document.getElementById('package-bar-est'),
    ].filter(Boolean);

    const html = PACKAGES()
      .map((pkg) => {
        const total = packagePrice(pkg);
        const active = activePackage === pkg.id ? ' is-active' : '';
        const highlight = pkg.highlight ? ' is-highlight' : '';
        return `
        <button type="button" class="pkg-card${active}${highlight}" data-package="${pkg.id}">
          <strong>${escapeHtml(pkg.name)}</strong>
          <div class="pkg-blurb">${escapeHtml(pkg.blurb)}</div>
          <div class="pkg-meta">${pkg.serviceIds.length} services · from ${money(total)}</div>
        </button>`;
      })
      .join('');

    hosts.forEach((h) => {
      h.innerHTML = html || '';
    });
  }

  function applyPackage(pkgId) {
    const pkg = PACKAGES().find((p) => p.id === pkgId);
    if (!pkg) return;
    activePackage = pkgId;
    cart = new Set(pkg.serviceIds);
    saveCart();
    updateCartBadge();
    renderPackages();
    renderCatalog();
    renderEstimator();
    track('PackageSelect', { package: pkgId });
    showToast(`${pkg.name} package loaded into estimator.`);
    switchTab('estimator');
  }

  function filterToCategory(catId) {
    currentCategory = catId || 'all';
    switchTab('catalog');
    renderCategoryButtons();
    renderCatalog();
    track('CategoryFilter', { cat: currentCategory, source: 'path' });
    const toolbar = document.querySelector('#tab-catalog .toolbar') || document.getElementById('catalog-grid');
    toolbar?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('mobile-nav')?.classList.remove('is-open');
  }

  function renderCategoryButtons() {
    const host = document.getElementById('cat-filters');
    if (!host) return;
    const total = SERVICES().length;
    host.innerHTML = CATEGORIES()
      .map((c) => {
        const count =
          c.id === 'all' ? total : SERVICES().filter((s) => s.cat === c.id).length;
        const label =
          c.id === 'all' ? `${c.label} (${count})` : `${c.label} (${count})`;
        return `<button type="button" class="cat-btn${
          currentCategory === c.id ? ' is-active' : ''
        }" data-cat="${c.id}">${escapeHtml(label)}</button>`;
      })
      .join('');
  }

  function relatedHtml(s) {
    if (!s.related || !s.related.length) return '';
    return `<div class="related-links">${s.related
      .map(
        (r) =>
          `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(
            r.label
          )}</a>`
      )
      .join('')}</div>`;
  }

  function serviceCardHtml(s, index) {
    const inCart = cart.has(s.id);
    const badges = [
      s.featured ? '<span class="featured-pill">Popular</span>' : '',
      s.auto ? '<span class="badge-auto">Faster turnaround</span>' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const plain = s.summary || s.desc;
    const tech =
      s.summary && s.desc && s.desc !== s.summary
        ? `<p class="service-tech">${escapeHtml(s.desc)}</p>`
        : '';
    return `
      <article class="service-card${s.featured ? ' is-featured' : ''}" style="--i:${index}">
        ${badges}
        <div>
          <div class="service-cat">${escapeHtml(catLabel(s.cat))}</div>
          <h3 class="service-title">${escapeHtml(s.title)}</h3>
          <p class="service-desc">${escapeHtml(plain)}</p>
          ${tech}
          ${relatedHtml(s)}
        </div>
        <div class="service-foot">
          <div>
            <span class="price-label">From</span>
            <span class="price">${money(s.price)}</span>
            <div class="price-label" style="margin-top:0.2rem">${escapeHtml(s.time)}</div>
          </div>
          <div class="card-actions">
            <button type="button" class="icon-btn${inCart ? ' is-on' : ''}" data-toggle-cart="${s.id}" title="Add to scope builder" aria-label="Toggle scope builder">+</button>
            <button type="button" class="btn btn-primary" data-book="${s.id}">Book</button>
          </div>
        </div>
      </article>`;
  }

  function renderCatalog() {
    const grid = document.getElementById('catalog-grid');
    const searchEl = document.getElementById('service-search');
    const autoEl = document.getElementById('autopilot-toggle');
    if (!grid) return;

    const q = (searchEl && searchEl.value.trim().toLowerCase()) || '';
    const autoOnly = autoEl && autoEl.checked;

    let filtered = SERVICES().filter((s) => {
      if (s.proposed) return false; // SOW/ops drafts — not public cold-call menu
      const matchCat = currentCategory === 'all' || s.cat === currentCategory;
      const hay = [s.title, s.summary || '', s.desc, catLabel(s.cat)].join(' ').toLowerCase();
      const matchSearch = !q || hay.includes(q);
      return matchCat && matchSearch && (autoOnly ? s.auto : true);
    });

    filtered = filtered.slice().sort((a, b) => {
      if (currentCategory === 'all' || currentCategory === 'web') {
        const af = a.featured ? 1 : 0;
        const bf = b.featured ? 1 : 0;
        if (bf !== af) return bf - af;
        if (a.cat === 'web' && b.cat !== 'web') return -1;
        if (b.cat === 'web' && a.cat !== 'web') return 1;
      }
      return 0;
    });

    const metaCount = document.getElementById('meta-showing');
    if (metaCount) metaCount.textContent = String(filtered.length);

    const introEl = document.getElementById('catalog-lane-intro');
    if (introEl) {
      const cat = CATEGORIES().find((c) => c.id === currentCategory);
      introEl.textContent = (cat && cat.intro) || '';
      introEl.hidden = !introEl.textContent;
    }

    if (!filtered.length) {
      grid.className = 'catalog-grid';
      grid.innerHTML = `
        <div class="empty-state panel">
          <p>No services match these filters.</p>
          <button type="button" class="btn btn-ghost" id="reset-filters" style="margin-top:0.75rem">Reset filters</button>
        </div>`;
      document.getElementById('reset-filters')?.addEventListener('click', () => {
        if (searchEl) searchEl.value = '';
        if (autoEl) autoEl.checked = false;
        currentCategory = 'web';
        renderCategoryButtons();
        renderCatalog();
      });
      return;
    }

    const groupAll = currentCategory === 'all' && !q;

    if (groupAll) {
      grid.className = 'catalog-groups';
      const order = CATEGORIES()
        .filter((c) => c.id !== 'all')
        .map((c) => c.id);
      let cardIndex = 0;
      grid.innerHTML = order
        .map((catId) => {
          const items = filtered.filter((s) => s.cat === catId);
          if (!items.length) return '';
          const cat = CATEGORIES().find((c) => c.id === catId) || { label: catId, intro: '' };
          const cards = items.map((s) => serviceCardHtml(s, cardIndex++)).join('');
          return `
            <section class="catalog-group" id="lane-${escapeHtml(catId)}" aria-labelledby="lane-title-${escapeHtml(catId)}">
              <header class="catalog-group-head">
                <div>
                  <h2 class="catalog-group-title" id="lane-title-${escapeHtml(catId)}">${escapeHtml(cat.label)}</h2>
                  ${cat.intro ? `<p class="catalog-group-intro">${escapeHtml(cat.intro)}</p>` : ''}
                </div>
                <button type="button" class="btn btn-ghost" data-filter-cat="${escapeHtml(catId)}">View lane only</button>
              </header>
              <div class="catalog-grid">${cards}</div>
            </section>`;
        })
        .join('');
      return;
    }

    grid.className = 'catalog-grid';
    grid.innerHTML = filtered.map((s, i) => serviceCardHtml(s, i)).join('');
  }

  function toggleCart(id) {
    activePackage = null;
    if (cart.has(id)) cart.delete(id);
    else cart.add(id);
    saveCart();
    renderPackages();
    renderCatalog();
    if (currentTab === 'estimator') renderEstimator();
    updateCartBadge();
  }

  function clearCart() {
    activePackage = null;
    cart.clear();
    saveCart();
    renderPackages();
    renderCatalog();
    renderEstimator();
    updateCartBadge();
  }

  function updateCartBadge() {
    const badge = document.getElementById('cart-badge');
    if (badge) badge.textContent = String(cart.size);
  }

  function renderEstimator() {
    const list = document.getElementById('estimator-list');
    const cartHost = document.getElementById('estimator-cart');
    const totalEl = document.getElementById('est-total');
    const timeEl = document.getElementById('est-time');
    const proceed = document.getElementById('btn-estimator-proceed');
    const countBadge = document.getElementById('summary-count');
    if (!list) return;

    list.innerHTML = SERVICES()
      .map((s) => {
        const checked = cart.has(s.id);
        return `
        <label class="est-row${checked ? ' is-checked' : ''}">
          <div style="display:flex;gap:0.75rem;align-items:flex-start;flex:1;min-width:0">
            <input type="checkbox" data-est-toggle="${s.id}" ${checked ? 'checked' : ''} />
            <div>
              <div class="est-row-title">${escapeHtml(s.title)}</div>
              <div class="est-row-desc">${escapeHtml(s.desc)}</div>
            </div>
          </div>
          <div class="est-row-meta">
            <div style="color:var(--accent);font-weight:700">${money(s.price)}</div>
            <div style="color:var(--muted)">${escapeHtml(s.time)}</div>
          </div>
        </label>`;
      })
      .join('');

    const selected = selectedServices();
    if (countBadge) countBadge.textContent = `${selected.length} selected`;

    if (!selected.length) {
      if (cartHost) {
        cartHost.innerHTML =
          '<div class="cart-empty">No services selected. Use a package or check boxes.</div>';
      }
      if (totalEl) totalEl.textContent = '$0';
      if (timeEl) timeEl.textContent = '—';
      if (proceed) proceed.disabled = true;
      return;
    }

    let total = 0;
    if (cartHost) {
      cartHost.innerHTML = selected
        .map((s) => {
          total += s.price;
          return `
          <div class="cart-item">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(s.title)}</span>
            <span style="display:flex;gap:0.5rem;align-items:center;flex-shrink:0">
              <span style="color:var(--accent)">${money(s.price)}</span>
              <button type="button" class="icon-btn" data-toggle-cart="${s.id}" style="width:1.5rem;height:1.5rem;font-size:0.7rem" aria-label="Remove">×</button>
            </span>
          </div>`;
        })
        .join('');
    } else {
      total = selected.reduce((sum, s) => sum + s.price, 0);
    }

    if (totalEl) totalEl.textContent = money(total);
    if (timeEl) timeEl.textContent = `Est. ${maxLeadDays(selected)} business days`;
    if (proceed) proceed.disabled = false;
  }

  function prefillBlackFridayCare() {
    blackFridayPath = 'care';
    cart = new Set(['web-6', 'web-7', 'ecom-5']);
    saveCart();
    activePackage = null;
    const notes = document.getElementById('ob-notes');
    if (notes && !notes.value.trim()) {
      notes.value =
        'Black Friday Path A: $0 setup on domain/go-live + forms + 3 months Managed Web & Email Care. Confirm pass-through exclusions in SOW.';
    }
    renderCatalog();
    renderEstimator();
    updateCartBadge();
    openBookModal(selectedServices());
  }

  function prefillBlackFridayTurnkey() {
    blackFridayPath = 'turnkey';
    cart = new Set();
    saveCart();
    activePackage = null;
    const notes = document.getElementById('ob-notes');
    if (notes) {
      notes.value =
        'Black Friday Path B: $100 off one-time turnkey build (ICP / Shopify / agents). List must-ship deliverables for SOW.';
    }
    renderCatalog();
    renderEstimator();
    updateCartBadge();
    const starter =
      SERVICES().find((s) => s.id === 'web3-1') ||
      SERVICES().find((s) => s.id === 'web-4') ||
      SERVICES()[0];
    openBookModal(starter ? [starter] : null);
  }

  function initExecutivePromo() {
    const band = document.getElementById('exec-promo');
    const faq = document.getElementById('exec-faq');
    if (!isBlackFridayActive()) {
      band?.setAttribute('hidden', '');
      faq?.setAttribute('hidden', '');
      return;
    }
    band?.removeAttribute('hidden');
    faq?.removeAttribute('hidden');
    const c = bfCampaign();
    const slotsEl = document.getElementById('exec-promo-slots');
    if (slotsEl && c) slotsEl.textContent = String(c.SLOTS_REMAINING ?? c.SLOTS_TOTAL ?? 5);
    const heroStatus = document.querySelector('.hero-status');
    if (heroStatus) {
      heroStatus.innerHTML =
        '<span class="status-pip"></span> Black Friday — executive onboarding · Cyber Monday cutoff';
    }
    document.getElementById('exec-promo-care')?.addEventListener('click', () => {
      prefillBlackFridayCare();
      track('BlackFridayPathA');
    });
    document.getElementById('exec-promo-turnkey')?.addEventListener('click', () => {
      prefillBlackFridayTurnkey();
      track('BlackFridayPathB');
    });
    document.getElementById('exec-promo-faq')?.addEventListener('click', () => {
      faq?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (faq && !faq.open) faq.open = true;
    });
    const desc = document.querySelector('meta[name="description"]');
    if (desc) {
      desc.setAttribute(
        'content',
        'Black Friday executive onboarding (5 slots, through Nov 30): $0 setup with Managed Web & Email Care, or $100 off turnkey builds. T3kNo-Logic Solutions.'
      );
    }
  }

  function openBookModal(services) {
    pendingServices = services && services.length ? services : selectedServices();
    if (!pendingServices.length) pendingServices = SERVICES().slice(0, 1);
    lastBriefSent = false;
    const done = document.getElementById('book-done');
    if (done) done.hidden = true;
    const deposit = document.getElementById('deposit-cta');
    if (deposit) deposit.hidden = true;

    setBookStep(1);
    renderBookStep1();
    setupKickoffUi();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dateEl = document.getElementById('ob-date');
    if (dateEl) dateEl.value = tomorrow.toISOString().split('T')[0];
    renderSlots();
    document.getElementById('book-modal')?.classList.add('is-open');
    track('BookOpen', { modules: pendingServices.length });
  }

  function closeBookModal() {
    document.getElementById('book-modal')?.classList.remove('is-open');
  }

  function setBookStep(n) {
    bookStep = n;
    document.querySelectorAll('.step').forEach((el) => {
      el.classList.toggle('is-active', el.id === 'book-step-' + n);
    });
    const num = document.getElementById('book-step-num');
    if (num) num.textContent = String(n);
    const bar = document.getElementById('book-progress');
    if (bar) bar.style.width = (n / 3) * 100 + '%';
  }

  function renderBookStep1() {
    const list = document.getElementById('book-scope-list');
    const totalEl = document.getElementById('book-total');
    const total = pendingServices.reduce((sum, s) => sum + s.price, 0);
    if (totalEl) totalEl.textContent = money(total);
    if (list) {
      list.innerHTML = pendingServices
        .map(
          (s) => `
        <div class="scope-item">
          <span><strong>${escapeHtml(s.title)}</strong><br/><span style="color:var(--muted);font-size:0.75rem">${escapeHtml(s.time)}</span></span>
          <span>${money(s.price)}</span>
        </div>`
        )
        .join('');
    }
  }

  function setupKickoffUi() {
    const calUrl = (cfg().CALENDLY_URL || '').trim();
    const calBlock = document.getElementById('calendly-block');
    const calLink = document.getElementById('calendly-link');
    const fallback = document.getElementById('slot-fallback');
    const copy = document.getElementById('book-step3-copy');

    if (calUrl && calBlock && calLink) {
      calBlock.hidden = false;
      calLink.href = calUrl;
      if (copy) {
        copy.textContent =
          'Book a free 15-minute discovery call on Calendly (new tab), then send the brief below. The $250 strategy consultation link appears after send.';
      }
      if (fallback) fallback.style.opacity = '0.85';
    } else if (calBlock) {
      calBlock.hidden = true;
    }
  }

  function renderSlots() {
    const host = document.getElementById('time-slots');
    if (!host) return;
    const slots = ['09:00 UTC', '11:30 UTC', '14:00 UTC', '16:30 UTC', '19:00 UTC'];
    if (!slots.includes(selectedSlot)) selectedSlot = slots[0];
    host.innerHTML = slots
      .map(
        (slot) =>
          `<button type="button" class="slot-btn${
            slot === selectedSlot ? ' is-selected' : ''
          }" data-slot="${slot}">${slot}</button>`
      )
      .join('');
  }

  function validateContact() {
    const name = document.getElementById('ob-name')?.value.trim();
    const email = document.getElementById('ob-email')?.value.trim();
    if (!name || !email) {
      showToast('Name and business email are required.');
      return false;
    }
    return true;
  }

  function buildBriefText() {
    const name = document.getElementById('ob-name').value.trim();
    const email = document.getElementById('ob-email').value.trim();
    const company = document.getElementById('ob-company').value.trim() || '—';
    const principal = document.getElementById('ob-principal').value.trim() || '—';
    const notes = document.getElementById('ob-notes').value.trim() || '—';
    const date = document.getElementById('ob-date').value || '—';
    const total = pendingServices.reduce((sum, s) => sum + s.price, 0);
    const cal = (cfg().CALENDLY_URL || '').trim();
    return [
      'T3kNo-Logic Solutions — Scope Brief',
      '=================================',
      '',
      `Contact: ${name}`,
      `Email: ${email}`,
      `Company / project: ${company}`,
      `Phone (desk): ${contactPhoneDisplay()}`,
      `Canopy / II principal (optional): ${principal}`,
      `Preferred kickoff: ${date} @ ${selectedSlot}`,
      cal ? `Calendly: ${cal}` : '',
      '',
      'Selected services:',
      ...pendingServices.map((s) => `  - ${s.title} (${s.time}) — ${money(s.price)}`),
      '',
      `Estimated total: ${money(total)}`,
      `Estimated lead time: ~${maxLeadDays(pendingServices)} business days`,
      '',
      'Notes:',
      notes,
      '',
      blackFridayPath && isBlackFridayActive()
        ? [
            'Black Friday 2026 executive allocation:',
            blackFridayPath === 'care'
              ? `Path A — $0 setup labor with ${bfCampaign().MANAGED_CARE_MONTHS || 3} mo Managed Web & Email Care (pass-through vendor costs excluded).`
              : `Path B — $${bfCampaign().TURNKEY_DISCOUNT_USD || 100} off one-time turnkey SOW (applied on signed invoice).`,
            `Slots: ${bfCampaign().SLOTS_REMAINING ?? '?'}/${bfCampaign().SLOTS_TOTAL ?? 5} remaining before Nov 30 cutoff.`,
            '',
          ].join('\n')
        : '',
      '— Generated by T3kNo-Logic Solutions sales desk (estimate only; not an invoice).',
    ]
      .filter((line) => line !== '')
      .join('\n');
  }

  function buildLeadPayload(brief, subject) {
    const name = document.getElementById('ob-name').value.trim();
    const email = document.getElementById('ob-email').value.trim();
    const company = document.getElementById('ob-company').value.trim();
    const principal = document.getElementById('ob-principal').value.trim();
    const notes = document.getElementById('ob-notes').value.trim();
    const date = document.getElementById('ob-date').value;
    return {
      _subject: subject,
      subject,
      name,
      email,
      company,
      principal,
      notes,
      kickoff: `${date} @ ${selectedSlot}`,
      modules: pendingServices.map((s) => s.title).join('; '),
      estimate: pendingServices.reduce((sum, s) => sum + s.price, 0),
      brief,
      phone_reply_to: contactPhoneDisplay(),
    };
  }

  /** Prefer Hydrogen intake on rwa.bonsaios.app; Formspree as secondary. */
  async function postLead(brief, subject) {
    const payload = buildLeadPayload(brief, subject);

    // 1) Hydrogen API (same-origin under /solutions, or absolute + CORS on solutions.bonsaios.app)
    try {
      const res = await fetch(cfg().LEAD_API_URL || '/api/solutions-lead', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        return { ok: true, via: data.via || 'api', delivered: data.delivered !== false };
      }
    } catch (err) {
      console.warn('solutions-lead api', err);
    }

    // 2) Direct Formspree when configured in config.js / config.local.js
    const id = (cfg().FORMSPREE_ID || '').trim();
    if (!id) return { ok: false, skipped: true };

    try {
      const res = await fetch(`https://formspree.io/f/${id}`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Formspree ' + res.status);
      return { ok: true, via: 'formspree', delivered: true };
    } catch (err) {
      console.warn(err);
      return { ok: false, error: err };
    }
  }

  function lookLikePrincipal(text) {
    const t = String(text || '').trim();
    return /^[a-z0-9-]{5,}$/i.test(t) && t.includes('-');
  }

  /**
   * Stripe Checkout for discovery retainer.
   * Card pay does NOT require a Canopy principal — email from the brief is enough.
   * If they pasted a principal, it is forwarded for optional ICP linkage.
   */
  function buildStripeDepositUrl() {
    const fixed = (cfg().STRIPE_DEPOSIT_URL || '').trim();
    if (fixed) return fixed;

    const bridge = String(cfg().STRIPE_BRIDGE_ORIGIN || 'https://stripe.bonsaios.app').replace(/\/$/, '');
    const product = cfg().STRIPE_DEPOSIT_PRODUCT || 'discovery_retainer';
    const email = (document.getElementById('ob-email')?.value || '').trim();
    const principal = (document.getElementById('ob-principal')?.value || '').trim();
    const u = new URL(bridge + '/checkout');
    u.searchParams.set('product', product);
    if (lookLikePrincipal(principal)) u.searchParams.set('principal', principal);
    if (email) u.searchParams.set('email', email);
    const success = (cfg().STRIPE_SUCCESS_URL || '').trim();
    const cancel = (cfg().STRIPE_CANCEL_URL || '').trim();
    if (success) u.searchParams.set('success_url', success);
    if (cancel) u.searchParams.set('cancel_url', cancel);
    return u.toString();
  }

  function showDepositCta() {
    const wrap = document.getElementById('deposit-cta');
    if (!wrap) return;
    wrap.hidden = false;
    const amt = document.getElementById('deposit-amount');
    if (amt) amt.textContent = String(cfg().DISCOVERY_RETAINER_USD || 250);
    const stripe = document.getElementById('deposit-stripe');
    const stripeUrl = buildStripeDepositUrl();
    const hint = document.getElementById('deposit-stripe-hint');
    if (stripe) {
      stripe.hidden = false;
      stripe.href = stripeUrl || '#';
      stripe.removeAttribute('aria-disabled');
      stripe.classList.remove('is-disabled');
    }
    if (hint) hint.hidden = true;
    const canopy = document.getElementById('deposit-canopy');
    if (canopy) canopy.href = cfg().CANOPY_URL || 'https://7h6n6-eqaaa-aaaau-ag6da-cai.icp0.io/';
  }

  function onDepositStripeClick(e) {
    track('DepositStripeClick');
    const url = buildStripeDepositUrl();
    const stripe = document.getElementById('deposit-stripe');
    if (url && stripe) {
      stripe.href = url;
      return;
    }
    e.preventDefault();
    showToast('Stripe checkout is temporarily unavailable — email hello@bonsaios.app or try again shortly.');
  }

  /** Primary sales CTA — open Stripe discovery without requiring the book modal first. */
  function startDiscoveryCheckout(source) {
    track('DiscoveryCtaClick', { source: source || 'unknown' });
    const url = buildStripeDepositUrl();
    if (!url) {
      showToast('Checkout unavailable — email hello@bonsaios.app');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function initCapacityNote() {
    const note = String(cfg().ONBOARDING_CAPACITY_NOTE || '').trim();
    const el = document.getElementById('hero-capacity');
    if (!el || !note) return;
    el.hidden = false;
    el.textContent = note;
  }

  function initStickySalesBar() {
    const bar = document.getElementById('sticky-sales-bar');
    if (!bar) return;
    const hero = document.querySelector('.hero');
    const sync = () => {
      const show = hero ? window.scrollY > Math.max(280, hero.offsetHeight * 0.55) : window.scrollY > 420;
      bar.hidden = !show;
      document.body.classList.toggle('has-sticky-sales', show);
    };
    window.addEventListener('scroll', sync, { passive: true });
    sync();
  }

  function scrollToPackages() {
    document.getElementById('packages')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleStripeReturnQuery() {
    const q = new URLSearchParams(location.search).get('stripe');
    if (!q) return;
    if (q === 'retainer_success') {
      showToast('$250 strategy consultation paid — thank you. We will confirm your session by email.');
      track('DepositStripeSuccess');
    } else if (q === 'retainer_cancel') {
      showToast('Stripe checkout canceled — consultation not charged.');
      track('DepositStripeCancel');
    }
    try {
      const u = new URL(location.href);
      u.searchParams.delete('stripe');
      history.replaceState({}, '', u.pathname + u.search + u.hash);
    } catch (_) {
      /* ignore */
    }
  }

  function markDone() {
    const done = document.getElementById('book-done');
    if (done) {
      done.hidden = false;
      const code = document.getElementById('done-email');
      if (code) code.textContent = contactEmail();
    }
    showDepositCta();
    lastBriefSent = true;
  }

  function printBriefPdf() {
    if (!validateContact()) {
      setBookStep(2);
      return;
    }
    const brief = buildBriefText();
    const host = document.getElementById('print-brief');
    if (host) {
      host.innerHTML = `<h1>T3kNo-Logic Solutions — Scope Brief</h1><pre>${escapeHtml(brief)}</pre>`;
    }
    track('BriefPdf');
    window.print();
  }

  async function submitLead(action) {
    if (!validateContact()) {
      setBookStep(2);
      return;
    }
    const brief = buildBriefText();
    const name = document.getElementById('ob-name').value.trim();
    const total = pendingServices.reduce((sum, s) => sum + s.price, 0);
    const subject = `Scope request: ${name} — ${money(total)}`;

    if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(brief);
        showToast('Brief copied to clipboard.');
      } catch (_) {
        fallbackCopy(brief);
      }
      track('BriefCopy');
      return;
    }

    if (action === 'download') {
      const blob = new Blob([brief], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 't3kno-solutions-scope-brief.txt';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Brief downloaded.');
      track('BriefDownload');
      return;
    }

    if (action === 'pdf') {
      printBriefPdf();
      return;
    }

    // Primary send: Formspree when configured. Never navigate this document to
    // mailto: (inside Oxygen iframes that yields Chrome "This content is blocked"
    // and destroys the Stripe retainer CTA). Always reveal pay CTA after send.
    if (action === 'send') {
      markDone();

      const lead = await postLead(brief, subject);
      if (lead.ok) {
        showToast(
          lead.delivered
            ? 'Brief sent to the desk. Ready for the $250 strategy consultation? The pay link is below.'
            : 'Brief received. The $250 strategy consultation pay link is below — also email hello@bonsaios.app if you want a copy on file.',
        );
        track(lead.via === 'formspree' ? 'BriefFormspree' : 'BriefApi');
        return;
      }

      try {
        await navigator.clipboard.writeText(brief);
      } catch (_) {
        fallbackCopy(brief);
      }

      const mailto =
        'mailto:' +
        encodeURIComponent(contactEmail()) +
        '?subject=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(brief);

      // Prefer a new top-level window so this desk page stays on-screen for Stripe.
      let opened = false;
      try {
        const w = window.open(mailto, '_blank', 'noopener,noreferrer');
        opened = Boolean(w);
      } catch (_) {
        opened = false;
      }
      if (!opened) {
        const a = document.createElement('a');
        a.href = mailto;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }

      showToast(
        'Brief copied. Email opened if your mail app allows it — the $250 strategy consultation link is below.',
      );
      track(lead.skipped ? 'BriefMailto' : 'BriefMailtoFallback');
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('Brief copied to clipboard.');
    } catch (_) {
      showToast('Copy failed — use Download instead.');
    }
    ta.remove();
  }

  function renderOps() {
    const host = document.getElementById('ops-tbody');
    if (!host) return;
    host.innerHTML = DEMO_LEADS.map(
      (l) => `
      <tr>
        <td><strong>${escapeHtml(l.client)}</strong><br/><span style="color:var(--muted)">${escapeHtml(l.email)}</span></td>
        <td>${escapeHtml(l.service)}</td>
        <td>${escapeHtml(l.status)}</td>
        <td>${money(l.value)}</td>
        <td>${escapeHtml(l.date)}</td>
      </tr>`
    ).join('');
  }

  function onClick(e) {
    const applyPkg = e.target.closest('[data-apply-pkg]');
    if (applyPkg && applyPkg.dataset.applyPkg) {
      applyPackage(applyPkg.dataset.applyPkg);
      return;
    }

    const filterCat = e.target.closest('[data-filter-cat]');
    if (filterCat && filterCat.dataset.filterCat) {
      filterToCategory(filterCat.dataset.filterCat);
      return;
    }

    const pkg = e.target.closest('[data-package]');
    if (pkg) {
      applyPackage(pkg.dataset.package);
      return;
    }

    const t = e.target.closest('[data-tab]');
    if (t && t.dataset.tab) {
      e.preventDefault();
      if (t.dataset.tab === 'catalog') currentCategory = 'all';
      switchTab(t.dataset.tab);
      if (t.dataset.tab === 'catalog') {
        renderCategoryButtons();
        renderCatalog();
      }
      return;
    }

    const cat = e.target.closest('[data-cat]');
    if (cat && cat.dataset.cat) {
      currentCategory = cat.dataset.cat;
      track('CategoryFilter', { cat: currentCategory });
      renderCategoryButtons();
      renderCatalog();
      document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.tab === 'catalog' && currentCategory === 'all');
      });
      document.querySelectorAll('.nav-btn[data-filter-cat]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.filterCat === currentCategory);
      });
      return;
    }

    const toggle = e.target.closest('[data-toggle-cart]');
    if (toggle) {
      toggleCart(toggle.dataset.toggleCart);
      return;
    }

    const book = e.target.closest('[data-book]');
    if (book) {
      const svc = SERVICES().find((s) => s.id === book.dataset.book);
      if (svc) {
        track('BookClick', { service: svc.id, cat: svc.cat });
        openBookModal([svc]);
      }
      return;
    }

    const est = e.target.closest('[data-est-toggle]');
    if (est) {
      toggleCart(est.dataset.estToggle);
      return;
    }

    const slot = e.target.closest('[data-slot]');
    if (slot) {
      selectedSlot = slot.dataset.slot;
      renderSlots();
    }
  }

  function injectPlausible() {
    const domain = (cfg().PLAUSIBLE_DOMAIN || '').trim();
    if (!domain) return;
    if (document.querySelector('script[data-t3kno-plausible]')) return;
    const s = document.createElement('script');
    s.defer = true;
    s.dataset.domain = domain;
    s.dataset.t3knoPlausible = '1';
    s.src = 'https://plausible.io/js/script.js';
    document.head.appendChild(s);
  }

  function loadLocalConfig() {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'config.local.js';
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }

  function wireContactUi() {
    const emailDisplay = document.getElementById('contact-email-display');
    if (emailDisplay) emailDisplay.textContent = contactEmail();
    const footerMail = document.getElementById('footer-mail');
    if (footerMail) footerMail.href = 'mailto:' + contactEmail();

    const phoneDisplay = document.getElementById('contact-phone-display');
    if (phoneDisplay) phoneDisplay.textContent = contactPhoneDisplay();
    const footerPhone = document.getElementById('footer-phone');
    if (footerPhone) {
      footerPhone.href = 'tel:' + contactPhone();
      footerPhone.setAttribute('aria-label', 'Call ' + contactPhoneDisplay());
    }
  }

  function getTheme() {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') return stored;
    } catch (_) {}
    return 'dark';
  }

  function syncThemeToggle(theme) {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const next = theme === 'dark' ? 'light' : 'dark';
    btn.setAttribute('aria-label', 'Switch to ' + next + ' mode');
    btn.setAttribute('title', 'Switch to ' + next + ' mode');
    btn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
  }

  function applyTheme(theme, opts) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch (_) {}
    syncThemeToggle(next);
    if (!opts || !opts.silent) track('ThemeToggle', { theme: next });
  }

  function toggleTheme() {
    applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
  }

  async function init() {
    await loadLocalConfig();
    injectPlausible();
    wireContactUi();
    applyTheme(getTheme(), { silent: true });
    loadCart();
    updateCartBadge();

    const autoCount = SERVICES().filter((s) => s.auto).length;
    const metaTotal = document.getElementById('meta-total');
    const metaAuto = document.getElementById('meta-auto');
    if (metaTotal) metaTotal.textContent = String(SERVICES().length);
    if (metaAuto) metaAuto.textContent = String(autoCount);

    renderPackages();
    renderCategoryButtons();
    renderCatalog();
    renderEstimator();

    document.addEventListener('click', onClick);

    document.getElementById('service-search')?.addEventListener('input', () => renderCatalog());
    document.getElementById('autopilot-toggle')?.addEventListener('change', () => renderCatalog());
    document.getElementById('menu-toggle')?.addEventListener('click', toggleMobileNav);
    document.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);

    document.getElementById('brand-btn')?.addEventListener('click', () => {
      currentCategory = 'all';
      switchTab('catalog');
      renderCategoryButtons();
      renderCatalog();
    });
    document.getElementById('cta-catalog')?.addEventListener('click', () => {
      currentCategory = 'all';
      switchTab('catalog');
      renderCategoryButtons();
      renderCatalog();
      document.getElementById('catalog-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    document.getElementById('cta-estimator')?.addEventListener('click', () => switchTab('estimator'));
    const openBook = () => openBookModal(cart.size ? selectedServices() : null);
    document.getElementById('cta-book')?.addEventListener('click', openBook);
    document.getElementById('cta-book-hero')?.addEventListener('click', openBook);
    document.getElementById('cta-sprint')?.addEventListener('click', () => {
      const sprint = SERVICES().find((svc) => svc.id === 'sprint-72h');
      track('SprintClaim', {});
      openBookModal(sprint ? [sprint] : null);
    });
    document.getElementById('cta-discovery')?.addEventListener('click', () => startDiscoveryCheckout('header'));
    document.getElementById('cta-discovery-mobile')?.addEventListener('click', () => startDiscoveryCheckout('mobile'));
    document.getElementById('cta-discovery-hero')?.addEventListener('click', () => startDiscoveryCheckout('hero'));
    document.getElementById('cta-discovery-packages')?.addEventListener('click', () => startDiscoveryCheckout('packages'));
    document.getElementById('cta-discovery-sticky')?.addEventListener('click', () => startDiscoveryCheckout('sticky'));
    document.querySelectorAll('[data-scroll="packages"]').forEach((el) => {
      el.addEventListener('click', scrollToPackages);
    });
    document.getElementById('path-websites')?.addEventListener('click', () => filterToCategory('web'));

    document.getElementById('clear-cart')?.addEventListener('click', clearCart);
    document.getElementById('btn-estimator-proceed')?.addEventListener('click', () => {
      openBookModal(selectedServices());
    });

    document.getElementById('close-book')?.addEventListener('click', closeBookModal);
    document.getElementById('book-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'book-modal') closeBookModal();
    });

    document.getElementById('book-to-2')?.addEventListener('click', () => setBookStep(2));
    document.getElementById('book-back-1')?.addEventListener('click', () => setBookStep(1));
    document.getElementById('book-to-3')?.addEventListener('click', () => {
      if (validateContact()) setBookStep(3);
    });
    document.getElementById('book-back-2')?.addEventListener('click', () => setBookStep(2));

    document.getElementById('book-copy')?.addEventListener('click', () => submitLead('copy'));
    document.getElementById('book-download')?.addEventListener('click', () => submitLead('download'));
    document.getElementById('book-pdf')?.addEventListener('click', () => submitLead('pdf'));
    document.getElementById('book-submit')?.addEventListener('click', () => submitLead('send'));

    document.getElementById('deposit-stripe')?.addEventListener('click', onDepositStripeClick);
    document.getElementById('deposit-canopy')?.addEventListener('click', () => track('DepositCanopyClick'));
    document.getElementById('calendly-link')?.addEventListener('click', () => track('CalendlyClick'));
    document.getElementById('ob-principal')?.addEventListener('input', () => {
      if (lastBriefSent) showDepositCta();
    });

    handleStripeReturnQuery();
    initExecutivePromo();
    initCapacityNote();
    initStickySalesBar();

    if (opsEnabled() && location.hash === '#ops') switchTab('ops');
    else switchTab('catalog');

    // Email links land people on the right step: ?start=call | sprint | consult
    const start = new URLSearchParams(location.search).get('start');
    if (start) track('EmailStart', { start });
    if (start === 'call') openBook();
    else if (start === 'sprint') document.getElementById('cta-sprint')?.click();
    else if (start === 'consult') {
      const btn = document.getElementById('cta-discovery-packages') || document.getElementById('cta-discovery-hero');
      if (btn) {
        btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        btn.classList.add('is-spotlit');
        setTimeout(() => btn.focus({ preventScroll: true }), 600);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
