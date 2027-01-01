# ADR-0024: Let people create organizations and invite others in the console

- **Status:** Proposed
- **Date:** 2026-12-30
- **Deciders:** maintainers

## Context

An organization is a realm ([ADR-0022](0022-headless-sign-in-api.md)). Only an operator of Vrata can create one, with
`POST /v1/realms`, and the three fixed roles of an administrator (`owner`, `admin`, `viewer`) count for every realm.
A person who wants to use Vrata for a site has no way to start.

## Decision

**1. People who use the console are users of the `system` realm**, operators and customers alike. One issuer, one
session, one client. What someone may do is decided by rows in our database and never by being in that realm: a new
account can do nothing except create an organization or accept an invitation.

**2. Registration there is a setting of the installation, off by default** (`VRATA_CONSOLE_REGISTRATION`). A company
that runs Vrata for itself does not want strangers in its console; a hosted Vrata turns it on.

**3. The way in**: register, confirm the e-mail, set up an authenticator app (SEC-AUTH-11 stays: a second factor for
everybody in `system`), create an organization.

**4. Membership is a table**: `realm_members (realm_id, user_id, role)`. The user belongs to `system`, the realm is
any other one. Roles:

| Role | May |
|---|---|
| `owner` | everything in the organization, including its members |
| `admin` | applications and users |
| `viewer` | look |

**5. The roles of operators stay as they are** (`user_roles` in `system`) and count for every realm. The guard asks for
the permission **in the realm of the path**: the union of the operator's roles and the membership of that realm. A
realm someone has nothing to do with answers `404`, like one that does not exist.

**6. Whoever creates an organization becomes its owner**, in the same transaction. At most 3 organizations per
person, counted under a lock. An organization always keeps at least one owner.

**7. Invitations** go by e-mail, from an owner, with a role. The link holds 256 random bits, stored hashed, valid
for 7 days, once. It counts only for a signed-in person whose **verified** address is the invited one: a forwarded
link gives nothing. Creating, accepting and withdrawing are audited. The answer to the owner does not say whether
the address has an account.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| Customers in `system`, membership per realm (chosen) | One console, one sign-in; a person can work in several organizations | Strangers and operators share a realm: rights must never follow from it |
| A second realm for customers | Operators stay apart | Two issuers for admin-api and two clients for the console, or two consoles; an operator who is also a customer has two accounts |
| Administrators as users of their own organization | Nothing shared between organizations | Whoever creates the organization has no account to do it with; the users of a site and its staff mix |
| Only operators create organizations | No new attack surface | Nobody can start alone |

## Consequences

- Threat: an account in `system` that anybody can open. Tests for access to somebody else's organization come first
  and cover every route of admin-api.
- `GET /v1/realms` lists only the realms of the caller, unless an operator asks.
- Open registration can be used to send mail to strangers. The limits and the proof of work of the login pages
  already cover it; invitations get a limit per organization.
- Losing every owner's second factor needs an operator, as today for administrators.
- Changes the last point of [ADR-0010](0010-realms-from-day-one.md): realms are created in Phase 1, by the people who
  need them. B4.1 (organizations inside a realm) stays a different feature.
- Row-level security on `realm_id` (B3.2) becomes more important, and should follow soon.
- Revisit when custom roles arrive (B3.3).
