// SPDX-License-Identifier: Apache-2.0

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** The visitor's colour theme. Readable by scripts, holds nothing secret. */
export const THEME_COOKIE = '__Host-vrata-theme';

export function parseTheme(value: unknown): Theme {
  return THEMES.find((theme) => theme === value) ?? 'system';
}
