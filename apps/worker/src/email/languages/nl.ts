// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const nl: Language = {
	fallback: 'Werkt de knop niet? Kopieer dan deze link naar je browser:',
	fromSite: (realm, slug) =>
		`Vrata heeft deze e-mail verstuurd namens “${realm}” (${slug}), een site die hier zijn accounts beheert.`,
	fromConsole: 'Deze e-mail komt van de Vrata-console.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Bevestig je e-mailadres voor ${realm}`,
			paragraphs: [
				`Iemand heeft met dit e-mailadres een account gemaakt bij ${realm}. Was jij dat, bevestig dan het adres.`,
				'De link werkt één keer en verloopt na 24 uur.',
			],
			action: 'Adres bevestigen',
			closing: 'Was jij dat niet, negeer deze e-mail dan en open de link niet.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Stel je wachtwoord voor ${realm} opnieuw in`,
			paragraphs: [
				`Iemand heeft gevraagd om het wachtwoord van je account bij ${realm} opnieuw in te stellen. Was jij dat, kies dan een nieuw wachtwoord.`,
				'De link werkt één keer en verloopt na 30 minuten. Heb je het meerdere keren gevraagd, dan werkt alleen de nieuwste link.',
			],
			action: 'Nieuw wachtwoord kiezen',
			closing: 'Was jij dat niet, negeer deze e-mail dan. Je wachtwoord blijft hetzelfde.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Je hebt al een account bij ${realm}`,
			paragraphs: [
				`Iemand probeerde met dit e-mailadres een account te maken bij ${realm}, maar er is er al een.`,
				'Was jij dat, log dan in met je wachtwoord. Ben je het vergeten, gebruik dan de link voor een vergeten wachtwoord op de inlogpagina.',
			],
			closing: 'Was jij dat niet, dan hoef je niets te doen.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Je wachtwoord voor ${realm} is gewijzigd`,
			paragraphs: [
				`Het wachtwoord van je account bij ${realm} is gewijzigd: ${when}. Je bent overal uitgelogd.`,
			],
			closing: `Was jij dat niet, stel je wachtwoord dan nu opnieuw in en waarschuw de beheerder van ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `Inloggen in twee stappen staat aan voor ${realm}`,
			paragraphs: [
				`Er is een authenticator-app toegevoegd aan je account bij ${realm}: ${when}. Vanaf nu heb je een code daaruit nodig om in te loggen.`,
			],
			closing: `Was jij dat niet, stel je wachtwoord dan nu opnieuw in en waarschuw de beheerder van ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Iemand' }) => ({
			subject: `Je bent uitgenodigd voor ${realm}`,
			paragraphs: [
				`${inviter} nodigt je uit om mee te werken in de organisatie “${realm}” in de Vrata-console.`,
				'Log in of maak een account met dit e-mailadres en accepteer daarna de uitnodiging. Die is 7 dagen geldig.',
			],
			action: 'Console openen',
			closing:
				'Weet je niet wie dit is, negeer deze e-mail dan. Zonder jou gebeurt er niets.',
		}),
	},
};
