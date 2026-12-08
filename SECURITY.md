# Security policy

Vrata is identity infrastructure. We take every report seriously and we are grateful for
responsible disclosure.

## Supported versions

Pre-1.0: only the latest release receives security fixes. After 1.0: the latest minor release
and the previous one.

Security fixes are published to every user at the same time. Enterprise subscriptions never
get earlier or exclusive access to them ([licensing policy](docs/legal/licensing.md)). The
same reporting process covers the source-available code in `ee/` directories.

## Reporting a vulnerability

**Do not open a public issue.** Use GitHub's private vulnerability reporting:
*Security → Advisories → Report a vulnerability* on this repository.

Please include: affected version/commit, a description of the issue and its impact, steps or a
proof of concept, and whether you want to be credited.

What to expect:

| Step | Target time |
|---|---|
| Acknowledgement | 3 working days |
| Initial assessment and severity (CVSS) | 7 days |
| Fix for critical/high issues | 30 days (faster when actively exploited) |
| Public advisory and CVE | after a fixed release is available, coordinated with you |

We will not take legal action against good-faith research that respects users' privacy, does not
degrade service for others, and does not access data beyond what is needed to demonstrate the
issue. Test against your own deployment, never against someone else's.

## Scope

In scope: everything in this repository and the published container images.
Out of scope: vulnerabilities in third-party dependencies without a demonstrated impact on Vrata
(report those upstream), missing hardening headers on non-production demo apps, social
engineering, denial-of-service through volumetric traffic.

## Incident response

Internal runbook for maintainers, summarised:

1. **Triage** (who, what, since when). Open a private advisory; keep discussion there.
2. **Contain first**: rotate exposed secrets/keys (see `docs/security/secrets.md`), revoke
   sessions/tokens if user accounts may be affected, disable the affected feature if needed.
3. **Fix** in a private fork of the advisory; add a regression test that fails before the fix.
4. **Release** patched images; notify users through the advisory and release notes, with clear
   upgrade and mitigation steps.
5. **Post-mortem** (blameless) within 14 days: timeline, root cause, what we change in code,
   tests, docs and this process. Update the threat model.

Hall of fame: researchers who reported valid issues are credited in the advisory (unless they
prefer otherwise).
