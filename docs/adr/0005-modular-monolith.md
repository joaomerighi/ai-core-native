# ADR-0005: Modular Monolith Before Microservices

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `01.4-domain-model.md`, `02.1-executable-spec.md`

## Context

The domain model has seven bounded contexts (Learning, Assessment, Content Catalog,
Commerce, Community, Identity, AI Mentorship). The team is one builder and the pilot
has fewer than 20 students. Splitting into services now would add network failures,
distributed transactions and operational burden before any measured need.

## Decision

- Ship **one API deployable + one worker** (modular monolith).
- Each bounded context is a module with an explicit public interface; cross-module
  access goes through that interface, never through another module's tables.
- Domain events are written to an **outbox table** in the same transaction as the
  state change, then relayed by the worker.
- Contexts may be extracted into services later, one at a time, without changing the
  domain language.

## Consequences

**Positive**
- Simple operations, one deploy, one database, easy local development.
- Boundaries are explicit and testable while remaining cheap to change.
- Event-driven integration is already in place for a future split.

**Negative**
- Boundaries can erode without discipline; architecture tests/lint must enforce imports.
- One scaling unit for all contexts.
- The outbox relay is extra infrastructure.

**Neutral**
- The context map, not the deployment topology, is the architecture.

## Alternatives Considered

- **Microservices per context:** rejected for cost and complexity at this stage.
- **One database per context:** rejected; distributed consistency is not justified yet.
- **Serverless functions per endpoint:** rejected; harder to reason about transactions and local dev.
