# packages/ui 🟢

Shared React components for `login`, `console` and `demo-rp`: shadcn/ui components on Radix
primitives, styled with Tailwind CSS 4 and design tokens exposed as CSS variables.

## Rules

- Components are accessible by default (labels, focus rings, keyboard, ARIA from Radix).
- Theming only through CSS variables (`--vrata-color-primary`, `--vrata-radius`, …), so one place changes them for
  every app. What they mean is in [UI design](../../docs/architecture/ui-design.md).
- No data fetching, no app logic, no environment access. Props in, UI out.
- No external assets (fonts are self-hosted, icons from `@phosphor-icons/react` through `src/icons.tsx`).
- Every component has a story (Storybook/Ladle) with the a11y addon passing.
- This is a good place for first contributions: small, visual, low risk.
