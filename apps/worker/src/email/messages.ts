// SPDX-License-Identifier: Apache-2.0
// The words of every e-mail in every language (B1.17, F1.16). The realm's setting `locale` chooses
// the language. Only the realm's name, a time and the address of
// who invites go into a text: never the name the user typed at
// registration, which could be an advertisement addressed to somebody else's mailbox.

import type { Locale } from '@vrata/contracts/realm-settings';

export type MailKind =
	| 'verify_email'
	| 'reset_password'
	| 'registration_attempted'
	| 'password_changed'
	| 'mfa_enrolled'
	| 'invitation';

interface MessageFacts {
	readonly realm: string;
	/** When it happened, written out in the language of the mail. */
	readonly when: string;
	/** Verified address of who sent the invitation; absent when that account is gone. */
	readonly inviter?: string;
}

interface Message {
	readonly subject: string;
	readonly paragraphs: readonly string[];
	/** Label of the link; the kinds that carry a one-time token have one, and the invitation. */
	readonly action?: string;
	readonly closing: string;
}

interface Language {
	readonly fallback: string;
	/** Under every mail of a site. The slug is unique and cannot be `vrata`; the name says anything. */
	readonly fromSite: (realm: string, slug: string) => string;
	readonly fromConsole: string;
	readonly messages: Readonly<Record<MailKind, (facts: MessageFacts) => Message>>;
}

