# Account and Deployment Hygiene Check

- **Date:** 2026-12-12
- **Scope:** the 19-item launch checklist, checked against code, GitHub, Clerk, Neon and the deploy plan.
- **Rule:** no item is marked done without evidence. External settings are marked TO VERIFY when the dashboard is not reachable from this session.

| # | Item | Status | Evidence / next action |
|---|---|---|---|
| 1 | New users confirm email | ATTESTED | Clerk requires verification before issuing a session; our JIT trusts the verified Clerk session (`src/api/auth.ts`). Check the Clerk email settings (MCP was Unauthorized). |
| 2 | Leaked password checks | ATTESTED | Clerk password settings. Enable compromised-password detection in the dashboard. |
| 3 | Minimum password length | ATTESTED | Clerk password settings. Set at least 12 characters. |
| 4 | CAPTCHA on signup | ATTESTED | Clerk attack protection applies to sign-up and sign-in. Enable bot protection. |
| 5 | Redirects only to your domain | PARTIAL | The API has no redirect endpoint (grep over `src/api`). Clerk allowed origins/redirect URLs must be restricted in the dashboard. |
| 6 | Log out after N days | ATTESTED | Clerk session lifetime/inactivity settings. The API keeps no server session. |
| 7 | Storage buckets locked | N/A NOW | No buckets exist yet. Artifact Registry is private by IAM. Policy: state and backups private; only intentional course assets public. |
| 8 | Cap upload size | DONE (API) | 64 KiB body limit with a structured 413 (`src/api/app.ts`, tested). No file uploads exist yet. |
| 9 | API key restricted to domain/app | N/A NOW | The product issues no API keys. Clerk keys are server-side. MCP/A2A scopes are in `src/a2a`. Restrict keys when the first one exists. |
| 10 | Fraud checks with payment provider | N/A NOW | No payment provider yet. Add to the launch checklist before taking payments. |
| 11 | Registrar lock for the domain | N/A NOW | No domain yet. Do it at purchase. |
| 12 | Secret scanning in the repo | PARTIAL | Local secretlint runs in CI and pre-commit. GitHub secret scanning is disabled and needs GitHub Advanced Security on a private repo. |
| 13 | Protect the main branch | ACCEPTED RISK | GitHub returned 403: branch protection/rulesets need GitHub Pro or a public repository (currently private). Decide: upgrade, go public, or accept the risk with review discipline. |
| 14 | Alerts for outdated packages | DONE | Vulnerability alerts and automated security fixes enabled on 2026-12-12; `.github/dependabot.yml` covers npm, Actions and Docker; `npm audit` runs in CI. |
| 15 | Each teammate their own login | POLICY | No teammates yet. Rule recorded in `credentials-inventory.md`. |
| 16 | Remove access the day someone leaves | POLICY | Offboarding steps recorded in `credentials-inventory.md`. |
| 17 | Alert when signups spike | PENDING | Needs production monitoring (Phase 10, GCP). Add a sign-up metric and threshold alert. |
| 18 | One list of every key | DONE | `docs/security/credentials-inventory.md` (no values). |
| 19 | Independent review of these settings | PARTIAL | Repo and CI items verified here; Clerk, GitHub plan, domain and payments need the owner's dashboard access. |

## Owner decisions (2026-12-12)

1. Clerk items 1-6: the owner reports them configured. This is an attestation,
   not an independent verification (the Clerk MCP was unauthorized); re-check
   when access is restored.
2. GitHub item 13: the repository stays private. The owner accepts the
   unprotected-main risk until a GitHub Pro subscription; revisit at that point.
3. Launch items: domain lock (11), payment fraud checks (10) and the signup
   alert (17) remain scheduled for later.

## Dependabot triage (2026-12-12)

Enabling alerts surfaced four open alerts on the default branch (`lodash` x2,
`@faker-js/faker`, `uuid`). They are development-only, pulled through
`@stoplight/prism-cli` (mock server) and its `postman-collection` chain; the
runtime image installs with `npm ci --omit=dev`, so none ships to production.
The direct `lodash` and `faker` versions in this branch's lockfile are already
above the vulnerable ranges; the rest come from the older `main` lockfile and
will be re-evaluated by Dependabot (the suggested fix is a Prism downgrade,
which must be validated against `contracts:lint`/`contracts:mock` before
accepting). No production exposure; tracked, not silently waived.
