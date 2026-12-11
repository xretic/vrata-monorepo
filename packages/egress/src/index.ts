// SPDX-License-Identifier: Apache-2.0
// Public API of @vrata/egress: the client and the block-list data. The address policy
// (policy.ts) is deliberately not exported: a URL that passed only the precheck is not safe
// to fetch with another client.
export {
  createEgressClient,
  type EgressClient,
  type EgressClientOptions,
  type EgressError,
  type EgressRequest,
  type EgressResponse,
  type EgressResult,
  type ResolvedAddress,
  type Resolver,
} from './client.js';
export {
  BLOCKED_IPV4,
  BLOCKED_IPV6_GLOBAL,
  IPV6_GLOBAL_UNICAST,
  NAT64_WELL_KNOWN,
  type AddressRange,
} from './ranges.js';
