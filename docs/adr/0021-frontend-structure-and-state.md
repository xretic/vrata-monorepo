# ADR-0021: Structure the frontend with Feature-Sliced Design and keep three kinds of state apart

- **Status:** Proposed
- **Date:** 2026-12-19
- **Deciders:** maintainers

## Context

The first frontend code was removed on 2026-12-19 and will be rebuilt. The libraries are chosen:
shadcn/ui, Next.js, Zod and TanStack Query were already in [the stack](../stack.md), Zustand and
[Feature-Sliced Design](https://feature-sliced.design/) (FSD) are new. Three things have to be
settled before code is written:

- FSD names two of its layers `app` and `pages`. Next.js reserves both folder names.
- `proxy.ts` and most server code of `login` and `console` are red zone. `CODEOWNERS`, the Claude rules and the
  `AGENTS.md` files find it by path (`src/server/`, `src/proxy.ts`, `src/app/`). A new structure
  must not move it out of review by accident.
- Two libraries that hold data in the browser make it easy to put a token, a client secret or
  another user's data in the wrong place.

## Decision

### Folders

`login` and `console` use FSD. `demo-rp` does not: people copy it as an integration example, so
it stays a small plain Next.js app.

```
src/proxy.ts        🔴 CSP nonce and security headers only (unchanged)
src/server/         server-only code (unchanged, outside the FSD layers); 🔴 in login and in console/src/server/auth
src/app/            Next.js routing only: page.tsx, layout.tsx, route.ts
src/_app/           FSD "app" layer: providers, global styles
src/_pages/         FSD "pages" layer: one slice per screen
src/widgets/        large blocks used by several screens
src/features/       user actions: sign-in, rotate-secret, disable-user
src/entities/       client, user, audit-event: types, small views, query keys
src/shared/         helpers with no business meaning
```

1. `_app` and `_pages` carry the underscore that the FSD guide for Next.js recommends. The
   guide prefers the routing folder at the app root but allows it in `src/`. We keep `src/app`,
   so every red-zone path stays where the review rules expect it.
2. A file in `src/app/` only connects a route: it imports a screen from `_pages` or calls a
   function from `src/server/`. It holds no UI and no business rules.
3. Imports go down only: `_app` → `_pages` → `widgets` → `features` → `entities` → `shared`.
   Slices on the same layer do not import each other. A slice is imported through its
   `index.ts`. `dependency-cruiser` enforces this (task F0.7).
4. `src/server/` may be imported only by `src/app/` and by server components in `_pages`. Lower
   layers get data as props or through a BFF route handler. Every module in it still starts with
   `import 'server-only'`.
5. Layers are created when they are needed. `login` is expected to need only `_app`, `_pages`,
   `features` and `shared`.
6. shadcn/ui components live in `packages/ui`, not in `shared`, because both apps use them.

### State

| Kind | Where it lives | Rules |
|---|---|---|
| Server data | Server components first. TanStack Query in `console` where a client component needs live data | Query functions call our BFF route handlers only. A new `QueryClient` per request on the server. The cache is cleared on sign-out |
| UI state shared by distant components | Zustand, `console` only | A store is made per request by a factory and passed through React context, never created at module level. No `persist` middleware |
| State of one form or step | React state, React Hook Form with Zod resolvers | `login` uses only this |

**Never in a Zustand store or the TanStack Query cache:** tokens, session data, passwords, one-time
codes, TOTP secrets and client secrets. A new client secret is requested with a plain `fetch` and
kept in the state of the one component that shows it. `useMutation` is not used for that request,
because it keeps the response in its cache.

Zod schemas come from `@vrata/contracts`. `src/server/` parses every response of the idp and the
admin-api with them.

### New dependency

`zustand` 5.1: MIT, no runtime dependencies, no install script, about 110 kB unpacked. React
context alone would re-render every consumer on each change; writing our own store would copy
what Zustand does.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| FSD with `src/app` and `src/server` kept in place (chosen) | clear import rules that a tool can check; red-zone paths do not move | more folders than a small app needs; two names (`app`, `_app`) that look alike |
| FSD with the Next.js `app` folder at the app root, as the guide prefers | closest to the FSD documentation | `proxy.ts` has to move with it; `CODEOWNERS` and the rules must change in the same commit, and a missed path is a review gap |
| Next.js routes with a flat `src/components` (the removed structure) | least to learn | no rule about what may import what; it gets hard to change as the console grows |
| TanStack Query and React context, without Zustand | one library fewer | context re-renders all consumers; workable while shared UI state is small |
| `steiger`, the FSD linter | knows FSD conventions without configuration | about 15 more dependencies; `dependency-cruiser` is already here and can express the import rules |

## Consequences

- Each screen has one place, and its imports are checked in CI.
- New task F0.7 adds the import rules to `dependency-cruiser`. They are red zone and come with a
  test that a forbidden import fails.
- The layout sections of `apps/login/AGENTS.md` and `apps/console/AGENTS.md` follow this ADR.
- The security rules do not change: [ADR-0009](0009-console-bff.md) and
  [ADR-0013](0013-nextjs-containment.md) still apply. The end-to-end test of F1.9 that looks for
  tokens in the browser also covers the two new places where data could leak.
- `login` stays without Zustand and TanStack Query, which helps its budget of 100 kB of
  JavaScript (F5.2).
- Revisit if Zustand ends up holding next to nothing (remove it), if the layers of `login` stay
  almost empty (drop FSD there), or if Next.js changes its reserved folder names.
