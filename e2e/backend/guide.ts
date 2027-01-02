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

/** The colours of docs/architecture/ui-design.md. */
const STYLE = `
:root{color-scheme:light dark;--line:light-dark(#dbe2de,#2a3430);--card:light-dark(#fff,#131a17);--quiet:light-dark(#55625c,#a0ada7);--green:light-dark(#14533f,#8fd3b6)}
body{font:15px/1.5 system-ui,sans-serif;max-width:56rem;margin:0 auto;padding:3rem 1.25rem;background:light-dark(#f1f4f2,#0b100e);color:light-dark(#14201b,#e8efeb)}
h1{font-size:26px;line-height:32px;margin:0 0 .25rem;letter-spacing:-.018em}h2{font-size:17px;margin:2rem 0 .75rem}p{margin:0;color:var(--quiet)}
nav{display:flex;flex-wrap:wrap;gap:.5rem;margin:1.25rem 0 1.5rem}nav a{padding:.6rem 1rem;border-radius:8px;background:var(--green);color:light-dark(#fff,#0b2a1f);font-weight:600;text-decoration:none}
table{width:100%;border-collapse:separate;border-spacing:0;border:1px solid var(--line);border-radius:12px;background:var(--card)}td{padding:.7rem 1rem;vertical-align:top;overflow-wrap:anywhere}td:first-child,td code{white-space:nowrap}td:last-child{text-align:end}tr+tr td{border-top:1px solid var(--line)}td:nth-child(2):not(:last-child){color:var(--quiet)}td:nth-child(2):last-child{text-align:start}
a{color:var(--green)}code{font:600 1em ui-monospace,monospace;color:light-dark(#14201b,#e8efeb);user-select:all}table:empty{display:none}footer{margin-top:2rem}
@media (max-width:36rem){body{padding:2rem 1rem}td{padding:.7rem .5rem}td:first-child{padding-inline-start:.75rem}td:last-child{padding-inline-end:.75rem}}
`;

export function guidePage(): string {
	const accounts = ACCOUNTS.map(([email, use]) => {
		const totp = people.find((one) => one.email === email)?.totp;
		const code =
			totp === undefined ? '' : new TOTP({ secret: Secret.fromBase32(totp) }).generate();
		return row([email, use, `<code>${code}</code>`]);
	});
	const letters = mail.map(({ to, link: url }) => row([escape(to), link(url)])).reverse();
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="10">
<title>Vrata with sample data</title><style>${STYLE}</style></head><body>
<h1>Vrata with sample data</h1>
<p>The browser warns about the certificate: it was made on this computer.</p>
<nav>${link(`${ORIGINS.console}/`, 'Open the console')}${link(`${ORIGINS.demo}/`, 'Open the demo app')}</nav>
<p>Password of every account: <code>${escape(readGenerated().password)}</code></p>
<h2>Accounts and their codes right now</h2><table>${accounts.join('')}</table>
<h2>Mail, newest first</h2><table>${letters.join('')}</table>
<footer><p>This page reloads every 10 seconds. The data starts over with the stack.</p></footer></body></html>`;
}
