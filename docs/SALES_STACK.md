# Sales stack — keep it small

**Sales = Solutions desk + one agent.**

| Piece | Path | Role |
|-------|------|------|
| Funnel | https://t3kno-logic.xyz/solutions/ · `t3kno-logic-solutions/` | Only customer-facing sales UI |
| Agent | `docker-income-automation/solutions-sales/` | Audits, outreach drafts, creative plays |
| Backend | `bonsai-cloud/stripe-bridge` finder/CRM modules | Libraries the agent/CRM call |
| Voice | `docs/SOLUTIONS_VOICE.md` | One human voice |

## Parked for sales (idle / kill — do not treat as pipeline)

| Stack | Why parked |
|-------|------------|
| `docker-income-automation/night-shift-agent` | Wrong audience for Solutions SMB |
| War Room merch rotation | Merch KPI ≠ Solutions retainers |
| `project-orbit-spots-marketing` | Brand / Orbit #18 only |
| Press Desk multi-agent swarm | Optional case-study after a win — not daily sales |

To idle night-shift: `docker compose stop night-shift-agent` (or remove from default compose profile later).

## Operator daily

1. Agent morning run → review `solutions-sales/outbox/outreach/`
2. Approve & send yourself (Gmail / LinkedIn)
3. CRM for deals: https://t3kno-logic.xyz/solutions/crm/
4. Desk sync after funnel edits: `cd t3kno-bazaar-storefront && npm run sync:solutions`
