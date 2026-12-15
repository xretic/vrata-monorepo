// SPDX-License-Identifier: Apache-2.0
export { createDatabase, type DatabaseHandle } from './client.js';
export {
  appendAuditEvent,
  verifyAllAuditChains,
  verifyAuditChain,
  type AuditActorType,
  type AuditEventInput,
  type AuditOutcome,
  type ChainBreak,
  type ChainResult,
  type Database,
  type RealmChainReport,
} from './repositories/audit.js';
export {
  createOidcPayloadStore,
  type OidcAdapter,
  type OidcPayload,
  type OidcPayloadStoreOptions,
} from './repositories/oidc-payloads.js';
export * as schema from './schema/index.js';
