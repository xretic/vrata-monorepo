// SPDX-License-Identifier: Apache-2.0
import { isIPv4, isIPv6 } from 'node:net';

/** The groups of an IPv6 address as numbers; `isIPv6` has already accepted the text. */
function groups(address: string): number[] {
	const [head = '', tail] = address.split('::');
	const parse = (part: string) =>
		part === '' ? [] : part.split(':').map((group) => Number.parseInt(group, 16));
	const left = parse(head);
	if (tail === undefined) return left;
	const right = parse(tail);
	return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right];
}

/**
 * What counts as one client for a limit: an IPv4 address, or the /64 network of an IPv6 address,
 * since every home connection can pick any of its 2^64 addresses for each request.
 */
export function clientKey(address: string): string {
	const plain = address.split('%', 1)[0] ?? '';
	const mapped = /^::ffff:([\d.]+)$/i.exec(plain)?.[1];
	if (mapped !== undefined && isIPv4(mapped)) return mapped;
	if (!isIPv6(plain) || plain.includes('.')) return plain;
	const network = groups(plain)
		.slice(0, 4)
		.map((group) => group.toString(16));
	return `${network.join(':')}::/64`;
}
