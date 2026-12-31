// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const pt: Language = {
	fallback: 'Se o botão não funcionar, copie este link para o navegador:',
	fromSite: (realm, slug) =>
		`A Vrata enviou este e-mail em nome de “${realm}” (${slug}), um site que mantém suas contas aqui.`,
	fromConsole: 'Este e-mail é do console da Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Confirme seu endereço de e-mail para ${realm}`,
			paragraphs: [
				`Alguém criou uma conta em ${realm} com este endereço de e-mail. Se foi você, confirme o endereço.`,
				'O link funciona uma vez e expira em 24 horas.',
			],
			action: 'Confirmar endereço',
			closing: 'Se não foi você, ignore este e-mail e não abra o link.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Redefina sua senha de ${realm}`,
			paragraphs: [
				`Alguém pediu para redefinir a senha da sua conta em ${realm}. Se foi você, escolha uma nova senha.`,
				'O link funciona uma vez e expira em 30 minutos. Se você pediu várias vezes, só o link mais recente funciona.',
			],
			action: 'Escolher uma nova senha',
			closing: 'Se não foi você, ignore este e-mail. Sua senha continua a mesma.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Você já tem uma conta em ${realm}`,
			paragraphs: [
				`Alguém tentou criar uma conta em ${realm} com este endereço de e-mail, mas já existe uma.`,
				'Se foi você, entre com sua senha. Se você a esqueceu, use o link de senha esquecida na página de entrada.',
			],
			closing: 'Se não foi você, não é preciso fazer nada.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Sua senha de ${realm} foi alterada`,
			paragraphs: [
				`A senha da sua conta em ${realm} foi alterada: ${when}. Você saiu da conta em todos os lugares.`,
			],
			closing: `Se não foi você, redefina sua senha agora e avise o administrador de ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `A entrada em duas etapas está ativada em ${realm}`,
			paragraphs: [
				`Um aplicativo autenticador foi adicionado à sua conta em ${realm}: ${when}. A partir de agora, para entrar é preciso um código dele.`,
			],
			closing: `Se não foi você, redefina sua senha agora e avise o administrador de ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Alguém' }) => ({
			subject: `Você recebeu um convite para ${realm}`,
			paragraphs: [
				`${inviter} convida você para trabalhar na organização “${realm}” no console da Vrata.`,
				'Entre ou crie uma conta com este endereço de e-mail e depois aceite o convite. Ele vale por 7 dias.',
			],
			action: 'Abrir o console',
			closing: 'Se você não sabe quem é, ignore este e-mail. Nada acontece sem você.',
		}),
	},
};
