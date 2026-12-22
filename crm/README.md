# Solutions CRM

Operator CRM for T3kNo-Logic Solutions (websites + scoped engineering).

**Live:** https://t3kno-logic.xyz/solutions/crm/

## Model

Services pipeline (Pipedrive-style for SOW work):

| Stage | Meaning |
| --- | --- |
| Inquiry | New desk brief / inbound |
| Discovery | Retainer / discovery call |
| SOW sent | Written scope out |
| Negotiation | Pricing / terms |
| Won | Signed |
| In delivery | Active build |
| Delivered | Shipped |
| Retainer | Ongoing ops |
| Lost | Closed-lost |

Records: **contacts**, **scopes (deals)**, **activities**, **payments**, **invoices**, **subscriptions**. Desk briefs auto-ingest when Oxygen has `SOLUTIONS_CRM_TOKEN`.

### Phase 1 payments (operator-only)

1. Open a scope → **Create / refresh schedule** (deposit % + optional SaaS $/mo).
2. **Checkout** on an invoice → Stripe Checkout link (copy to client).
3. Webhook marks **paid** / **failed** / **disputed** (distinct statuses). Deposit paid unlocks onboarding and moves stage toward **Won**.
4. SaaS failures enter **grace** (7 days) — CRM flags only; no auto shutoff.

### Onboarding + email (automated)

| Trigger | Email |
| --- | --- |
| `$250` discovery retainer paid (Stripe) | Discovery welcome → CRM deal @ discovery |
| Call disposition **Booked discovery** | Discovery welcome (if contact has email) |
| Project **deposit** paid (or **Send welcome**) | Full onboarding questionnaire: `/solutions/crm/onboard.html?t=…` |
| Invoice lifecycle | Pay link / received / failed |

Resend (`RESEND_API_KEY`) required for send; without it, links still work and emails skip. **Today** shows welcome-pending + one-click resend.

### Shared desk (Candace + Robert + agent)

- **Today**: call script, dial queue, callbacks, welcome pending, agent drafts (approve before send).
- **Calls**: Google Voice line + dispositions (required before next dial).
- **Agent**: `solutions-sales` parks drafts via `ingestAgentDraft` when `SOLUTIONS_CRM_TOKEN` is set — never auto-sends.
- Roles / offer ladder: `docs/BUSINESS_MODEL.md`. Add Candace: `node bonsai-cloud/stripe-bridge/scripts/upsert-candace-sales.mjs` (password from Desktop `T3kNo-ENV-paste.txt`).

Auth: employee **email + password** (roles owner, sales, delivery, hr) → 90-day browser session. Break-glass operator **password** (`SOLUTIONS_CRM_PASSWORD`) still signs in as owner when the email is left blank. Machine token remains for API ingest.

Named accounts, call dispositions, the finder queue, and HR (time, PTO, commissions, pay-run CSV) live beside the pipeline. Pay rates are in `solutions-employees.json` / `solutions-hr.json`, not in the CRM export. No SSNs or bank numbers.

### Morning Finder (4am Pacific)

Automated Places + homepage batch fills the Finder **review** queue and emails sales/owner employees a detailed report. Humans still **Add prospect** — nothing is autodialed.

| Piece | Where |
| --- | --- |
| Routes | `bonsai-cloud/stripe-bridge/data/solutions-finder-routes.json` (copy from `solutions-finder-routes.example.json`) |
| Batch | `node bonsai-cloud/stripe-bridge/scripts/solutions-morning-finder.mjs` |
| Windows task | `scripts/register-morning-finder-task.ps1` → `T3kNo-Solutions-Morning-Finder` |
| Smoke | `node scripts/smoke-morning-finder.mjs` |
| Env | `GOOGLE_PLACES_API_KEY`, `RESEND_API_KEY`, `SOLUTIONS_FINDER_MORNING_CAP` (see bridge `.env.example`) |

Academy rule still applies: a maintained site is not a lead; the morning report is a queue, not a license to invent defects.

Google Voice calls open from the **T3kNo Solutions Desk** Windows app (`t3kno-solutions-desk/`), one Voice window per employee. Twilio is off unless that employee's dialer is set to Twilio.

## Data ownership

- Durable JSON on the sole-owned bridge host: `bonsai-cloud/stripe-bridge/data/solutions-crm.json` (+ sessions / invoices / onboardings)
- Full **Export JSON** / **CSV** / **Import merge|replace** in the Data tab
- Password: `SOLUTIONS_CRM_PASSWORD` · API: `SOLUTIONS_CRM_TOKEN` · Email: `RESEND_API_KEY` (Desktop `T3kNo-ENV-paste.txt` + bridge `.env.local`)

## Ops

```bash
# Rebuild bridge after CRM code changes
cd bonsai-cloud/stripe-bridge
docker compose up -d --build

# Push token to Oxygen (desk → CRM ingest)
cd t3kno-bazaar-storefront
npx shopify hydrogen env push --env production
```
