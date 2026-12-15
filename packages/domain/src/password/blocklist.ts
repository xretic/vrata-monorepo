// SPDX-License-Identifier: Apache-2.0
// Blocklist of common and breached passwords (SEC-AUTH-02). The data is a sorted list of
// normalised, lower-cased entries; lookups are a binary search, so 100 000 entries cost about
// 17 comparisons. Loading the file is the caller's job: this package does no I/O.

export interface PasswordBlocklist {
  readonly size: number;
  /** `candidate` must already be normalised (see `normalizePassword`). Case-insensitive. */
  has(candidate: string): boolean;
}

/**
 * The form every entry and every lookup is compared in: NFKC, then lower case. Lower-casing
 * makes "Password1" as blocked as "password1".
 */
export function blocklistKey(normalized: string): string {
  return normalized.toLowerCase();
}

/**
 * Builds a blocklist from entries that are already in key form and strictly ascending by UTF-16
 * code units (what `Array.prototype.sort()` produces). Throws otherwise: an unsorted list would
 * make the binary search silently miss entries.
 */
export function createBlocklist(sortedKeys: readonly string[]): PasswordBlocklist {
  let previous: string | undefined;
  for (const [index, entry] of sortedKeys.entries()) {
    if (entry.length === 0 || blocklistKey(entry.normalize('NFKC')) !== entry) {
      throw new TypeError(`createBlocklist: entry ${String(index + 1)} is not in key form`);
    }
    if (previous !== undefined && !(previous < entry)) {
      throw new TypeError(`createBlocklist: entry ${String(index + 1)} is not strictly ascending`);
    }
    previous = entry;
  }
  const keys = Object.freeze([...sortedKeys]);
  return Object.freeze({
    size: keys.length,
    has(candidate: string): boolean {
      const key = blocklistKey(candidate);
      let low = 0;
      let high = keys.length - 1;
      while (low <= high) {
        const middle = (low + high) >>> 1;
        // `low <= middle <= high` stays inside the array, so the entry always exists.
        const entry = String(keys.at(middle));
        if (entry === key) return true;
        if (entry < key) low = middle + 1;
        else high = middle - 1;
      }
      return false;
    },
  });
}

/**
 * Parses the bundled file format: one entry per line, any order, duplicates and blank lines
 * allowed. Entries are normalised and lower-cased, then sorted and de-duplicated.
 */
export function parseBlocklist(text: string): PasswordBlocklist {
  const keys = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const entry = line.trim();
    if (entry.length > 0) keys.add(blocklistKey(entry.normalize('NFKC')));
  }
  return createBlocklist([...keys].sort());
}
