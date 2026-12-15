// SPDX-License-Identifier: Apache-2.0
// oidc-provider ships no types for its reference in-memory adapter; just what the contract
// tests use.
declare module 'oidc-provider/lib/adapters/memory_adapter.js' {
  import type { OidcAdapter } from '../src/repositories/oidc-payloads.js';

  export function createMemoryAdapter(clockTolerance?: number): (model: string) => OidcAdapter;
}
