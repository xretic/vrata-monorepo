// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { pageProblem } from './page-uri';

describe('pageProblem', () => {
	it.each([
		['https://app.example.com/verify', undefined],
		['', 'missing'],
		['https://*.example.com/verify', 'wildcard'],
		['app.example.com/verify', 'notUrl'],
		['https://', 'notUrl'],
		['http://app.example.com/verify', 'scheme'],
		['data:text/html,verify', 'scheme'],
		['https://app.example.com/#x', 'fragment'],
		['https://app.example.com/#', 'fragment'],
		['https://user:pass@app.example.com/', 'credentials'],
		[`https://app.example.com/${'a'.repeat(2_048)}`, 'tooLong'],
	])('SEC-API-06: %s → %s', (value, problem) => {
		expect(pageProblem(value)).toBe(problem);
	});
});
