// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { createRequestIdGenerator } from './request-id.js';

describe('createRequestIdGenerator', () => {
  it('never repeats an ID within one process boot', () => {
    const next = createRequestIdGenerator();
    const ids = new Set(Array.from({ length: 1_000 }, () => next()));
    expect(ids.size).toBe(1_000);
  });

  it('does not repeat IDs after a restart', () => {
    const before = createRequestIdGenerator(1_796_000_000_000);
    const after = createRequestIdGenerator(1_796_000_000_001);
    expect(after()).not.toBe(before());
  });

  it('shows no hostname or process ID to clients: boot time and counter only', () => {
    const id = createRequestIdGenerator(1_796_000_000_000)();
    expect(id).toBe(`${(1_796_000_000_000).toString(36)}-1`);
  });
});
