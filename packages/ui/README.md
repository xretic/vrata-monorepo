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

`cn()` joins class names but does not resolve conflicting Tailwind utilities: add classes to a
component, do not try to override its own.

Coming next: Dialog, Toast and Form on Radix (F0.3b), stories with the a11y addon (F0.3c).
