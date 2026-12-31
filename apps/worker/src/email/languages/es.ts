// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const es: Language = {
	fallback: 'Si el botón no funciona, copia este enlace en tu navegador:',
	fromSite: (realm, slug) =>
		`Vrata ha enviado este correo en nombre de «${realm}» (${slug}), un sitio que gestiona aquí sus cuentas.`,
	fromConsole: 'Este correo es de la consola de Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Confirma tu dirección de correo para ${realm}`,
			paragraphs: [
				`Alguien ha creado una cuenta en ${realm} con esta dirección de correo. Si has sido tú, confirma la dirección.`,
				'El enlace funciona una sola vez y caduca a las 24 horas.',
			],
			action: 'Confirmar dirección',
			closing: 'Si no has sido tú, ignora este correo y no abras el enlace.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Restablece tu contraseña de ${realm}`,
			paragraphs: [
				`Alguien ha pedido restablecer la contraseña de tu cuenta en ${realm}. Si has sido tú, elige una nueva contraseña.`,
				'El enlace funciona una sola vez y caduca a los 30 minutos. Si lo has pedido varias veces, solo funciona el enlace más reciente.',
			],
			action: 'Elegir una nueva contraseña',
			closing: 'Si no has sido tú, ignora este correo. Tu contraseña sigue siendo la misma.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Ya tienes una cuenta en ${realm}`,
			paragraphs: [
				`Alguien ha intentado crear una cuenta en ${realm} con esta dirección de correo, pero ya existe una.`,
				'Si has sido tú, inicia sesión con tu contraseña. Si la has olvidado, usa el enlace para contraseñas olvidadas de la página de inicio de sesión.',
			],
			closing: 'Si no has sido tú, no tienes que hacer nada.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Tu contraseña de ${realm} ha cambiado`,
			paragraphs: [
				`La contraseña de tu cuenta en ${realm} se ha cambiado: ${when}. Se ha cerrado tu sesión en todas partes.`,
			],
			closing: `Si no has sido tú, restablece tu contraseña ahora y avisa al administrador de ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `El inicio de sesión en dos pasos está activado en ${realm}`,
			paragraphs: [
				`Se ha añadido una aplicación de autenticación a tu cuenta en ${realm}: ${when}. A partir de ahora, para iniciar sesión se necesita un código de ella.`,
			],
			closing: `Si no has sido tú, restablece tu contraseña ahora y avisa al administrador de ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Alguien' }) => ({
			subject: `Tienes una invitación a ${realm}`,
			paragraphs: [
				`${inviter} te invita a trabajar en la organización «${realm}» en la consola de Vrata.`,
				'Inicia sesión o crea una cuenta con esta dirección de correo y después acepta la invitación. Es válida durante 7 días.',
			],
			action: 'Abrir la consola',
			closing: 'Si no sabes quién es, ignora este correo. Sin ti no ocurre nada.',
		}),
	},
};
