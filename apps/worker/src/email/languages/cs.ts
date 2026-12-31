// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const cs: Language = {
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
};
