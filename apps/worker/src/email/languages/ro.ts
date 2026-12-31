// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const ro: Language = {
	fallback: 'Dacă butonul nu funcționează, copiați acest link în browser:',
	fromSite: (realm, slug) =>
		`Vrata a trimis acest e-mail pentru „${realm}” (${slug}), un site care își păstrează conturile aici.`,
	fromConsole: 'Acest e-mail provine din consola Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Confirmați adresa de e-mail pentru ${realm}`,
			paragraphs: [
				`Cineva a creat un cont la ${realm} cu această adresă de e-mail. Dacă ați fost dvs., confirmați adresa.`,
				'Linkul funcționează o singură dată și expiră după 24 de ore.',
			],
			action: 'Confirmă adresa',
			closing: 'Dacă nu ați fost dvs., ignorați acest e-mail și nu deschideți linkul.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Resetați parola pentru ${realm}`,
			paragraphs: [
				`Cineva a cerut resetarea parolei contului dvs. de la ${realm}. Dacă ați fost dvs., alegeți o parolă nouă.`,
				'Linkul funcționează o singură dată și expiră după 30 de minute. Dacă ați cerut de mai multe ori, funcționează doar cel mai nou link.',
			],
			action: 'Alege o parolă nouă',
			closing: 'Dacă nu ați fost dvs., ignorați acest e-mail. Parola rămâne aceeași.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Aveți deja un cont la ${realm}`,
			paragraphs: [
				`Cineva a încercat să creeze un cont la ${realm} cu această adresă de e-mail, dar există deja unul.`,
				'Dacă ați fost dvs., conectați-vă cu parola. Dacă ați uitat-o, folosiți linkul pentru parolă uitată de pe pagina de conectare.',
			],
			closing: 'Dacă nu ați fost dvs., nu trebuie să faceți nimic.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Parola dvs. pentru ${realm} a fost schimbată`,
			paragraphs: [
				`Parola contului dvs. de la ${realm} a fost schimbată: ${when}. Ați fost deconectat de peste tot.`,
			],
			closing: `Dacă nu ați fost dvs., resetați parola acum și anunțați administratorul ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `Conectarea în doi pași este activă pentru ${realm}`,
			paragraphs: [
				`O aplicație de autentificare a fost adăugată la contul dvs. de la ${realm}: ${when}. De acum, pentru conectare este nevoie de un cod din ea.`,
			],
			closing: `Dacă nu ați fost dvs., resetați parola acum și anunțați administratorul ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Cineva' }) => ({
			subject: `Sunteți invitat la ${realm}`,
			paragraphs: [
				`${inviter} vă invită să lucrați în organizația „${realm}” din consola Vrata.`,
				'Conectați-vă sau creați un cont cu această adresă de e-mail, apoi acceptați invitația. Este valabilă 7 zile.',
			],
			action: 'Deschide consola',
			closing:
				'Dacă nu știți cine este, ignorați acest e-mail. Nu se întâmplă nimic fără dvs.',
		}),
	},
};
