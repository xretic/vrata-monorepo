# @vrata/ui

Shared React components and design tokens for `login`, `console` and `demo-rp`.

## Use it in an app

```css
/* src/app/globals.css */
@import 'tailwindcss';
@import '@vrata/ui/theme.css';
```

```tsx
import { Button, Card, CardHeader, CardTitle } from '@vrata/ui';
```

The app needs `tailwindcss` and `@tailwindcss/postcss` with a `postcss.config.mjs`.

## Design

Calm and native, in the spirit of GitHub and Apple sign-in pages: the system font, neutral
grays, one accent color, thin borders, almost no shadow, no gradients. Light and dark mode
follow the system; `<html data-theme="light|dark">` forces one.

## Tokens

All tokens are CSS variables in `src/theme.css`, named `--vrata-*`, each a `light-dark()`
pair. Tailwind utilities are mapped onto them, so components use `bg-surface`, `text-fg`,
`text-fg-muted`, `border-border`, `bg-primary`, `rounded-ui` and so on.

Realm branding (F1.2) overrides variables only, for example:

```css
:root {
  --vrata-color-primary: #1a7f37;
  --vrata-color-primary-hover: #1c8139;
  --vrata-radius: 12px;
}
```

| Group | Variables |
|---|---|
| Surfaces | `canvas` (page), `surface` (cards, fields), `subtle`, `border`, `border-muted` |
| Text | `fg`, `fg-muted` |
| Brand | `primary`, `primary-hover`, `primary-fg`, `focus`, `link` |
| Feedback | `danger`, `success`, `warning`, `info`, each with `-subtle` and `-border` |
| Shape | `radius`, `radius-lg` |

## Components

| Component | Notes |
|---|---|
| `Button`, `buttonClasses()` | variants `primary`, `secondary`, `ghost`, `danger`; sizes `sm`, `md`, `lg`; `type` defaults to `button` |
| `Input` | set `aria-invalid` for the error state; the red border follows it |
| `Label`, `FieldHint` | connect with `htmlFor` / `aria-describedby` |
| `Card` + `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` | |
| `Alert` | tones `info`, `success`, `warning`, `danger`; danger is `role="alert"` |
| `VrataMark` | decorative unless given `aria-label` |
| `Dialog` + `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogClose` | Radix: focus trap, Escape, inert page; `closeLabel` is required (translated); destructive confirmations name the object in the title |
| `ToastProvider`, `ToastViewport`, `Toast`, `ToastTitle`, `ToastDescription`, `ToastClose` | Radix: announced, pauses on hover, F8 jumps to it; `danger` interrupts the screen reader; never put a secret in a toast |
| `LocaleSwitcher`, `negotiateLocale()` | language menu and the `ui_locales` → cookie → `Accept-Language` choice (F0.4) |

`cn()` joins class names but does not resolve conflicting Tailwind utilities: add classes to a
component, do not try to override its own.

See every component in its states at http://localhost:3200/dev/ui while `pnpm dev` runs (the console's development-only gallery; it is a 404 in production builds).

Coming next: a Form wrapper when the first console form needs it (F1.11), stories with the a11y addon (F0.3c).
