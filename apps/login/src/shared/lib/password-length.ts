// SPDX-License-Identifier: Apache-2.0

/** The server default (SEC-AUTH-02). The idp does not tell the pages about another minimum yet. */
export const MIN_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_LENGTH = 128;

/** Length as the server counts it: characters after NFKC normalisation (SEC-AUTH-02). */
export function passwordLength(password: string): number {
  return Array.from(password.normalize('NFKC')).length;
}
