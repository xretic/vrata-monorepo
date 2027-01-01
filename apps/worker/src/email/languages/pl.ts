// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const pl: Language = {
	fallback: 'Jeśli przycisk nie działa, skopiuj ten link do przeglądarki:',
	fromSite: (realm, slug) =>
		`Vrata wysłała ten e-mail w imieniu witryny „${realm}” (${slug}), która prowadzi tu swoje konta.`,
	fromConsole: 'Ten e-mail pochodzi z konsoli Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Potwierdź swój adres e-mail dla ${realm}`,
			paragraphs: [
				`Ktoś utworzył konto w ${realm} z tym adresem e-mail. Jeśli to Ty, potwierdź adres.`,
				'Link działa raz i wygasa po 24 godzinach.',
			],
			action: 'Potwierdź adres',
			closing: 'Jeśli to nie Ty, zignoruj ten e-mail i nie otwieraj linku.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Zresetuj hasło do ${realm}`,
			paragraphs: [
				`Ktoś poprosił o zresetowanie hasła do Twojego konta w ${realm}. Jeśli to Ty, wybierz nowe hasło.`,
				'Link działa raz i wygasa po 30 minutach. Jeśli prośba była wysłana kilka razy, działa tylko najnowszy link.',
			],
			action: 'Wybierz nowe hasło',
			closing: 'Jeśli to nie Ty, zignoruj ten e-mail. Hasło pozostaje bez zmian.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Masz już konto w ${realm}`,
			paragraphs: [
				`Ktoś próbował utworzyć konto w ${realm} z tym adresem e-mail, ale takie konto już istnieje.`,
				'Jeśli to Ty, zaloguj się swoim hasłem. Jeśli go nie pamiętasz, użyj na stronie logowania linku dla zapomnianego hasła.',
			],
			closing: 'Jeśli to nie Ty, nie musisz nic robić.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Hasło do ${realm} zostało zmienione`,
			paragraphs: [
				`Hasło do Twojego konta w ${realm} zostało zmienione: ${when}. Nastąpiło wylogowanie na wszystkich urządzeniach.`,
			],
			closing: `Jeśli to nie Ty, od razu zresetuj hasło i powiadom administratora ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `Logowanie dwuetapowe w ${realm} jest włączone`,
			paragraphs: [
				`Do Twojego konta w ${realm} dodano aplikację uwierzytelniającą: ${when}. Od teraz do logowania potrzebny jest kod z niej.`,
			],
			closing: `Jeśli to nie Ty, od razu zresetuj hasło i powiadom administratora ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Ktoś' }) => ({
			subject: `Zaproszenie do ${realm}`,
			paragraphs: [
				`${inviter} zaprasza Cię do pracy w organizacji „${realm}” w konsoli Vrata.`,
				'Zaloguj się lub utwórz konto z tym adresem e-mail, a potem przyjmij zaproszenie. Jest ważne 7 dni.',
			],
			action: 'Otwórz konsolę',
			closing:
				'Jeśli nie wiesz, kto to jest, zignoruj ten e-mail. Bez Ciebie nic się nie stanie.',
		}),
	},
};
