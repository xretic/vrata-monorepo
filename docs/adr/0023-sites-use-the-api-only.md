# ADR-0023: Let sites use Vrata only through the API of their own backend

- **Status:** Proposed
- **Date:** 2026-12-30
- **Deciders:** maintainers

## Context

[ADR-0022](0022-headless-sign-in-api.md) added an API for sites with their own sign-in forms, beside the hosted
pages, off by default. The maintainers want one way instead of two: a site builds its own pages and its own backend
and uses Vrata as a service behind them. Users of a site never see a page of Vrata.

Keeping both ways costs something in every feature: a consent screen, branding of the pages, redirect URIs with
their checks, public clients, CORS, a switch per client, and two sets of tests for one rule.

Nothing has been released, so nobody depends on the hosted pages.

## Decision

**1. The hosted pages serve the `system` realm only**: the people who use the Vrata console. They still sign in with
the authorization code flow, on our origin, with a second factor
([ADR-0008](0008-same-origin-login.md), [ADR-0009](0009-console-bff.md)).

**2. Every other realm has no browser-facing endpoint.** Its idp answers `404` at the authorization, pushed
authorization request and end-session endpoints, at the interaction API and at the account pages, and its discovery
document does not name them. What stays: discovery, JWKS, token, userinfo, revocation, introspection and
`/realms/{realm}/api/v1/*`.

**3. The API is always on for a client of such a realm.** The `headless` flag is gone. The `system` realm still has no
such API.

**4. A client of a site is**: an ID, a name, a secret, and the two pages of the site that links in e-mails lead to,
both required. There are no redirect URIs, no grant types to choose, no first-party flag and no public clients. The
idp derives the rest of the metadata, so a stored document cannot widen it.

**5. The clients of the `system` realm are not managed through admin-api.** The only one is the console's, which the
`console-client` job writes from the configuration.

**6. No CORS.** No browser calls Vrata for a site, and the console calls it from its server.

**7. Branding of the pages goes** (logo, colour, the console's appearance page): there is no page left to brand.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| API only (chosen) | One way to integrate, one set of rules; much less code and attack surface in the browser | See below: a site needs a backend and sees passwords |
| Keep both, API off by default (ADR-0022) | A site without a backend works; Vrata's pages keep passwords away from sites | Two ways to test, document and support; not what the product should be |
| Keep both, hosted pages off by default | A way back for social login | All the code stays, and unused security code rots |

## Consequences

- **A site's server sees the passwords of its users.** This was a choice of the site; now it is always so. The
  integration guide says it first.
- A phone app, a desktop app or a site without a server needs a small backend of its own.
- Not possible for sites any more: one sign-in for several sites, social login on our host (B2.x), passkeys bound to
  our host. Social login and passkeys have to be designed again as steps of the API.
- Discovery of these realms lacks `authorization_endpoint`, which OpenID Connect Discovery requires. A client library
  that insists on it needs the endpoints set by hand. We call the API what it is and do not claim to be a general
  OpenID provider for sites.
- The columns `headless` and `first_party` of `oidc_clients` and `branding` of `realms` stay in the database, unused by
  sites, until a later migration drops them (expand, then contract).
- Changes SEC-API-02, SEC-PROT-02, SEC-PROT-03 and SEC-WEB-04. Replaces decision 4 of ADR-0022, the last paragraph of
  its decision, and its remark that a site can offer both ways.
- Revisit when a customer needs single sign-on between several sites, or a site without a backend.
