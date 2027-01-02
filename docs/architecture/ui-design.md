# UI design: Gate

How the sign-in pages, the console, the demo app and the e-mails look and behave. Everything the code needs is here
and in [`theme.css`](../../packages/ui/src/theme.css).

## The idea

Vrata means "gate". The sign-in page stands in front of one: a stone arch with two wooden leaves and daylight behind
them. The leaves open further with every step, so people see that they are getting somewhere. A dead link or a
finished session shuts the gate.

| Opening | Angle of the leaves | Where |
|---|---|---|
| `shut` | 0° | a link that expired, too many attempts, signed out |
| `enter` | 26° | sign-in, sign-up, asking for a reset |
| `code` | 52° | code, TOTP set-up, a new password |
| `return` | 80° | done, on the way back |

The console is quiet. It puts each setting next to what it changes, and the gate appears there only as a shape:

- **An arch is a place**: the logo, an organization, an application, a page with nothing on it yet (`Arch`,
  `EmptyState`).
- **A circle is a person** (`Avatar`).

The sign-in pages have no logo: the gate is the sign. Below the form is what people need seldom, always in the same
place: the notice about cookies, the legal pages and the language.

The gate is `GateLeaf`. It is drawn by CSS alone, without an image, a script or a `style` attribute, because the
Content Security Policy blocks those. It is decoration: `aria-hidden`, no text on it. On phones it is a low strip at
the top. The leaves turn for 0.9 s; with `prefers-reduced-motion` they are there at once. In the dark theme it is
night behind the gate and the moon is up.

## Tokens

Names follow shadcn/ui; `canvas`, `surface` and `brass` are ours. The colours of the gate are `--vrata-gate-*` and
are used nowhere else.

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#f1f4f2` | `#0b100e` | behind the sheet of the page |
| `background` | `#ffffff` | `#131a17` | the sheet, cards |
| `surface` | `#f7f9f8` | `#18201c` | list beside a page, table heads, values to copy |
| `foreground` | `#14201b` | `#e8efeb` | text |
| `muted` | `#ecf1ee` | `#212a26` | hover, the open row |
| `muted-foreground` | `#55625c` | `#a0ada7` | help text |
| `border` | `#dbe2de` | `#2a3430` | lines |
| `input` | `#84908a` | `#6e7c75` | field borders |
| `primary` | `#14533f` | `#8fd3b6` | main button, focus ring |
| `primary-hover` | `#0e4030` | `#a9e0c8` | main button under the pointer |
| `primary-foreground` | `#ffffff` | `#0b2a1f` | text on the main button |
| `destructive` | `#b3261e` | `#ff9a8c` | errors, dangerous actions |
| `brass` | `#d9a441` | `#c9973a` | the light in the logo and the rings of the gate |

Five soft pairs, `green`, `blue`, `amber`, `violet` and `rose`, each with a `-soft` background and a
`-strong` text that has AA contrast on it, colour badges and marks of success or failure.

Two shadows: `raised` for cards, `floating` for what lies above the page (menus, dialogs, the save bar).

## Type and size

- Golos Text, 400/500/600, for Latin and Cyrillic; other scripts use the font of the system. JetBrains Mono for
  addresses, IDs and IPs. Both are self-hosted (SIL Open Font License).
- Text 15 px, help text 14/20 and nothing smaller. Page title 26/32, card title 17/24, sign-in title 32/40 (28/36 on
  phones).
- Fields have 16 px text on a touch screen, because Safari on iOS zooms into anything smaller.
- Controls are 44 px high for a finger and 40 px for a mouse, 48 px on sign-in. Radius 8 px for controls, 12 px for
  cards.

## Layout of the console

| Width | Layout |
|---|---|
| from 1024 px, inside an organization | sidebar: organization, sections, account menu at the bottom. The page is a white sheet beside it |
| below, or without an organization | top bar with a menu button and the account menu |

- `Page` (`shared/ui/page.tsx`) sets the margins, `SplitView` a list beside what is chosen in it.
- **One card, one subject**: a name, at most one short text, then what can be done. Lists and tables reach its frame
  (`flush`).
- Unsaved changes bring up a bar at the bottom that stays in sight.
- Right-to-left languages mirror the page. Use `ms-`, `pe-`, `start-` and `text-start`, never `ml-` or `left-`.

## Rules for screens

1. Start with the task, not with a summary or statistics.
2. Show the effect beside the setting: the name beside the page the user will see, "now" and
   "after" beside a dangerous action.
3. Colour never carries a meaning alone. An error always has text.
4. Disabling a user and replacing a secret ask first, in a dialog that names the object.
5. Sign-in, sign-up and reset use one general message. No screen shows whether an account exists
   (SEC-AUTH-03).
6. On phones, details open under the selected row and lists fold behind a button.

## Components

| shadcn/ui | Used for |
|---|---|
| Button, Input, Field, Label | every screen |
| InputOTP | authenticator code: one real input, six boxes |
| Breadcrumb | every console page (realm, section, page) and the steps above sign-in |
| Card | one subject of a page |
| Select, DropdownMenu | realm, language, account, log filter |
| AlertDialog | disabling a user, replacing a secret |
| Table, Sonner | events, result of an action |

### Breadcrumb

- Every page inside an organization has it, above the title.
- The last part is the open page and not a link; a long name is cut there and whole in the title.
- On sign-in it appears only where there is a way back: sign-up and password reset. After the
  password there is none, so code and set-up have no trail.

### Icons and colour accents

- Icons come from Phosphor (`@phosphor-icons/react`) through `packages/ui/src/icons.tsx`: one thing has one icon
  everywhere. They are decoration, hidden from screen readers, and the text beside them says the same.
  The eye in a password field is a button without text: its label and tooltip say "Show" or "Hide".
- One colour, the colour of quiet text, on no background of their own. An icon is there to be found again: in the
  navigation, on buttons, in lists with several kinds of things. Titles, labels and facts have none.
- The filled variant marks the open one of several (a section, a theme).
- Colour carries a state only: green for success, rose for a failure, amber for a secret. In lists a success is a quiet
  tick and a failure a badge, so the eye finds the failures.
- `Avatar` shows a person: their picture or their initials, in the main colour for who is signed in. `Arch` does the same
  for organizations and applications. Pictures come from our own address only (ADR-0025).
- A role has a dot in its own colour (`RoleDot`). Its name always stands beside it.
- The list of roles is dragged by a handle. Everything that dragging does, the arrow keys on the handle do too.

### Account menu

At the bottom of the sidebar, or at the top right without one, stands who is signed in and their role. It opens the
account menu: name, address, role, settings, theme, language, sign-out. `/settings` shows the same with
room to explain it, and belongs to the person, not to an organization. The role is there to be seen; admin-api decides
what it allows.

## E-mails

The same colours, written into [`render.ts`](../../apps/worker/src/email/render.ts) because mail programs know no
variables. No picture and no address besides the one link, so nothing tracks the reader.
