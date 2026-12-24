# packages/egress 🔴

SSRF-safe outbound HTTP client used by `idp` (upstream IdPs, client `jwks_uri`, HIBP) and
`worker` (webhooks). Implements SEC-NET-01. Task B1.5.

## Behaviour

- Accepts only `https:` URLs (plus `http:` to explicitly allow-listed hosts in development).
- Resolves DNS itself, then connects to the resolved IP (prevents DNS rebinding between check
  and connect). Rejects private, loopback, link-local, CGNAT, multicast, reserved, unique-local
  IPv6, IPv4-mapped IPv6 variants and cloud metadata addresses.
- Re-applies all checks on every redirect; maximum 3 redirects; never forwards credentials
  or a request body across origins.
- Timeouts (connect 3 s, total 10 s by default), maximum response size (1 MiB default),
  allowed content types per call site.
- Returns typed errors (`blocked_destination`, `timeout`, `too_large`, `bad_status`).

## Rules

- Built on `undici` (Node's own HTTP client). No other dependencies.
- The block list is data in one file with a test per range. Parsing of IP literals must handle
  decimal, octal, hex and shortened IPv4 forms.
- Never log full URLs that may contain secrets in query strings; log host and path only.

## Layout (B1.5)

- `src/ranges.ts`: the block list (IANA special-purpose IPv4 ranges; IPv6 allowed only inside
  global unicast `2000::/3`, minus Teredo, documentation and 6to4) and `isPublicAddress`.
  Anything that is not a canonical IP literal is refused.
- `src/client.ts`: `createEgressClient(options)` → `{ request(url, init), close() }`. An undici
  `Agent` whose `connect.lookup` resolves the host, refuses the connection when **any** resolved
  address is not public, and hands the checked addresses to the socket (no second lookup, so no
  rebinding window; Node tries the next one when the first is unreachable). IP-literal hosts are checked before connecting; the WHATWG URL parser has
  already turned `127.1`, `0x7f.0.0.1`, `0177.0.0.1` and `2130706433` into dotted quads.
  Redirects are followed by hand (max 3), re-checked each hop, and only
  `accept`, `accept-language` and `user-agent` survive a change of origin (custom credential
  headers cannot be listed). A 307/308 that would repeat a POST at another origin is a
  `blocked_destination`.
- Results are typed: `{ ok: true, response }` or `{ ok: false, error }` with `invalid_url`,
  `blocked_destination`, `too_many_redirects`, `timeout`, `too_large`, `bad_status`,
  `bad_content_type`, `network_error`. Nothing is logged here; callers log host and path only.
- `allowHttpHosts` and `allowedPrivateAddresses` exist for development and tests; services must
  only set them from validated operator config, never from tenant input.
