// SPDX-License-Identifier: Apache-2.0

/**
 * Joins class names and drops empty ones. Unlike tailwind-merge it does not resolve
 * conflicting utilities: a className passed to a component is appended, so prefer adding
 * classes over overriding the component's own (one dependency fewer in the login page).
 */
export function cn(...classes: readonly (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}
