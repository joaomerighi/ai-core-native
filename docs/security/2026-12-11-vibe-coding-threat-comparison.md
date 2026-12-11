# Security Comparison: Where Vibe-Coded Apps Fail vs. This Build

- **Date:** 2026-12-11
- **Status:** Analysis (v0.1) · proposed A6+ backlog at the end
- **Scope:** the whole repository (Phases 01–05 + A6)

---

## 1. External Evidence

| Finding | Number | Source |
|---|---|---|
| AI-generated code samples introducing an OWASP Top 10 vulnerability | 45% | Veracode GenAI Code Security Report 2025 (100+ LLMs, 80 tasks) |
| Failure rate on XSS / log injection | 86% / 88% | Veracode 2025 |
| Security pass rate, 2026 update | ~56%, barely changed | Veracode July 2026 |
| Vibe-coded production apps with security issues | 65% of 1,400; 58% with ≥ 1 critical; 400+ exposed secrets | Escape.tech 2026 |
| Publicly indexed vibe-coded assets leaking data | ~5,000 of 380,000; another ~5,000 with little/no auth, 40% of those leaking | RedAccess 2026 |
| Apps with an AI-hallucination-traceable vulnerability | 91.5% of 200+ | Metamindz Q1 2026 |
| Vibe-coding CVEs | 35 in March 2026 vs 6 in January | Georgia Tech Vibe Security Radar |
| Vulnerability rate vs human-written code | 2.74× | CodeRabbit 2025 |
| Generated samples referencing non-existent packages | ~20% of 576k; 43% of names recurred | USENIX Security 2025 |

## 2. The Top 10 Failure Themes

1. **Broken access control** (missing auth on endpoints, IDOR, client-trusted identity).
2. **Exposed secrets** (keys committed, .env shipped, keys in client bundles).
3. **Injection** (XSS, SQLi, command, log injection).
4. **Insecure defaults** (debug on, permissive CORS, default credentials, dev auth in prod).
5. **Hallucinated / vulnerable dependencies** (slopsquatting, no audit).
6. **Missing input validation** (trusting request bodies, unbounded payloads).
7. **Unsafe data handling** (PII in logs, weak crypto, no retention).
8. **SSRF / unsafe outbound requests**.
9. **No abuse controls** (rate limits, cost caps, brute force).
10. **Excessive agency in AI features** (prompt injection, over-permissioned tools).
11. **No security testing or observability** (the meta-failure).

## 3. Confrontation With This Build

| # | Failure theme | Our control | Status | Gap |
|---|---|---|---|---|
| 1 | Access control | Owner-only reads, scopes, staff role, four-eyes, composite FKs, 404 anti-enumeration | **Partial** | Staff cohort scoping (07.3), RLS (07.2), OAuth scope claim trust |
| 2 | Secrets | `.env*` ignored, no secret in the tree (audited), redacted logs, Secret Manager in deploy | **Partial** | No automated secret scanning in CI |
| 3 | Injection | Parameterized SQL everywhere, strict Zod at boundaries, no shell from input | **Covered** | CSP/security headers for the web surface |
| 4 | Insecure defaults | Production refuses dev auth, body limit, no permissive CORS, no default credentials | **Covered** | Security headers; dev remains the local default |
| 5 | Dependencies | Lockfile, license check, `npm audit` in CI | **Partial** | SBOM, provenance/slopsquatting check, update bot |
| 6 | Input validation | Strict Zod, 64 KB body limit, typed contracts | **Covered** | Content-Type enforcement |
| 7 | Data handling | No passwords stored, PII-safe logs, TLS at the platform | **Partial** | PII inventory, retention, export/delete flow |
| 8 | SSRF | No user-driven outbound request in the API | **Covered** | Re-check when the model gateway lands |
| 9 | Abuse controls | Per-user rate limit, `Retry-After`, AI cost caps planned | **Partial** | Shared limiter, pre-auth limit, cost caps |
| 10 | Excessive agency | MCP read/draft only, AI cannot approve gates, human actor required, no mutation tools | **Covered** | Prompt-injection evals once a real AI feature exists |
| 11 | Security testing | Invariant SQL suite, route/e2e/axe tests, multi-agent audits | **Partial** | SAST, secret scanning, DAST, SBOM |

No theme is fully unaddressed; three are real gaps and the rest are partial.

## 4. Proposed A6+ Backlog (security hardening)

| ID | Item | Why | Effort |
|---|---|---|---|
| **S1** ✅ | Secret scanning (`secretlint`) in CI + pre-commit hook | 400+ exposed secrets in the wild; a human audit is not a guard | Done 2026-12-11 |
| **S2** ✅ | SAST in CI (Semgrep `p/owasp-top-ten`) | 45% of AI code fails OWASP; catch injection/auth patterns automatically | Done 2026-12-11 (0 findings) |
| **S3** ✅ | SBOM (CycloneDX) + provenance check | Slopsquatting and hallucinated packages; verify each direct dep exists upstream | Done 2026-12-11 (362 components, 29 deps checked) |
| **S4** | Security headers + CSP for the web surface | XSS defense-in-depth; the API can send `nosniff`/`no-referrer` now | Medium |
| **S5** | Content-Type enforcement on JSON endpoints | Reject non-JSON bodies explicitly | Low |
| **S6** | Shared rate limiter + pre-auth IP limit | Per-instance limit is 4× with 4 replicas; auth runs before the limiter | Medium |
| **S7** | Pin GitHub Actions by SHA + Dependabot/Renovate | Supply-chain hardening | Low |
| **S8** | PII inventory, retention and export/delete flow | GDPR/LGPD rights are documented but not implemented | Medium |
| **S9** | DAST baseline (ZAP) against the preview once deployed | Runtime coverage for what tests miss | Medium |
| **S10** | Prompt-injection / agentic red-team suite | Required once a real AI feature exists (06.3) | Medium |
| **S11** | Staff cohort scoping + RLS | The largest authorization gap (07.2/07.3) | High |

## 5. Recommendation

Do **S1–S3** now, before the A6 re-audit: they are cheap, CI-enforceable and directly address the most common real-world failures (secrets, injection, malicious dependencies). S4–S10 belong to Phase 07–09; S11 is already the main Phase 07 item.

The A6 itself is in good shape on theme 10 (the AI boundary), which is the one vibe-coded apps usually get most wrong.
