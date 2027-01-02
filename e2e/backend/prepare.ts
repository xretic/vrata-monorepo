// SPDX-License-Identifier: Apache-2.0
// Makes a certificate for https://localhost, whenever there is none that lasts another day, and random test secrets in
// `.tmp/`, once.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TMP } from './settings.ts';

const random = (format: 'hex' | 'base64') =>
	execFileSync('openssl', ['rand', `-${format}`, '32'], { encoding: 'utf8' }).trim();

const file = (name: string) => fileURLToPath(new URL(name, TMP));

function isCertificateGood(): boolean {
	if (!existsSync(file('localhost.key')) || !existsSync(file('localhost.pem'))) return false;
	try {
		const day = String(24 * 60 * 60);
		execFileSync(
			'openssl',
			['x509', '-checkend', day, '-noout', '-in', file('localhost.pem')],
			{
				stdio: 'ignore',
			},
		);
		return true;
	} catch {
		return false;
	}
}

mkdirSync(TMP, { recursive: true });
if (!isCertificateGood()) {
	execFileSync(
		'openssl',
		[
			...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'],
			...['-days', '30', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'],
			...['-keyout', file('localhost.key'), '-out', file('localhost.pem')],
		],
		// Git Bash would turn "/CN=localhost" into a path.
		{ stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
	);
}
if (!existsSync(file('generated.json'))) {
	writeFileSync(
		file('generated.json'),
		JSON.stringify({
			consoleClientSecret: random('hex'),
			demoClientSecret: random('hex'),
			sessionKey: random('base64'),
			valkeyPassword: random('hex'),
			cookieKey: random('hex'),
			password: `fake-${random('hex').slice(0, 20)}`,
		}),
		{ mode: 0o600 },
	);
}
