# Phase Exit Checklist

Copy this file to `docs/audit/YYYY-MM-DD-phase-XX.md` and fill every field. A phase does not
advance with an empty cell, an unlinked PASS or an unowned deferral.

---

- **Phase:**
- **Date:**
- **Owner:**
- **CORE processes in scope:**
- **Artifacts frozen at commit:**

## 1. Gate Matrix

| Process | CORE gate | Artifact | Evidence (path/command) | Inspector | Verdict | Deferred to |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

Verdicts: `PASS`, `PARTIAL`, `MISSING`. Every `PASS` needs an evidence link. Every
`PARTIAL`/`MISSING` needs an owner and a target phase.

## 2. Executable Checks

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` |  |
| Lint | `npm run lint` |  |
| Tests | `npm test` |  |
| Build | `npm run build` |  |
| Contracts | `npm run contracts:lint` |  |
| Database | `db/verify.sh` |  |

## 3. Inspector Verdicts

| Inspector | Verdict | Blockers | Majors | Minors | Report |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

## 4. Findings Summary

- **BLOCKER:**
- **MAJOR:**
- **MINOR:**
- **False positives (with reason):**

## 5. Sign-off

- [ ] Zero BLOCKER.
- [ ] Zero unmitigated MAJOR.
- [ ] Every deferral has an owner and a target phase.
- [ ] Retrospective actions created (finding → rule or test).
- [ ] Owner approval recorded.

**Approved by:** ____________________  **Date:** __________
