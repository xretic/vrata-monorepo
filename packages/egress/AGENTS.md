# packages/egress 🔴

SSRF-safe outbound HTTP client used by `idp` (upstream IdPs, client `jwks_uri`, HIBP) and
`worker` (webhooks). Implements SEC-NET-01. Task B1.5.

## Behaviour

- Accepts only `https:` URLs (plus `http:` to explicitly allow-listed hosts in development).
- Resolves DNS itself, then connects to the resolved IP (prevents DNS rebinding between check
  and connect). Rejects private, loopback, link-local, CGNAT, multicast, reserved, unique-local
  IPv6, IPv4-mapped IPv6 variants and cloud metadata addresses.
- Re-applies all checks on every redirect; maximum 3 redirects; never forwards credentials
  across origins.
- Timeouts (connect 3 s, total 10 s by default), maximum response size (1 MiB default),
  allowed content types per call site.
- Returns typed errors (`blocked_destination`, `timeout`, `too_large`, `bad_status`).

## Rules

- Built on `undici` (Node's own HTTP client). No other dependencies.
- The block list is data in one file with a test per range. Parsing of IP literals must handle
  decimal, octal, hex and shortened IPv4 forms.
- Never log full URLs that may contain secrets in query strings; log host and path only.