export const LANGUAGES: Readonly<Record<Locale, Language>> = {
	en: {
		fallback: 'If the button does not work, copy this link into your browser:',
		fromSite: (realm, slug) =>
			`Vrata sent this e-mail for “${realm}” (${slug}), a site that keeps its accounts here.`,
		fromConsole: 'This e-mail is from the Vrata console.',
		messages: {
			verify_email: ({ realm }) => ({
				subject: `Confirm your e-mail address for ${realm}`,
				paragraphs: [
					`Somebody created an account at ${realm} with this e-mail address. If it was you, confirm the address.`,
					'The link works once and expires after 24 hours.',
				],
				action: 'Confirm address',
				closing: 'If it was not you, ignore this e-mail and do not open the link.',
			}),
			reset_password: ({ realm }) => ({
				subject: `Reset your password for ${realm}`,
				paragraphs: [
					`Somebody asked to reset the password of your account at ${realm}. If it was you, choose a new password.`,
					'The link works once and expires after 30 minutes. If you asked several times, only the newest link works.',
				],
				action: 'Choose a new password',
				closing: 'If it was not you, ignore this e-mail. Your password stays the same.',
			}),
			registration_attempted: ({ realm }) => ({
				subject: `You already have an account at ${realm}`,
				paragraphs: [
					`Somebody tried to create an account at ${realm} with this e-mail address, but there already is one.`,
					'If it was you, sign in with your password. If you forgot it, use the link for a forgotten password on the sign-in page.',
				],
				closing: 'If it was not you, you do not need to do anything.',
			}),
			password_changed: ({ realm, when }) => ({
				subject: `Your password for ${realm} was changed`,
				paragraphs: [
					`The password of your account at ${realm} was changed on ${when}. You were signed out everywhere.`,
				],
				closing: `If it was not you, reset your password now and tell the administrator of ${realm}.`,
			}),
			mfa_enrolled: ({ realm, when }) => ({
				subject: `Two-step sign-in is on for ${realm}`,
				paragraphs: [
					`An authenticator app was added to your account at ${realm} on ${when}. From now on, signing in needs a code from it.`,
				],
				closing: `If it was not you, reset your password now and tell the administrator of ${realm}.`,
			}),
			invitation: ({ realm, inviter = 'Somebody' }) => ({
				subject: `You are invited to ${realm}`,
				paragraphs: [
					`${inviter} invites you to work in the organization “${realm}” in the Vrata console.`,
					'Sign in or create an account with this e-mail address, then accept the invitation. It is valid for 7 days.',
				],
				action: 'Open the console',
				closing:
					'If you do not know who this is, ignore this e-mail. Nothing happens without you.',
			}),
		},
	},
	cs: {
		fallback: 'Pokud tlačítko nefunguje, zkopírujte tento odkaz do prohlížeče:',
		fromSite: (realm, slug) =>
			`Tento e-mail odeslala Vrata za web „${realm}“ (${slug}), který tu má své účty.`,
		fromConsole: 'Tento e-mail je z konzole Vrata.',
		messages: {
			verify_email: ({ realm }) => ({
				subject: `Potvrďte svou e-mailovou adresu pro ${realm}`,
				paragraphs: [
					`Někdo si s touto e-mailovou adresou vytvořil účet: ${realm}. Pokud jste to byli vy, potvrďte ji.`,
					'Odkaz funguje jednou a platí 24 hodin.',
				],
				action: 'Potvrdit adresu',
				closing: 'Pokud jste to nebyli vy, e-mail ignorujte a odkaz neotevírejte.',
			}),
			reset_password: ({ realm }) => ({
				subject: `Obnovení hesla pro ${realm}`,
				paragraphs: [
					`Někdo požádal o obnovení hesla k vašemu účtu: ${realm}. Pokud jste to byli vy, zvolte si nové heslo.`,
					'Odkaz funguje jednou a platí 30 minut. Pokud jste žádali víckrát, funguje jen nejnovější odkaz.',
				],
				action: 'Zvolit nové heslo',
				closing: 'Pokud jste to nebyli vy, e-mail ignorujte. Heslo zůstává stejné.',
			}),
			registration_attempted: ({ realm }) => ({
				subject: `Účet pro ${realm} už máte`,
				paragraphs: [
					`Někdo se s touto e-mailovou adresou pokusil vytvořit účet: ${realm}. Takový účet už ale existuje.`,
					'Pokud jste to byli vy, přihlaste se svým heslem. Pokud jste ho zapomněli, použijte na přihlašovací stránce odkaz pro zapomenuté heslo.',
				],
				closing: 'Pokud jste to nebyli vy, nemusíte nic dělat.',
			}),
			password_changed: ({ realm, when }) => ({
				subject: `Vaše heslo pro ${realm} bylo změněno`,
				paragraphs: [
					`Heslo k vašemu účtu (${realm}) bylo změněno: ${when}. Na všech zařízeních jste byli odhlášeni.`,
				],
				closing: `Pokud jste to nebyli vy, ihned si heslo obnovte a dejte vědět správci: ${realm}.`,
			}),
			mfa_enrolled: ({ realm, when }) => ({
				subject: `Dvoufázové přihlášení pro ${realm} je zapnuté`,
				paragraphs: [
					`K vašemu účtu (${realm}) byla přidána ověřovací aplikace: ${when}. Od teď budete k přihlášení potřebovat kód z ní.`,
				],
				closing: `Pokud jste to nebyli vy, ihned si obnovte heslo a dejte vědět správci: ${realm}.`,
			}),
			invitation: ({ realm, inviter = 'Někdo' }) => ({
				subject: `Pozvánka do organizace ${realm}`,
				paragraphs: [
					`${inviter} vás zve ke spolupráci v organizaci „${realm}“ v konzoli Vrata.`,
					'Přihlaste se nebo si vytvořte účet s touto e-mailovou adresou a pozvánku přijměte. Platí 7 dní.',
				],
				action: 'Otevřít konzoli',
				closing: 'Pokud odesílatele neznáte, e-mail ignorujte. Bez vás se nic nestane.',
			}),
		},
	},
	uk: {
		fallback: 'Якщо кнопка не працює, скопіюйте це посилання в браузер:',
		fromSite: (realm, slug) =>
			`Vrata надіслала цей лист для сайту «${realm}» (${slug}), який зберігає тут свої облікові записи.`,
		fromConsole: 'Цей лист надіслано з консолі Vrata.',
		messages: {
			verify_email: ({ realm }) => ({
				subject: `Підтвердьте адресу пошти для ${realm}`,
				paragraphs: [
					`Хтось створив обліковий запис у ${realm} із цією адресою пошти. Якщо це ви, підтвердьте її.`,
					'Посилання спрацює один раз і діє 24 години.',
				],
				action: 'Підтвердити адресу',
				closing: 'Якщо це не ви, не зважайте на цей лист і не відкривайте посилання.',
			}),
			reset_password: ({ realm }) => ({
				subject: `Скидання пароля для ${realm}`,
				paragraphs: [
					`Хтось попросив скинути пароль вашого облікового запису в ${realm}. Якщо це ви, оберіть новий пароль.`,
					'Посилання спрацює один раз і діє 30 хвилин. Якщо ви просили кілька разів, діє лише найновіше посилання.',
				],
				action: 'Обрати новий пароль',
				closing: 'Якщо це не ви, не зважайте на цей лист. Пароль залишиться тим самим.',
			}),
			registration_attempted: ({ realm }) => ({
				subject: `У вас уже є обліковий запис у ${realm}`,
				paragraphs: [
					`Хтось намагався створити обліковий запис у ${realm} із цією адресою пошти, але він уже існує.`,
					'Якщо це ви, увійдіть зі своїм паролем. Якщо ви його забули, скористайтеся посиланням для забутого пароля на сторінці входу.',
				],
				closing: 'Якщо це не ви, нічого робити не потрібно.',
			}),
			password_changed: ({ realm, when }) => ({
				subject: `Ваш пароль для ${realm} змінено`,
				paragraphs: [
					`Пароль вашого облікового запису в ${realm} змінено: ${when}. Ви вийшли з облікового запису на всіх пристроях.`,
				],
				closing: `Якщо це не ви, негайно скиньте пароль і повідомте адміністратора ${realm}.`,
			}),
			mfa_enrolled: ({ realm, when }) => ({
				subject: `Двоетапний вхід для ${realm} увімкнено`,
				paragraphs: [
					`До вашого облікового запису в ${realm} додано застосунок для кодів: ${when}. Відтепер для входу потрібен код із нього.`,
				],
				closing: `Якщо це не ви, негайно скиньте пароль і повідомте адміністратора ${realm}.`,
			}),
			invitation: ({ realm, inviter = 'Хтось' }) => ({
				subject: `Запрошення до організації ${realm}`,
				paragraphs: [
					`${inviter} запрошує вас працювати в організації «${realm}» у консолі Vrata.`,
					'Увійдіть або створіть обліковий запис із цією адресою пошти й прийміть запрошення. Воно діє 7 днів.',
				],
				action: 'Відкрити консоль',
				closing:
					'Якщо ви не знаєте, хто це, не зважайте на цей лист. Без вас нічого не станеться.',
			}),
		},
	},
	ru: {
		fallback: 'Если кнопка не работает, скопируйте эту ссылку в браузер:',
		fromSite: (realm, slug) =>
			`Vrata отправила это письмо для сайта «${realm}» (${slug}), который хранит здесь свои аккаунты.`,
		fromConsole: 'Это письмо отправлено из консоли Vrata.',
		messages: {
			verify_email: ({ realm }) => ({
				subject: `Подтвердите адрес почты для ${realm}`,
				paragraphs: [
					`Кто-то создал аккаунт в ${realm} с этим адресом почты. Если это вы, подтвердите его.`,
					'Ссылка сработает один раз и действует 24 часа.',
				],
				action: 'Подтвердить адрес',
				closing: 'Если это не вы, не обращайте внимания на письмо и не открывайте ссылку.',
			}),
			reset_password: ({ realm }) => ({
				subject: `Сброс пароля для ${realm}`,
				paragraphs: [
					`Кто-то попросил сбросить пароль вашего аккаунта в ${realm}. Если это вы, выберите новый пароль.`,
					'Ссылка сработает один раз и действует 30 минут. Если вы просили несколько раз, работает только самая новая ссылка.',
				],
				action: 'Выбрать новый пароль',
				closing:
					'Если это не вы, не обращайте внимания на письмо. Пароль останется прежним.',
			}),
			registration_attempted: ({ realm }) => ({
				subject: `У вас уже есть аккаунт в ${realm}`,
				paragraphs: [
					`Кто-то пытался создать аккаунт в ${realm} с этим адресом почты, но он уже существует.`,
					'Если это вы, войдите со своим паролем. Если вы его забыли, нажмите на странице входа ссылку для забытого пароля.',
				],
				closing: 'Если это не вы, ничего делать не нужно.',
			}),
			password_changed: ({ realm, when }) => ({
				subject: `Ваш пароль для ${realm} изменён`,
				paragraphs: [
					`Пароль вашего аккаунта в ${realm} изменён: ${when}. Вы вышли из аккаунта на всех устройствах.`,
				],
				closing: `Если это не вы, сразу сбросьте пароль и сообщите администратору ${realm}.`,
			}),
			mfa_enrolled: ({ realm, when }) => ({
				subject: `Двухэтапный вход для ${realm} включён`,
				paragraphs: [
					`К вашему аккаунту в ${realm} добавлено приложение для кодов: ${when}. Теперь для входа нужен код из него.`,
				],
				closing: `Если это не вы, сразу сбросьте пароль и сообщите администратору ${realm}.`,
			}),
			invitation: ({ realm, inviter = 'Кто-то' }) => ({
				subject: `Приглашение в организацию ${realm}`,
				paragraphs: [
					`${inviter} приглашает вас работать в организации «${realm}» в консоли Vrata.`,
					'Войдите или создайте аккаунт с этим адресом почты и примите приглашение. Оно действует 7 дней.',
				],
				action: 'Открыть консоль',
				closing:
					'Если вы не знаете, кто это, не обращайте внимания на письмо. Без вас ничего не произойдёт.',
			}),
		},
	},
};
