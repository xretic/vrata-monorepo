// SPDX-License-Identifier: Apache-2.0
// license.state@1 (ADR-0014 catalog, ADR-0015 states). The open-source build always reports
// `community`. A license state never affects end-user sign-in.

import { defineExtensionPoint } from '../define.js';

export const LICENSE_STATES = ['community', 'valid', 'grace', 'expired', 'invalid'] as const;
export type LicenseStateName = (typeof LICENSE_STATES)[number];

export interface LicenseState {
  readonly state: LicenseStateName;
  /** Enterprise entitlements currently granted; empty in the community state. */
  readonly entitlements: readonly string[];
}

export interface LicenseStateProvider {
  current(): LicenseState;
}

const COMMUNITY: LicenseState = Object.freeze({
  state: 'community',
  entitlements: Object.freeze([]),
});

/** Core default: no license, no entitlements. */
export const communityLicense: LicenseStateProvider = Object.freeze({
  current: () => COMMUNITY,
});

export const licenseStatePoint = defineExtensionPoint<LicenseStateProvider, 'one'>({
  id: 'license.state',
  version: 1,
  cardinality: 'one',
  // A failing provider means "community": enterprise features off, sign-in unaffected.
  failure: 'closed',
  defaults: [communityLicense],
});
