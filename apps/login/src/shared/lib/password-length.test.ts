// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { passwordLength } from './password-length';

describe('passwordLength', () => {
  it('SEC-AUTH-02: counts characters after NFKC, not UTF-16 units', () => {
    expect(passwordLength('four')).toBe(4);
    expect(passwordLength('🔑🔑')).toBe(2);
    expect(passwordLength('e\u0301')).toBe(1);
    expect(passwordLength('\uFB01')).toBe(2);
  });
});
