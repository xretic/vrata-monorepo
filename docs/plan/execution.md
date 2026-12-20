# Execution guide: building Vrata step by step

The [roadmap](roadmap.md) says **what** each phase delivers; [backend.md](backend.md) and
[frontend.md](frontend.md) list the tasks. This page says **in which order** to do them, how
big each step is, and how to know a step is finished. If you only read one planning page
before starting work, read this one.

## The rules of the game

1. **One step = one branch = one pull request**, under ~400 changed lines. If a step grows
   beyond that, split it (`B0.4a`, `B0.4b`, …) and update this page.
2. **Never start a step whose dependencies are not merged.** The graphs below are the source of
   truth for order; work in parallel only on steps without a path between them.
3. **A step is ready** (Definition of Ready) when: its dependencies are merged, its acceptance
   criteria are written in the task table, the zone is known, and for 🟡/🔴 steps the plan is
   approved by the lead maintainer.
4. **A step is done** (Definition of Done) when: acceptance criteria hold, tests exist (with
   `SEC-` IDs where relevant), `pnpm verify` is green locally and in CI, docs are updated, and
   the PR is merged. See [AGENTS.md](../../AGENTS.md#definition-of-done).
5. **Phase gates are not optional.** The next phase starts only when every box of the gate in
   the [roadmap](roadmap.md) is ticked.

## The loop for every step

```mermaid
flowchart LR
    A[Pick the next ready step] --> B["git switch -c feat/ID-name"]
    B --> C["/plan-task ID<br/>(plan mode)"]
    C --> D{Zone}
    D -- 🟢 --> F[Implement: tests first,<br/>small commits, git commit -s]
    D -- 🟡 / 🔴 --> E[A maintainer approves the plan] --> F
    F --> G[pnpm verify]
    G --> H["/pr-check<br/>(+ /sec-review for 🟡/🔴)"]
    H --> I["/explain<br/>(you can explain every line)"]
    I --> J[PR → CI → review → squash merge]
    J --> K["Tick the step below, /clear"]
```

## Step 0 — Before any code (one afternoon)

| Step | What | Done when |
|---|---|---|
| S0.1 | Install the toolchain from [dev-setup](../contributing/dev-setup.md): Docker 27+, Node.js 26, pnpm 12, mkcert, Git with commit signing (SSH or GPG). On Windows use WSL2 and keep the repo inside the Linux filesystem. | `docker compose version`, `node -v` (v26), `pnpm -v` (12.x), `mkcert -version` all work |
| S0.2 | Put the repository under Git: `git init`, `git switch -c main`, first commit `chore(repo): initial documentation and tooling` with `git commit -s -S`; create a **private** GitHub repository and push. | `git log --show-signature` shows a signed, signed-off commit on GitHub |
| S0.3 | [GitHub settings](team-workflow.md#github-setup): real logins in `CODEOWNERS`, branch protection on `main` (PR, CI, code owners, signed commits), secret scanning + push protection, private vulnerability reporting, Renovate app. | a test PR cannot be merged without review and green CI |
| S0.4 | `pnpm install` on a clean clone. | install succeeds with the committed lockfile; `pnpm verify` runs (most steps report "nothing to check yet") |

## Phase 0 — Foundation (≈ 2–3 weeks)

Goal and gate: [roadmap, Phase 0](roadmap.md#phase-0--foundation--23-weeks).

```mermaid
flowchart TD
    S0[S0.1–S0.4<br/>toolchain, git, GitHub] --> B01a
    B01a[B0.1a workspace green] --> B01b[B0.1b eslint-config]
    B01a --> B07a[B0.7a CI green + Renovate]
    B01b --> B02[B0.2 config]
    B01b --> B03[B0.3 logger]
    B01b --> B09[B0.9 extensions]
    B01b --> F01[F0.1 Next.js apps]
    B01b --> F03[F0.3 ui]
    B02 & B03 & B09 --> B04a[B0.4a idp skeleton]
    B04a --> B04b[B0.4b admin-api + worker]
    B02 --> B05[B0.5 testing]
    F01 --> F06[F0.6 React lint rules]
    F01 --> F07[F0.7 FSD import rules]
    F01 --> F02[F0.2 proxy.ts + CSP]
    F01 --> F04[F0.4 i18n]
    B04b & F02 --> B06[B0.6 full Docker stack]
    B06 --> F05[F0.5 Playwright smoke]
    F05 --> B08[B0.8 docs verified from scratch]
    F07 --> G0
    B08 --> G0{{Gate 0}}
```

| Step | Zone | Owner | Size | Depends on | Deliverable | Verify |
|---|---|---|---|---|---|---|
| B0.1a | 🟡 | R+P | S | S0.4 | Root workspace works as committed: `turbo` runs `build/lint/typecheck/test` across zero packages; lefthook hooks installed. Fix whatever the first real install reveals. | `pnpm verify` green; a commit without `-s` is rejected by commitlint |
| B0.1b | 🟡 | R+P | M | B0.1a | `packages/eslint-config` (exports `base`, `node`, `react`, `next`) per its README; root `eslint.config.js` re-uses `base`. | `pnpm lint` green; a test file using `Math.random()` fails lint |
| B0.7a | 🟡 | R | S | B0.1a | First PR runs `ci.yml` and `security.yml` green; Renovate onboarding PR merged (actions pinned by SHA); zizmor exception removed. | CI green on `main`; required checks set in branch protection |
| B0.2 | 🟡 | R | M | B0.1b | `packages/config` ([AGENTS](../../packages/config/AGENTS.md)): Zod schemas per service, `*_FILE`, refusal of example values. Split into B0.2a (loader, field types, `Secret`) and B0.2b (service schemas, public subset). | unit tests incl. `SEC-DATA-04` |
| B0.3 | 🟡 | R+P | M | B0.1b | `packages/logger`: pino, redaction, request ID, OTel bootstrap. Split into B0.3a (pino, redaction, log context) and B0.3b (OTel bootstrap, trace IDs in logs). | `SEC-DATA-03` redaction test |
| B0.9 | 🟡 | R | S | B0.1b | `packages/extensions` ([ADR-0014](../adr/0014-extension-points.md)): `defineExtensionPoint`, registry, `license.state@1` (community default), `health.contributor@1`. Contract-test helper lands in B0.5. | unit tests: unknown point, version mismatch, double single-cardinality contribution all fail bootstrap |
| B0.5 | 🟡 | P | M | B0.2 | `packages/testing`: Testcontainers (Postgres 18, Valkey with the dev ACL), factories, `describeExtensionPointContract`. | example integration test; a key without `vrata:` prefix fails with `NOPERM` |
| B0.4a | 🔴 | R | M | B0.2, B0.3, B0.9 | `apps/idp` skeleton: `bootstrap.ts` + `main.ts` split, Fastify, two listeners (:3000 public, :3010 internal), exception filter, helmet, graceful shutdown, `/healthz` `/readyz` `/metrics` on :3010 only. Split into B0.4a1 (bootstrap, listeners, exception filter, helmet, `/healthz` `/readyz`, graceful shutdown), B0.4a2 (request ID, request log line, health contributors in `/readyz`) and B0.4a3 (`/metrics`). | public port returns 404 for health paths; app starts via `bootstrapIdp({ extensions: [] })` |
| B0.4b | 🟡 | R+P | M | B0.4a | `apps/admin-api` and `apps/worker` skeletons with the same bootstrap pattern; admin-api routes under `/v1`. Split into B0.4b1 (`packages/server-kit`: the idp's HTTP defaults, errors, request IDs, health, metrics and shutdown moved into one shared package, no behaviour change), B0.4b2 (admin-api: one internal listener, `/v1` global prefix with health paths excluded, deny-by-default guard until B1.19) and B0.4b3 (worker: one internal listener with health and metrics; BullMQ arrives with B1.17). | both start; health on internal port only |
| F0.1 | 🟢 | P | M | B0.1b | `apps/login`, `apps/console`, `apps/demo-rp`: Next.js 16, strict TS, `output: 'standalone'`. | `pnpm dev` runs all three |
| F0.3 | 🟢 | P | M | B0.1b | `packages/ui`: Tailwind 4 preset, tokens as CSS variables, base components, Storybook/Ladle with a11y. Split into F0.3a (tokens, Tailwind in the apps, Button, Input, Label, Card, Alert), F0.3b (Radix-based Dialog and Toast, a development-only gallery at `console/dev/ui`; the Form wrapper comes with the first console form, F1.11) and F0.3c (stories with the a11y addon). | stories render; a11y addon clean |
| F0.6 | 🟡 | R | S | F0.1 | React lint rules (`dom/no-dangerously-set-innerhtml` = error, hooks, a11y via oxlint). | a test component with `dangerouslySetInnerHTML` fails CI |
| F0.7 | 🔴 | R | S | F0.1 | Feature-Sliced Design import rules in `dependency-cruiser` ([ADR-0020](../adr/0020-frontend-structure-and-state.md)). | an import that breaks each rule fails `pnpm depcruise` |
| F0.2 | 🔴 | R+P | M | F0.1 | `proxy.ts` in each app: CSP nonce + security headers (SEC-WEB-01/02). | header assertions |
| F0.4 | 🟢 | P | S | F0.1 | use-intl (core of next-intl, see `docs/stack.md`) with `en`, `de`, `fr`, `cs`, `uk`; locale from `ui_locales` → cookie → `Accept-Language`. | switching locale works |
| B0.6 | 🟡 | R+P | M | B0.4b, F0.2 | Full stack in Docker: Dockerfiles build every app, `pnpm docker:up` healthy, Caddy routes per [routing](../architecture/routing-and-origins.md). Adds `pnpm dev:reset` (stop the stack, delete dev volumes, start fresh) promised in [dev setup](../contributing/dev-setup.md). Caddy sets `X-Request-Id` on every proxied request (`header_up X-Request-Id {http.request.uuid}`, replacing a client's value) and the idp then trusts it from the proxy only (threat model TB2; deferred from B0.4a2). | clean clone → `pnpm dev:setup && pnpm docker:up` → all healthy on macOS/Linux/WSL2 |
| F0.5 | 🟢 | P | M | B0.6 | Playwright in `e2e/` with axe-core; CI e2e job activates. Runs against stand-ins first (`e2e/backend/`); B0.6 switches it to the full stack. | e2e job green in CI |
| B0.8 | 🟢 | P | S | F0.5 | A newcomer follows `docs/contributing/*` from a clean machine and fixes every gap. | doc-fix PR merged |

## Phase 1 — MVP (≈ 8–10 weeks)

Goal and gate: [roadmap, Phase 1](roadmap.md#phase-1--mvp-a-working-openid-provider--810-weeks).
Order of epics; inside an epic, follow the task numbers unless the graph says otherwise.

```mermaid
flowchart TD
    G0{{Gate 0}} --> B11[B1.1 crypto 🔴]
    G0 --> B15[B1.5 egress 🔴]
    G0 --> B113[B1.13 password policy]
    B11 --> B12[B1.2 schema + first migration 🔴]
    B12 --> B13[B1.3 seed]
    B12 --> B14[B1.4 audit chain 🔴]
    B14 --> B125[B1.25 outbox + events 🔴]
    B12 --> B16[B1.6 oidc adapter 🔴]
    B16 --> B17[B1.7 provider factory 🔴]
    B11 --> B18[B1.8 signing keys 🔴]
    B17 & B18 --> B19[B1.9 clients + claims 🔴]
    B19 --> B110[B1.10 resource indicators, refresh rotation 🔴]
    B19 --> B111[B1.11 interaction API 🔴]
    B111 --> B112[B1.12 rate limiting 🔴]
    B111 & B113 & B125 --> B114[B1.14 registration 🔴]
    B114 --> B115[B1.15 password reset 🔴]
    B111 --> B116[B1.16 TOTP for system realm 🔴]
    B125 --> B117[B1.17 e-mail queue]
    B125 --> B118[B1.18 maintenance jobs]
    B110 & B116 --> B119[B1.19 admin auth guard 🔴]
    B119 --> B120[B1.20 admin endpoints /v1 + OpenAPI + capabilities]
    B119 --> B121[B1.21 bootstrap CLI 🔴]
    B120 & B121 & B115 & B117 --> B122[B1.22 security suite complete]
    B122 --> B123[B1.23 ZAP + Trivy] --> B124[B1.24 threat model, v0.1.0-alpha]
    B124 --> G1{{Gate 1}}
```

Frontend Phase 1 tasks ([frontend.md](frontend.md)) start as soon as the backend step they
call is merged. UI work can begin earlier against a mocked API, but merges only after its
dependency:

| Frontend step | Needs merged |
|---|---|
| F1.1 interaction shell, F1.3 sign-in, F1.6 consent | B1.11 |
| F1.2 realm branding v1 | B1.2, B1.3 |
| F1.4 sign-up, F1.5 verification and reset pages | B1.14, B1.15 |
| F1.7 TOTP enrollment | B1.16 |
| F1.8 logout pages | B1.7 |
| F1.9 console BFF auth | B1.10 |
| F1.10–F1.13 console layout, clients, users, audit | B1.20 (and F1.9) |
| F1.14 admin enrollment page | B1.21 |
| F1.15 demo-rp | B1.9 |
| F1.16 e-mail templates | B1.17 |
| F1.17 e2e suite | everything above |

## Phases 2–5

Each phase starts with a planning session that produces the same two things for that phase:
a dependency graph and a step table like the ones above, added to this page. Planning ahead
in that much detail now would be guesswork. Phase 4 additionally starts with **B4.0**
(enterprise foundations, [ADR-0014](../adr/0014-extension-points.md) and
[ADR-0015](../adr/0015-license-keys.md)) before any enterprise feature.

## Progress

Tick a step when its PR is merged. Keep this list in the same PR as the step.

- **Step 0:** [ ] S0.1 · [ ] S0.2 · [ ] S0.3 · [x] S0.4
- **Phase 0:** [x] B0.1a · [x] B0.1b · [ ] B0.7a · [x] B0.2 · [x] B0.3 · [x] B0.9 · [ ] B0.5 ·
  [x] B0.4a · [x] B0.4b · [ ] F0.1 · [ ] F0.3a · [ ] F0.3b · [ ] F0.3c · [ ] F0.6 · [ ] F0.7 · [ ] F0.2 · [ ] F0.4 · [ ] B0.6 ·
  [ ] F0.5 · [ ] B0.8 · [ ] **Gate 0**
- **Phase 1:** tracked on the GitHub Projects board (milestone "Phase 1"); this page keeps the
  order.

## When the plan is wrong

Plans are hypotheses. If a step turns out bigger, blocked or unnecessary: stop, write down what
you learned in the issue, update this page and the task table in a small docs PR, then
continue. Changing the plan is normal; silently diverging from it is not.
