# UI design: Gate

How the sign-in pages and the console look and behave. The mock-ups are on the private
[Vrata design canvas](https://claude.ai/artifact/PaLYQHjyr2BrkahHjHP6TT), page "Gate". This page
holds what the code needs, so nobody depends on the canvas.

## The idea

The sign-in page is a gate. A green leaf stands at the side and opens a little further with each
step: sign-in, code, consent, return. The console is quiet and puts each setting next to what it
changes.

| Step | Leaf width | Slant (top and bottom) | Height on phones |
|---|---|---|---|
| Sign-in, sign-up, reset | 50% | 7% | 132 px |
| Code, TOTP set-up | 37% | 11% | 96 px |
| Consent | 24% | 16% | 64 px |
| Return to the app | 9% | 24% | 32 px |

On phones the leaf is at the top. The change takes 0.7 s; with `prefers-reduced-motion` it is
instant. The leaf is decoration: `aria-hidden`, no text on it.

## Tokens

Names follow shadcn/ui. `leaf` tokens are ours.

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | `#ffffff` | `#121715` | page |
| `foreground` | `#17211d` | `#e9efec` | text |
| `muted` | `#eff2f0` | `#1e2522` | side list, hover |
| `muted-foreground` | `#56615c` | `#a0ada7` | help text |
| `border` | `#dce2de` | `#2c3531` | lines |
| `input` | `#84908a` | `#6e7c75` | field borders |
| `primary` | `#14533f` | `#8fd3b6` | main button, focus ring |
| `primary-foreground` | `#ffffff` | `#0b2a1f` | text on the main button |
| `destructive` | `#b3261e` | `#ff9a8c` | errors, dangerous actions |
| `leaf` | `#14533f` | `#0f3e30` | the gate |
| `leaf-seam` | `#0f4232` | `#0a2e23` | lines between boards |
| `leaf-edge` | `#2b7a60` | `#24664f` | edge of the leaf |
| `surface` | `#f7f9f8` | `#171d1a` | quiet panels |
| `brass` | `#d9a441` | `#c9973a` | the handle of the gate, nothing else |

Five soft pairs, `green`, `blue`, `amber`, `violet` and `rose`, each with a `-soft` background and a
`-strong` text that has AA contrast on it, colour badges and marks of success or failure.

An organization can have its own logo and main colour (F1.2). The colour replaces `primary`, `ring` and the
`leaf` colours. Its contrast is checked when it is saved (`packages/contracts/src/branding.ts`: at least
4.5:1 against `muted` of the light theme). For the dark theme `apps/login/src/server/brand-css.ts` makes it
lighter until it is as easy to read there. The colour pairs of badges stay as they are.

## Type and size

- Golos Text, 400/500/600. It covers all four languages. JetBrains Mono for addresses, IDs and
  IPs. Both are self-hosted (SIL Open Font License).
- Text 16/24, help text 15/22 and nothing smaller. Screen title 30/36, sign-in title 34/40.
- Controls are 44 px high, 48 px on sign-in. Radius 8 px for controls, 10 to 12 px for blocks.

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
| Breadcrumb | every console page (realm, section, page) and the steps beside sign-in |
| NavigationMenu, Sheet | top navigation, menu on phones |
| Select, DropdownMenu | realm, language, account, log filter |
| RadioGroup, Checkbox | new application |
| AlertDialog | disabling a user, replacing a secret |
| Table, Sonner | events, result of an action |

### Breadcrumb

- It is the only place that names the realm, so every page of the console has it, above the title.
- The last part is the open page and not a link; a long name is cut there and whole in the title.
- On sign-in it appears only where there is a way back: sign-up and password reset. After the
  password there is none, so code, set-up and consent have no trail.

### Icons and colour accents

- Icons come from Phosphor (`@phosphor-icons/react`) through `packages/ui/src/icons.tsx`: one thing has one icon
  everywhere. They are decoration, hidden from screen readers, and the text beside them says the same.
- One colour, the colour of quiet text, on no background of their own. An icon is there to be found again: in the
  navigation, on buttons, in lists with several kinds of things. Titles, labels and facts have none.
- The filled variant marks the open one of several (a section, a theme).
- Colour carries a state only: green for success, rose for a failure, amber for a secret.
- `Avatar` shows initials, in the main colour for the person who is signed in. No picture of a person is loaded
  from anywhere.

### Account menu

The badge at the top right shows who is signed in and their role. It opens the account menu: name, address, role,
settings, theme, language, sign-out. `/settings` shows the same with room to explain it, and belongs to the person,
not to an organization. The role is there to be seen; admin-api decides what it allows.

## Not settled yet

- No mock-ups yet for sign-up, e-mail confirmation, password reset and TOTP set-up (F1.4, F1.5,
  F1.7).
- The interaction details the login page gets from the idp do not say whether the realm allows
  sign-up or how long a password must be. The page needs both: to show or hide "Create an
  account", and to state the minimum length before the user submits.
