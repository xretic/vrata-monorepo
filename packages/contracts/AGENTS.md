# packages/contracts 🟡

Zod 4 schemas and TypeScript types shared between backend and frontend: API request/response
bodies, error codes, realm settings, branding, interaction step payloads.

## Rules

- Schemas are the source of truth; types are inferred (`z.infer`). No hand-written duplicates.
- Every string field has a maximum length; every array has a maximum size; URLs are validated
  with explicit allowed schemes. (Unbounded input is a denial-of-service vector.)
- Error codes are string-literal unions, stable once released.
- No secrets, no server-only logic; this package is imported by browsers.
- Breaking changes to schemas used by released API versions need a new API version.

## Modules

- `@vrata/contracts/events` (B1.25): domain event catalog v1, strict schemas.
- `@vrata/contracts/headless` (B1.29): bodies and error codes of the API for the backends of sites
  (ADR-0022). No body may name a realm or an organization.
- `@vrata/contracts/interaction` (B1.11): interaction API bodies, the `{ redirectTo }` answer,
  the fixed error codes and the details returned to the login app; registration and e-mail
  verification bodies (B1.14); password reset bodies (B1.15).
- `@vrata/contracts/realm-settings` (B1.14): `realms.settings`, closed by default.
