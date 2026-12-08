# ADR-0001: Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Two people build Vrata, one of them new to identity, both using AI coding agents. Agents and
newcomers repeat old debates unless the reasoning is written down where they will find it.

## Decision

Significant decisions are recorded as ADRs in `docs/adr/`, numbered, using
[template.md](template.md). `AGENTS.md` tells agents to read relevant ADRs before proposing
architectural changes, and to propose a new ADR instead of silently deviating.

## Consequences

- Each ADR is short (one page). Long analysis goes into `docs/architecture/`.
- A PR that changes a decision must include the superseding ADR.
