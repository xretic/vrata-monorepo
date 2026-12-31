// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const it: Language = {
	fallback: 'Se il pulsante non funziona, copia questo link nel browser:',
	fromSite: (realm, slug) =>
		`Vrata ha inviato questa email per conto di “${realm}” (${slug}), un sito che gestisce qui i propri account.`,
	fromConsole: 'Questa email arriva dalla console di Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Conferma il tuo indirizzo email per ${realm}`,
			paragraphs: [
				`Qualcuno ha creato un account su ${realm} con questo indirizzo email. Se sei stato tu, conferma l’indirizzo.`,
				'Il link funziona una sola volta e scade dopo 24 ore.',
			],
			action: 'Conferma indirizzo',
			closing: 'Se non sei stato tu, ignora questa email e non aprire il link.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Reimposta la password per ${realm}`,
			paragraphs: [
				`Qualcuno ha chiesto di reimpostare la password del tuo account su ${realm}. Se sei stato tu, scegli una nuova password.`,
				'Il link funziona una sola volta e scade dopo 30 minuti. Se hai fatto più richieste, funziona solo il link più recente.',
			],
			action: 'Scegli una nuova password',
			closing: 'Se non sei stato tu, ignora questa email. La password resta la stessa.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Hai già un account su ${realm}`,
			paragraphs: [
				`Qualcuno ha provato a creare un account su ${realm} con questo indirizzo email, ma ne esiste già uno.`,
				'Se sei stato tu, accedi con la tua password. Se l’hai dimenticata, usa il link per la password dimenticata nella pagina di accesso.',
			],
			closing: 'Se non sei stato tu, non devi fare nulla.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `La tua password per ${realm} è stata modificata`,
			paragraphs: [
				`La password del tuo account su ${realm} è stata modificata: ${when}. Sei stato disconnesso ovunque.`,
			],
			closing: `Se non sei stato tu, reimposta subito la password e avvisa l’amministratore di ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `L’accesso in due passaggi è attivo per ${realm}`,
			paragraphs: [
				`Un’app di autenticazione è stata aggiunta al tuo account su ${realm}: ${when}. D’ora in poi per accedere serve un suo codice.`,
			],
			closing: `Se non sei stato tu, reimposta subito la password e avvisa l’amministratore di ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Qualcuno' }) => ({
			subject: `Hai un invito per ${realm}`,
			paragraphs: [
				`${inviter} ti invita a lavorare nell’organizzazione “${realm}” nella console di Vrata.`,
				'Accedi o crea un account con questo indirizzo email, poi accetta l’invito. È valido per 7 giorni.',
			],
			action: 'Apri la console',
			closing: 'Se non sai chi sia, ignora questa email. Senza di te non succede nulla.',
		}),
	},
};
