// SPDX-License-Identifier: Apache-2.0
// Request IDs. The idp makes every ID itself and never takes one from the request: Caddy
// forwards a client's `X-Request-Id` unchanged today, so trusting it from the proxy would let a
// client log its traffic under someone else's ID. Caddy setting the header at the edge (threat
// model TB2) and the idp trusting it from the proxy land together in B0.6.
//
// Not random: node:crypto stays in packages/crypto (B1.1 brings a random token). Unique per
// process boot: boot time plus one counter shared by both listeners. No hostname or PID, which
// would show infrastructure details in every public response. Accepted until then: two
// replicas that boot in the same millisecond share a sequence.

export function createRequestIdGenerator(bootTime: number = Date.now()): () => string {
  const boot = bootTime.toString(36);
  let counter = 0;
  return () => {
    counter += 1;
    return `${boot}-${counter.toString(36)}`;
  };
}
