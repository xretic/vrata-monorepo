// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const de: Language = {
	fallback:
		'Falls die Schaltfläche nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:',
	fromSite: (realm, slug) =>
		`Vrata hat diese E-Mail für „${realm}“ (${slug}) gesendet, eine Website, die ihre Konten hier verwaltet.`,
	fromConsole: 'Diese E-Mail kommt von der Vrata-Konsole.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Bestätigen Sie Ihre E-Mail-Adresse für ${realm}`,
			paragraphs: [
				`Jemand hat mit dieser E-Mail-Adresse ein Konto bei ${realm} erstellt. Wenn Sie das waren, bestätigen Sie die Adresse.`,
				'Der Link funktioniert einmal und läuft nach 24 Stunden ab.',
			],
			action: 'Adresse bestätigen',
			closing:
				'Wenn Sie das nicht waren, ignorieren Sie diese E-Mail und öffnen Sie den Link nicht.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Setzen Sie Ihr Passwort für ${realm} zurück`,
			paragraphs: [
				`Jemand möchte das Passwort Ihres Kontos bei ${realm} zurücksetzen. Wenn Sie das waren, wählen Sie ein neues Passwort.`,
				'Der Link funktioniert einmal und läuft nach 30 Minuten ab. Wenn Sie mehrmals angefragt haben, funktioniert nur der neueste Link.',
			],
			action: 'Neues Passwort wählen',
			closing:
				'Wenn Sie das nicht waren, ignorieren Sie diese E-Mail. Ihr Passwort bleibt gleich.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Sie haben bereits ein Konto bei ${realm}`,
			paragraphs: [
				`Jemand wollte mit dieser E-Mail-Adresse ein Konto bei ${realm} erstellen, aber es gibt schon eines.`,
				'Wenn Sie das waren, melden Sie sich mit Ihrem Passwort an. Wenn Sie es vergessen haben, nutzen Sie auf der Anmeldeseite den Link für ein vergessenes Passwort.',
			],
			closing: 'Wenn Sie das nicht waren, müssen Sie nichts tun.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Ihr Passwort für ${realm} wurde geändert`,
			paragraphs: [
				`Das Passwort Ihres Kontos bei ${realm} wurde geändert: ${when}. Sie wurden überall abgemeldet.`,
			],
			closing: `Wenn Sie das nicht waren, setzen Sie Ihr Passwort sofort zurück und informieren Sie den Administrator von ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `Die Anmeldung in zwei Schritten für ${realm} ist aktiv`,
			paragraphs: [
				`Zu Ihrem Konto bei ${realm} wurde eine Authenticator-App hinzugefügt: ${when}. Ab jetzt brauchen Sie zum Anmelden einen Code daraus.`,
			],
			closing: `Wenn Sie das nicht waren, setzen Sie Ihr Passwort sofort zurück und informieren Sie den Administrator von ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Jemand' }) => ({
			subject: `Sie sind zu ${realm} eingeladen`,
			paragraphs: [
				`${inviter} lädt Sie ein, in der Organisation „${realm}“ in der Vrata-Konsole mitzuarbeiten.`,
				'Melden Sie sich mit dieser E-Mail-Adresse an oder erstellen Sie damit ein Konto und nehmen Sie dann die Einladung an. Sie gilt 7 Tage.',
			],
			action: 'Konsole öffnen',
			closing:
				'Wenn Sie nicht wissen, wer das ist, ignorieren Sie diese E-Mail. Ohne Sie passiert nichts.',
		}),
	},
};
