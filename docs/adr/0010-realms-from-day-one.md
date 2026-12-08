# ADR-0010: Realms in URLs and schema from day one

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Multi-tenancy ("realms", as in Keycloak) is planned for Phase 3. Retrofitting a tenant column
and tenant-aware URLs after launch means a data migration, broken client configurations and
subtle cross-tenant bugs.

## Decision

- Every tenant-owned table has `realm_id` from the first migration.
- URLs include the realm from the start: issuer `${VRATA_PUBLIC_AUTH_URL}/realms/{realm}`, with a
  Keycloak-compatible path layout.
- Phase 1 seeds exactly two realms: `system` (console administrators, MFA required) and
  `default` (end users). Creating more realms through the console arrives in Phase 3.
- `idp` keeps one `oidc-provider` instance per realm (lazy, cached, invalidated on config or
  key change).

## Consequences

- Keycloak users can migrate clients by changing only the host name.
- Separating admins (`system`) from end users mirrors Keycloak's `master` realm and keeps a
  compromised end-user realm from touching admin accounts.
- Phase 3 adds PostgreSQL row-level security on `realm_id`.
