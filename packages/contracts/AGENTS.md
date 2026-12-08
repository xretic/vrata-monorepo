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
