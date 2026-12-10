# ADR-0008: Opaque Prefixed ULID Identifiers

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `02.1-executable-spec.md`, `03.2-data-model-and-state.md`, `01.4-domain-model.md`

## Context

Identifiers cross the API, database, events, logs and tests. They must be opaque to
clients, sortable for pagination and debugging, non-guessable enough to avoid trivial
enumeration, and self-describing in logs. Sequential integers leak volume and invite
enumeration; bare UUIDs do not say what they identify.

## Decision

- Every identifier is `<prefix>_<ULID>`: 3–4 letter prefix plus a 26-character Crockford
  base32 ULID.
- Prefixes: `usr_`, `coh_`, `enr_`, `evd_`, `cv_`, `evt_`, `crt_`, `ord_`, `crs_`.
- The application generates identifiers; Postgres domains validate the format.
- Clients treat identifiers as opaque strings and never parse the prefix or timestamp.

## Consequences

**Positive**
- Logs and traces are readable (`enr_...` is obviously an enrollment).
- ULIDs sort by time, which helps debugging and cursor pagination.
- No database sequence dependency; IDs can be generated before the transaction.
- Format is validated at the database boundary.

**Negative**
- Slightly larger than `bigint` (text storage).
- Requires a ULID library and discipline to keep prefixes consistent.
- Not a security boundary: ULIDs are not secrets.

**Neutral**
- A future switch to UUIDv7 would keep the prefix and change only the payload.

## Alternatives Considered

- **`bigserial`:** compact and fast, but guessable and leaks volume.
- **UUIDv4:** opaque but unsortable and without type information.
- **UUIDv7:** sortable, but still needs a prefix to be self-describing.
