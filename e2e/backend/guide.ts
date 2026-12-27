// SPDX-License-Identifier: Apache-2.0
// For trying the stack by hand: sample accounts, their current 6-digit codes, and the mail.
import { Secret, TOTP } from 'otpauth';
import { mail, people } from './directory.ts';
import { ORIGINS, readGenerated } from './settings.ts';

const escape = (text: string) =>
	text.replace(/[&<>"']/g, (char) => `&#${String(char.charCodeAt(0))};`);
const link = (url: string, text = url) => `<a href="${escape(url)}">${escape(text)}</a>`;
const row = (cells: readonly string[]) =>
	`<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;

const ACCOUNTS = [
	['admin@example.test', 'Console: may change everything'],
	['reader@example.test', 'Console: may only look'],
	['nobody@example.test', 'Console: has no role'],
	['first@example.test', 'Console: sets a password and an authenticator first, link below'],
	['alice@example.test', 'Demo app'],
	['dana@example.test', 'Demo app, with an authenticator app'],
] as const;

export function guidePage(): string {
	const accounts = ACCOUNTS.map(([email, use]) => {
		const totp = people.find((one) => one.email === email)?.totp;
		const code =
			totp === undefined ? '' : new TOTP({ secret: Secret.fromBase32(totp) }).generate();
		return row([email, use, `<code>${code}</code>`]);
	});
	const letters = mail.map(({ to, link: url }) => row([escape(to), link(url)])).reverse();
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="10">
<title>Vrata with sample data</title><style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:60rem;margin:3rem auto;padding:0 1rem}td{padding:.35rem 1.5rem .35rem 0;vertical-align:top;overflow-wrap:anywhere}code{font-size:1.1em}</style></head><body>
<h1>Vrata with sample data</h1>
<p>${link(`${ORIGINS.console}/`, 'Open the console')} or ${link(`${ORIGINS.demo}/`, 'open the demo app')}. The browser warns about the certificate: it was made on this computer.</p>
<p>Password of every account: <code>${escape(readGenerated().password)}</code></p>
<h2>Accounts and their codes right now</h2><table>${accounts.join('')}</table>
<h2>Mail, newest first</h2><table>${letters.join('')}</table>
<p>This page reloads every 10 seconds. The data starts over with the stack.</p></body></html>`;
}
