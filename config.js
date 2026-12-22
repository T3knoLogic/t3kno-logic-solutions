/**
 * Public integration config for T3kNo-Logic Solutions.
 * Override any key via config.local.js (gitignored) — see README.
 */
window.T3KNO_CONFIG = Object.assign(
  {
    CONTACT_EMAIL: 't3k@t3kno-logic.xyz',
    CONTACT_PHONE: '+19092765764',
    CONTACT_PHONE_DISPLAY: '(909) 276-5764',

    /** Lead intake (Hydrogen route). Standalone host must use the absolute storefront URL. */
    LEAD_API_URL: '/api/solutions-lead',

    /** Formspree form id — https://formspree.io (e.g. "xyzabcde"). Empty = mailto-only. */
    FORMSPREE_ID: '',

    /** Calendly scheduling URL. Empty = date/slot picker only. */
    CALENDLY_URL: '',

    /**
     * Discovery retainer ($250) via existing stripe.bonsaios.app bridge.
     * Card checkout does not require a Canopy principal (email is enough).
     * Leave STRIPE_DEPOSIT_URL empty to auto-build; or set a fixed Payment Link.
     */
    STRIPE_BRIDGE_ORIGIN: 'https://stripe.bonsaios.app',
    STRIPE_DEPOSIT_PRODUCT: 'discovery_retainer',
    STRIPE_DEPOSIT_URL: '',
    STRIPE_SUCCESS_URL:
      'https://solutions.bonsaios.app/index.html?stripe=retainer_success',
    STRIPE_CANCEL_URL:
      'https://solutions.bonsaios.app/index.html?stripe=retainer_cancel',
    DISCOVERY_RETAINER_USD: 250,
    CANOPY_URL: 'https://7h6n6-eqaaa-aaaau-ag6da-cai.icp0.io/',

    /** Plausible analytics domain (e.g. "solutions.t3kno-logic.xyz"). Empty = off. */
    PLAUSIBLE_DOMAIN: '',

    /**
     * Black Friday 2026 — executive onboarding (Nov 23–30).
     * Update SLOTS_REMAINING when a slot is paid; set ENABLED false after Cyber Monday.
     */
    /**
     * Black Friday 2026 — ended Cyber Monday. Keep false for evergreen sales.
     * Capacity note is separate (ONBOARDING_CAPACITY_NOTE).
     */
    BLACK_FRIDAY_2026: {
      ENABLED: false,
      START_ISO: '2026-11-23T00:00:00',
      END_ISO: '2026-11-30T23:59:59',
      SLOTS_TOTAL: 5,
      SLOTS_REMAINING: 0,
      SETUP_FEE_USD: 0,
      TURNKEY_DISCOUNT_USD: 100,
      MANAGED_CARE_MONTHS: 3,
    },

    /** Soft capacity line under hero (empty = hide). Keep honest. */
    ONBOARDING_CAPACITY_NOTE: 'Start with a free 15-minute discovery call — or book the $250 strategy consultation with Robert.',
  },
  window.T3KNO_CONFIG || {}
);

/* standalone host: solutions.bonsaios.app */
window.T3KNO_CONFIG.LEAD_API_URL = 'https://rwa.bonsaios.app/api/solutions-lead';
