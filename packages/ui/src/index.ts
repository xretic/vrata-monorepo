// SPDX-License-Identifier: Apache-2.0
// Shared UI for login, console and demo-rp. Styles: import '@vrata/ui/theme.css' after Tailwind.

export { Alert, type AlertProps, type AlertTone } from './components/alert.js';
export {
  Button,
  buttonClasses,
  type ButtonProps,
  type ButtonSize,
  type ButtonStyle,
  type ButtonVariant,
} from './components/button.js';
export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from './components/card.js';
export { Input, type InputProps } from './components/input.js';
export { FieldHint, Label, type FieldHintProps, type LabelProps } from './components/label.js';
export { VrataMark } from './components/vrata-mark.js';
export { LocaleSwitcher, type LocaleSwitcherProps } from './i18n/locale-switcher.js';
export {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_NAMES,
  LOCALES,
  isLocale,
  negotiateLocale,
  parseAcceptLanguage,
  type Locale,
  type LocaleSources,
} from './i18n/locales.js';
export { cn } from './lib/cn.js';
