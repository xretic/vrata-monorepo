# packages/egress 🔴

SSRF-safe outbound HTTP client used by `idp` (upstream IdPs, client `jwks_uri`, HIBP) and
`worker` (webhooks). Implements SEC-NET-01. Task B1.5: B1.5a address policy, B1.5b client,
B1.5c lint rule against outbound HTTP outside this package.

## Layout

```
src/ip.ts       IP literals → bytes (canonical spellings only, no zone IDs)
src/ranges.ts   the block list: data, one row per range with its RFC
src/policy.ts   isPublicAddress, allPublic (DNS answers), precheckUrl (URLs); not exported
src/client.ts   the HTTP client (B1.5b)
```

## Behaviour

- Accepts only `https:` URLs; `http:` only for hosts in `allowHttpHosts` (development only).
  URLs with credentials (`user:pass@`) and host names with an empty label (`localhost..`)
  are refused.
- IPv4 tricks (decimal `2130706433`, octal `0177.0.0.1`, hex `0x7f.1`, short `127.1`,
  percent-encoded, full-width digits, trailing dot) need no parser of our own: the WHATWG URL
  parser turns them all into dotted decimal before the policy sees the host. Tests prove it.
- IPv4: refuses every range in `ranges.ts` (private, loopback, link-local and cloud metadata,
  CGNAT, documentation, benchmarking, multicast, reserved) and the Azure WireServer
  `168.63.129.16`, a public address that reaches the platform agent API.
- IPv6 is an allow-list: only global unicast `2000::/3`, minus the rows in `ranges.ts`. So
  `::1`, IPv4-mapped and -compatible forms, unique-local (AWS `fd00:ec2::254`), link-local and
  multicast are refused without a row each. NAT64 `64:ff9b::/96` is judged by the IPv4
  address it carries.
- Localhost names (`localhost`, `*.localhost`) are refused without asking DNS (RFC 6761).
- Resolves DNS itself and connects to the checked addresses (B1.5b): a DNS answer is used only
  if **every** address in it is public; IP literals are checked before connecting, because
  Node does not call `lookup` for them.
- `trustedPrivateHosts` (exact names, development and e2e only, e.g. `auth.localhost` for the
  second realm that stands in for Google) skips the address check for those hosts.
- Re-applies all checks on every redirect; maximum 3 redirects; never forwards credentials
  across origins (B1.5b).
- Timeouts (connect 3 s, total 10 s by default), maximum response size (1 MiB default),
  allowed content types per call site (B1.5b).
- Returns typed errors (`invalid_url`, `blocked_destination`, `timeout`, `too_large`,
  `bad_status`), never throws for an expected failure.

## Rules

- Built on `node:http` and `node:https`: no dependencies. `http.request` documents the
  `lookup` option that the guard relies on, and connects to exactly the addresses it returns.
- The block list is data in `ranges.ts` with a test row per range; `policy.test.ts` fails if
  a range has no row.
- Never log full URLs that may contain secrets in query strings; log host and path only.
- `trustedPrivateHosts` and `allowHttpHosts` must stay empty in production: the client factory
  (B1.5b) refuses them outside development and test. They never come from tenant or request
  data.
- The policy functions are not exported from the package. `precheckUrl` judges IP literals
  only; a `kind: 'name'` result is safe only after the client has checked its DNS answer, so
  a precheck is never a reason to fetch with another HTTP client.
- Not detectable and therefore not supported: NAT64 network-specific prefixes, 6rd and ISATAP
  in global address space (their embedded IPv4 cannot be found without knowing the prefix).
  An operator-configured extra block-list is a follow-up for B1.5b.
