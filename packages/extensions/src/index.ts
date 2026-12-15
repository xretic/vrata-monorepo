// SPDX-License-Identifier: Apache-2.0
export {
  contribute,
  defineExtension,
  defineExtensionPoint,
  type Cardinality,
  type Contribution,
  type ExtensionPoint,
  type FailureMode,
  type VrataExtension,
} from './define.js';
export {
  eventsSubscriberPoint,
  type DispatchedEvent,
  type EventSubscriber,
} from './points/events-subscriber.js';
export {
  healthContributorPoint,
  type HealthContributor,
  type HealthResult,
} from './points/health-contributor.js';
export {
  LICENSE_STATES,
  communityLicense,
  licenseStatePoint,
  type LicenseState,
  type LicenseStateName,
  type LicenseStateProvider,
} from './points/license-state.js';
export {
  ExtensionBootstrapError,
  createRegistry,
  type ExtensionRegistry,
  type InactiveExtension,
  type RegistryOptions,
} from './registry.js';
