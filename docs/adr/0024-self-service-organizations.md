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

**2. Registration there is a setting of the installation** (`VRATA_CONSOLE_REGISTRATION`), `invited` by default. A
company that runs Vrata for itself does not want strangers in its console; a hosted Vrata sets `open`.

| Value | Who can register for the console | Who can create an organization |
|---|---|---|
| `invited` | an address with an open invitation | operators with `write` |
| `open` | anybody | everybody whose address is confirmed |

With `invited` a stranger who registers gets the same answer as everybody and no mail; the attempt is audited.

**3. The way in**: register, confirm the e-mail, set up an authenticator app (SEC-AUTH-11 stays: a second factor for
everybody in `system`), create an organization. The sign-in works before the address is confirmed, so admin-api
checks it when somebody creates one: otherwise a stranger could invite people in the name of another person's address.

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

**6. Whoever creates an organization becomes its owner**, in the same transaction. A person creates at
most 3, ever, counted under a lock: nothing deletes an organization, so its name stays taken. Operators with `write`
have no limit. Nobody can remove or demote the last owner whose account is active; an operator who disables that
account can.

**7. Invitations** go by e-mail, from an owner, with a role. **They hold no secret**: the mail leads to the list of
organizations in the console, and the invitation is shown there to whoever is signed in with the invited address as
their **verified** one. It is valid for 7 days, once; a new one replaces the open one; at most 20 per organization in
24 hours. It is worth nothing once its sender may not invite any more, and is withdrawn when they are removed, get a
lower role or are disabled. Creating, accepting,
declining and withdrawing are audited. The answer to the owner does not say whether the address has an account.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| Customers in `system`, membership per realm (chosen) | One console, one sign-in; a person can work in several organizations | Strangers and operators share a realm: rights must never follow from it |
| A second realm for customers | Operators stay apart | Two issuers for admin-api and two clients for the console, or two consoles; an operator who is also a customer has two accounts |
| Administrators as users of their own organization | Nothing shared between organizations | Whoever creates the organization has no account to do it with; the users of a site and its staff mix |
| A secret link in the invitation | Works for somebody who signs in with another address | One more secret to store, expire and leak; who forwards the mail gives the role away |
| Only operators create organizations | No new attack surface | Nobody can start alone |

## Consequences

- Threat: an account in `system` that anybody can open. Tests for access to somebody else's organization come first
  and cover every route of admin-api.
- `GET /v1/realms` lists only the realms of the caller, unless an operator asks.
- Open registration and invitations can be used to send mail to strangers, and the mail quotes the name of an
  organization that its owner chose. The limits and the proof of work of the login pages cover the first; invitations
  have a limit per organization, and only somebody with a second factor can send one.
- The site of such an organization registers people through the API and so has our sender write to any address, with a
  link to its own page. Nobody has vouched for it. The worker sends at most 500 such mails a day for an
  organization that somebody made for themselves, and ten an hour from all of them to an address that is not
  confirmed. Names with an address in them or close to ours are refused, which stops easy tricks only; the last line of every mail says which site it is from.
- Short names of organizations and client IDs are unique in the installation, so trying one shows whether it is taken.
- An owner who lost the second factor needs an operator, as today administrators do: the job `recover-admin` ([deployment](../architecture/deployment.md)).
- Changes the last point of [ADR-0010](0010-realms-from-day-one.md): realms are created in Phase 1, by the people who
  need them. B4.1 (organizations inside a realm) stays a different feature.
- Row-level security on `realm_id` (B3.2) becomes more important, and should follow soon.
- Revisit when custom roles arrive (B3.3).
