// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const fr: Language = {
	fallback: 'Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :',
	fromSite: (realm, slug) =>
		`Vrata a envoyé cet e-mail pour « ${realm} » (${slug}), un site qui gère ses comptes ici.`,
	fromConsole: 'Cet e-mail provient de la console Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Confirmez votre adresse e-mail pour ${realm}`,
			paragraphs: [
				`Quelqu’un a créé un compte sur ${realm} avec cette adresse e-mail. Si c’était vous, confirmez l’adresse.`,
				'Le lien fonctionne une seule fois et expire au bout de 24 heures.',
			],
			action: 'Confirmer l’adresse',
			closing: 'Si ce n’était pas vous, ignorez cet e-mail et n’ouvrez pas le lien.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Réinitialisez votre mot de passe pour ${realm}`,
			paragraphs: [
				`Quelqu’un a demandé à réinitialiser le mot de passe de votre compte sur ${realm}. Si c’était vous, choisissez un nouveau mot de passe.`,
				'Le lien fonctionne une seule fois et expire au bout de 30 minutes. Si vous avez fait plusieurs demandes, seul le lien le plus récent fonctionne.',
			],
			action: 'Choisir un nouveau mot de passe',
			closing:
				'Si ce n’était pas vous, ignorez cet e-mail. Votre mot de passe reste le même.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Vous avez déjà un compte sur ${realm}`,
			paragraphs: [
				`Quelqu’un a essayé de créer un compte sur ${realm} avec cette adresse e-mail, mais il en existe déjà un.`,
				'Si c’était vous, connectez-vous avec votre mot de passe. Si vous l’avez oublié, utilisez le lien prévu pour cela sur la page de connexion.',
			],
			closing: 'Si ce n’était pas vous, vous n’avez rien à faire.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Votre mot de passe pour ${realm} a été modifié`,
			paragraphs: [
				`Le mot de passe de votre compte sur ${realm} a été modifié : ${when}. Vous avez été déconnecté partout.`,
			],
			closing: `Si ce n’était pas vous, réinitialisez votre mot de passe maintenant et prévenez l’administrateur de ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `La connexion en deux étapes est activée pour ${realm}`,
			paragraphs: [
				`Une application d’authentification a été ajoutée à votre compte sur ${realm} : ${when}. Désormais, la connexion nécessite un code de cette application.`,
			],
			closing: `Si ce n’était pas vous, réinitialisez votre mot de passe maintenant et prévenez l’administrateur de ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Quelqu’un' }) => ({
			subject: `Vous êtes invité à rejoindre ${realm}`,
			paragraphs: [
				`${inviter} vous invite à travailler dans l’organisation « ${realm} » dans la console Vrata.`,
				'Connectez-vous ou créez un compte avec cette adresse e-mail, puis acceptez l’invitation. Elle est valable 7 jours.',
			],
			action: 'Ouvrir la console',
			closing:
				'Si vous ne savez pas de qui il s’agit, ignorez cet e-mail. Rien ne se passe sans vous.',
		}),
	},
};
