// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest';
import { decideDocker } from './docker.js';

it('trusts the answer of scripts/test.mjs, so a dying engine fails tests instead of skipping them', () => {
  const probe = vi.fn(() => false);
  expect(decideDocker({ answer: '1', ci: 'true' }, probe)).toBe(true);
  expect(decideDocker({ answer: '0', ci: undefined }, probe)).toBe(false);
  expect(probe).not.toHaveBeenCalled();
});

it('asks Docker itself without that answer, and never skips in CI', () => {
  const none = { answer: undefined, ci: undefined };
  expect(decideDocker(none, () => true)).toBe(true);
  expect(decideDocker(none, () => false)).toBe(false);
  expect(decideDocker({ ...none, ci: '' }, () => false)).toBe(false);
  expect(() => decideDocker({ ...none, ci: 'true' }, () => false)).toThrow(
    /No Docker engine in CI/,
  );
});
