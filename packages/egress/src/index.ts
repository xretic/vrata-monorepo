// SPDX-License-Identifier: Apache-2.0
// Public API of @vrata/egress. The address policy (policy.ts) is deliberately not exported:
// a URL that passed only the precheck is not safe to fetch with another client. The HTTP
// client arrives in B1.5b; until then only the block-list data is public.
export {
  BLOCKED_IPV4,
  BLOCKED_IPV6_GLOBAL,
  IPV6_GLOBAL_UNICAST,
  NAT64_WELL_KNOWN,
  type AddressRange,
} from './ranges.js';
