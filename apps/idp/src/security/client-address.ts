// SPDX-License-Identifier: Apache-2.0
import { isIPv6 } from 'node:net';

/** An IPv4 address at the end of an IPv6 one, as the two groups it stands for. */
function withoutDots(address: string): string {
	return address.replace(/[\d.]+$/, (tail) => {
		const [a = 0, b = 0, c = 0, d = 0] = tail.split('.').map(Number);
		return tail.includes('.')
			? `${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`
			: tail;
	});
}

/** The groups of an IPv6 address as numbers; `isIPv6` has already accepted the text. */
function groups(address: string): number[] {
	const [head = '', tail] = withoutDots(address).split('::');
	const parse = (part: string) =>
		part === '' ? [] : part.split(':').map((group) => Number.parseInt(group, 16));
	const left = parse(head);
	if (tail === undefined) return left;
	const right = parse(tail);
	return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right];
}

/** The IPv4 address in `::ffff:a.b.c.d`, however it is written (`::ffff:cb00:7107`). */
function mappedIpv4(address: readonly number[]): string | undefined {
	const [high = 0, low = 0] = address.slice(6);
	return address.slice(0, 6).join(':') === `0:0:0:0:0:${String(0xffff)}`
		? [high >> 8, high & 255, low >> 8, low & 255].join('.')
		: undefined;
}

/**
 * What counts as one client for a limit: an IPv4 address, or the /64 network of an IPv6 address,
 * since every home connection can pick any of its 2^64 addresses for each request.
 */
export function clientKey(address: string): string {
	const plain = address.split('%', 1)[0] ?? '';
	if (!isIPv6(plain)) return plain;
	const parts = groups(plain);
	const ipv4 = mappedIpv4(parts);
	if (ipv4 !== undefined) return ipv4;
	if (plain.includes('.')) return plain;
	const network = parts.slice(0, 4).map((group) => group.toString(16));
	return `${network.join(':')}::/64`;
}
