// SPDX-License-Identifier: Apache-2.0
// Turns the words of a mail into HTML and plain text. Everything is escaped here, in one place:
// callers pass text, never markup. No images, no remote resources, nothing that tracks.

export interface MailContent {
	readonly language: string;
	readonly subject: string;
	readonly paragraphs: readonly string[];
	readonly action?: {
		readonly label: string;
		readonly url: string;
		/** Introduces the link itself, for programs that do not show the button. */
		readonly fallback: string;
	};
	readonly closing: string;
	/** Who sent it: a site can call itself what it likes, and this line is ours. */
	readonly origin: string;
}

const ENTITIES: Readonly<Record<string, string>> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;',
};
const escape = (text: string): string => text.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? '');

/** Some mail programs drop the attributes of <html>, so the card has the direction too. */
const directionOf = (language: string): 'ltr' | 'rtl' => (language === 'ar' ? 'rtl' : 'ltr');

/** The colours of docs/architecture/ui-design.md, written out: mail programs know no variables. */
const STYLE = {
	body: 'margin:0;padding:32px 16px;background:#f1f4f2;color:#14201b;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5',
	card: 'max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #dbe2de;border-radius:12px',
	heading: 'margin:0 0 16px;font-size:22px;line-height:1.3;letter-spacing:-0.01em',
	paragraph: 'margin:0 0 16px',
	button: 'display:inline-block;margin:8px 0;padding:12px 22px;background:#14533f;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600',
	small: 'margin:0 0 16px;font-size:13px;color:#55625c;word-break:break-all',
	closing: 'margin:0;font-size:14px;color:#55625c',
	origin: 'margin:24px 0 0;padding-top:16px;border-top:1px solid #dbe2de;font-size:13px;color:#55625c',
};

export function renderHtml(content: MailContent): string {
	const { action } = content;
	const direction = directionOf(content.language);
	const lines = [
		`<h1 style="${STYLE.heading}">${escape(content.subject)}</h1>`,
		...content.paragraphs.map((text) => `<p style="${STYLE.paragraph}">${escape(text)}</p>`),
		...(action === undefined
			? []
			: [
					`<p style="${STYLE.paragraph}"><a href="${escape(action.url)}" style="${STYLE.button}">${escape(action.label)}</a></p>`,
					`<p style="${STYLE.small}">${escape(action.fallback)}<br><span dir="ltr">${escape(action.url)}</span></p>`,
				]),
		`<p style="${STYLE.closing}">${escape(content.closing)}</p>`,
		`<p style="${STYLE.origin}">${escape(content.origin)}</p>`,
	];
	return [
		'<!doctype html>',
		`<html lang="${escape(content.language)}" dir="${direction}">`,
		'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width">',
		`<title>${escape(content.subject)}</title></head>`,
		`<body style="${STYLE.body}"><div dir="${direction}" style="${STYLE.card}">`,
		...lines,
		'</div></body></html>',
	].join('\n');
}

export function renderText(content: MailContent): string {
	const { action } = content;
	return [
		...content.paragraphs,
		...(action === undefined ? [] : [`${action.label}:\n${action.url}`]),
		content.closing,
		`-- \n${content.origin}`,
	].join('\n\n');
}
