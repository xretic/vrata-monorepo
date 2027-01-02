# ADR-0026: Give every organization its own roles in one tree

- **Status:** Proposed
- **Date:** 2027-01-02
- **Deciders:** maintainers

## Context

Members of an organization had one of three fixed roles ([ADR-0024](0024-self-service-organizations.md)), which said
"revisit when custom roles arrive (B3.3)". Organizations want their own names and rights, several roles per person, roles
inside roles, and an order that says who may manage whom, as people know it from Discord. Sites want roles for their
users as well.

## Decision

**1. One list of roles per organization, for its team and for the users of its sites.** What a role allows in the
console counts only for members of the team (`member_roles`). A user of a site (`user_roles`) gets nothing in the
console: the site reads the names from the claim `roles` (scope `roles`).

**2. One tree, read from the top.** A node is a role or a group, with a parent and a position. Read in that order, every
role has one place, and whatever stands higher is stronger.

- A **role inside a role**: the outer one includes the permissions of the inner one.
- A **group** keeps roles together. It has no permissions and nobody can have it.
- At most 100 nodes and 6 levels.

**3. The owner.** Whoever creates an organization has the role that stands above all others, has every permission and
cannot be changed, moved or deleted. Owners manage each other. The last active one stays.

**4. Who may do what** (SEC-ORG-04), checked in the transaction of the change, under one lock per organization:

- Only what stands **below** the own highest role can be changed, moved, deleted, given or taken; only people whose
  highest role is below can be managed. That holds for users of a site with roles too.
- Nobody passes on a permission that they lack, by any way: in a role, by giving it, or by moving one role into another.
- Nothing at the own height or above changes, also not what it includes. That holds for names too, because sites read
  them: nobody puts another role into their own one or renames one that is in there.

A change is made on the whole tree, and the result is compared with what was before (`mayRearrange` in
`packages/domain`). So there is one rule and not one per button, and a property test runs sequences of changes against it.

**5. Permissions**: `view_users`, `view_audit`, `manage_applications`, `manage_users`, `manage_credentials`,
`manage_members`, `manage_roles`, `manage_organization`. Everybody in the team may look at applications, people and roles.
`manage_credentials` is apart from `manage_users` because passwords, addresses and second factors are a way into an account.
`manage_applications` is one as well, as it was for administrators before: whoever registers the page that links to reset a
password open gets the tokens, whatever role the user has. The console says so beside the box.

**6. Operators keep their fixed roles.** For what these allow they stand above every organization. Only an operator who is an
owner manages teams and roles; one who is also a member of a team stands there where their role stands.

**7. Passwords, addresses and factors of administrators** (`system`) cannot be changed through admin-api, not even by an
owner: a stolen session of one would become every administrator. The functions of the database refuse it, and the job
`recover-admin` stays the way.

**8. Confirming an address for a user** removes the password and second factor that were there before (SEC-AUTH-12): anybody
could have registered with it. And the word of an administrator does not lift the limits of mails to that address.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| One tree with positions (chosen) | One order for everything; groups and nesting are the same thing to store, move and check | Every change looks at the whole tree, which the limit of 100 keeps small |
| A number as the weight of a role | Simple to store | Two roles can weigh the same; people have to invent numbers |
| Separate tables for groups and for what includes what | Common in textbooks | Two orders that can contradict each other; loops to look for |
| Roles of the team and roles of users apart | Nobody gives a user a role that means something in the console | Two lists to keep in step; most sites have an "editor" in both |
| OpenFGA | Any rule | One more service, for a question that one query answers |

## Consequences

- The API of members changed: `roles` instead of `role`, and an invitation names the ID of a role. Nothing has been
  released, so there is no transition for clients.
- Migration 0022 turns the three old roles into rows. The old column is still written, with `owner` or `viewer`, so that the
  previous admin-api keeps working during an update. A later migration drops it.
- The claim has names, not IDs: renaming a role is a change for the site.
- A role that a user got counts for a site from the next token on.
- Administrators from before the migration do not get `manage_credentials`; an owner can give it. In new organizations the
  role has it. Operators with the role `admin` have it from now on.
- Changing or deleting a low role also takes it from people who stand above the one who does it, as in Discord.
- The old address is not told about a change, and nobody about a removed second factor. SEC-AUTH-09 asks for these mails in
  Phase 2; until then the audit log has them.
- Stop the previous admin-api before the migration: somebody it demotes afterwards keeps their rows in `member_roles`.
- Members who join through the previous admin-api during an update have no role until somebody gives them one.
- Roles per application and mapping of claims, the rest of B3.3, are still to come.
- Changes SEC-ORG-01 and replaces decision 4 of ADR-0024.
