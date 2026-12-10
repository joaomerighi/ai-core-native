# ADR-0007: Text-First Content, Derived Media

- **Status:** Accepted
- **Date:** 2026-12-10
- **Deciders:** João
- **Related:** `01.3-scope-kpis.delta-free-course-closed-core.md`, `01.4-domain-model.md`

## Context

The instructor will not record video. The course must be bilingual, cheap to produce,
easy to update and accessible. Video is expensive, goes stale quickly and cannot be
diffed or translated as cheaply as text.

## Decision

- **Markdown is the canonical content source.**
- Supported formats in v1: text, diagrams (Mermaid), code, screenshots and small
  interactive HTML.
- **AI-generated video is derived media**, a P3 experiment, never a mission requirement.
- Derived media can be regenerated from the source without changing the course.
- Slides, audio or video, if produced, are outputs of the text, not inputs.

## Consequences

**Positive**
- Low production cost and fast updates.
- Diffable, reviewable, translatable and accessible content.
- Fits the evidence-gated, commit-based learning model.

**Negative**
- Lower engagement than video; completion needs gates, live sessions and a public capstone.
- Some learners expect video and may bounce.

**Neutral**
- A future AI video pipeline is an add-on, not a rewrite.

## Alternatives Considered

- **AI video-first:** rejected; expensive, low quality for teaching, hard to update.
- **Screencasts by the instructor:** rejected by the instructor's constraint.
- **Hybrid with guest videos:** possible later, out of scope.
