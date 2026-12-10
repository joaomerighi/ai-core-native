# ADR-0003: Idempotency Strategy

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `02.1-executable-spec.md` (Feature A), `02.2-contracts-and-schemas.md`

## Context

`POST /v1/enrollments` creates a durable, capacity-consuming resource. Clients and
agents retry on timeouts, and retries are most common exactly when a dependency is
degraded. Without idempotency, retries create duplicate enrollments or overbook a cohort.

## Decision

- Require an `Idempotency-Key` header on unsafe writes (8–64 chars).
- Persist keys in `idempotency_keys` with `UNIQUE (key, student_id)` and a
  `request_hash` of the normalized body.
- **Claim atomically** with `INSERT ... ON CONFLICT DO NOTHING`; never `SELECT` then `INSERT`.
- Same key + same body → replay the stored response (200).
- Same key + different body → `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY`.
- Same key while the first request is in flight → `409 IDEMPOTENCY_KEY_IN_PROGRESS`.
- Retain keys and responses for **7 days** (longer than the retry chain and dead-letter replay).
- A cleanup job removes expired rows.

## Consequences

**Positive**
- Exactly-once *effect* at the API boundary, even under retries.
- Duplicate requests become observable (metrics) instead of silent bugs.

**Negative**
- Extra table, cleanup job and storage.
- Clients must generate and reuse keys correctly.

**Neutral**
- The unique constraint is the mechanism; application code only reacts to it.

## Alternatives Considered

- **No key:** rejected; retries duplicate enrollments.
- **Redis-only keys:** fast, but loses the record on restart and cannot guarantee durability.
- **Natural key (student + cohort):** catches duplicates but cannot replay the original response or distinguish intents.
