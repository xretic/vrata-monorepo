# packages/extensions 🟡

Build-time extension points for enterprise modules (task B0.9, [ADR-0014](../../docs/adr/0014-extension-points.md)).

## Behaviour

- `defineExtensionPoint<T, C>({ id, version, cardinality, failure, defaults })`: a typed seam.
  `one` points have exactly one core default; `many` points have zero or more.
- `contribute(point, implementation)` type-checks the implementation against the point;
  `defineExtension({ name, version, requires: { entitlements }, contributes })` describes a module.
- `createRegistry({ points, extensions })` runs once at bootstrap and throws
  `ExtensionBootstrapError` listing every problem: unknown point, unsupported point version, two
  contributions to a `one` point, duplicate names, a license provider that requires entitlements.
- Entitlements come from `license.state@1` (community default: none). Extensions whose
  entitlements are not covered stay inactive and the core default is used; a throwing or
  malformed license provider means `community`.
- The registry, its lists and the license state are frozen.

## Points in this package

| Point | Cardinality | Failure | Core default |
|---|---|---|---|
| `license.state@1` | one | closed (= community) | `communityLicense` |
| `health.contributor@1` | many | open | database (all services) and Valkey (worker), added by each `runtime.ts` |
| `events.subscriber@1` | many | open | none; the worker adds its e-mail subscriber itself (`runtime.ts`); ADR-0017 |

## Rules

- No runtime code loading: extensions are passed as objects fixed in source code. No string
  module specifiers, no `import()` (ADR-0014 rule 1).
- No I/O and no dependencies besides `@vrata/contracts` types: enforced by the
  `extensions-is-pure` dependency-cruiser rule.
- A new point needs a core default, a contract test suite (`describeExtensionPointContract` in
  `@vrata/testing`, task B0.5) and a version (ADR-0014 rule 6, ADR-0016).
