// SPDX-License-Identifier: Apache-2.0
// realms.settings (docs/architecture/data-model.md). Stored as JSON, parsed on every read; every
// field has a default so an empty object is a valid, closed-by-default realm.

import { z } from 'zod';

/** Languages of the login app and of the e-mails. May grow. */
export const LOCALES = ['en', 'cs', 'uk', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];

export const realmSettings = z.strictObject({
  /** Language of the e-mails; users have no language of their own yet. */
  locale: z.enum(LOCALES).default('en'),
  registration: z.strictObject({ enabled: z.boolean().default(false) }).default({ enabled: false }),
  password: z
    .strictObject({
      /** SEC-AUTH-02: 15 by default; 8–14 only when MFA is required (checked in @vrata/domain). */
      minLength: z.int().min(8).max(128).optional(),
    })
    .default({}),
  mfa: z.strictObject({ required: z.boolean().default(false) }).default({ required: false }),
});
export type RealmSettings = z.infer<typeof realmSettings>;
