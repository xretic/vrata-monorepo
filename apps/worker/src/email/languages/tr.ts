// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const tr: Language = {
	fallback: 'Düğme çalışmazsa bu bağlantıyı tarayıcınıza kopyalayın:',
	fromSite: (realm, slug) =>
		`Vrata bu e-postayı, hesaplarını burada tutan “${realm}” (${slug}) sitesi adına gönderdi.`,
	fromConsole: 'Bu e-posta Vrata konsolundan gönderildi.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `${realm} için e-posta adresinizi onaylayın`,
			paragraphs: [
				`Biri bu e-posta adresiyle ${realm} üzerinde bir hesap oluşturdu. Bu sizseniz adresi onaylayın.`,
				'Bağlantı bir kez çalışır ve 24 saat sonra geçersiz olur.',
			],
			action: 'Adresi onayla',
			closing: 'Bu siz değilseniz e-postayı yok sayın ve bağlantıyı açmayın.',
		}),
		reset_password: ({ realm }) => ({
			subject: `${realm} şifrenizi sıfırlayın`,
			paragraphs: [
				`Biri ${realm} hesabınızın şifresini sıfırlamak istedi. Bu sizseniz yeni bir şifre seçin.`,
				'Bağlantı bir kez çalışır ve 30 dakika sonra geçersiz olur. Birkaç kez istediyseniz yalnızca en yeni bağlantı çalışır.',
			],
			action: 'Yeni şifre seç',
			closing: 'Bu siz değilseniz e-postayı yok sayın. Şifreniz aynı kalır.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `${realm} için zaten bir hesabınız var`,
			paragraphs: [
				`Biri bu e-posta adresiyle ${realm} üzerinde hesap oluşturmaya çalıştı, ancak zaten bir hesap var.`,
				'Bu sizseniz şifrenizle giriş yapın. Şifrenizi unuttuysanız giriş sayfasındaki unutulan şifre bağlantısını kullanın.',
			],
			closing: 'Bu siz değilseniz hiçbir şey yapmanız gerekmez.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `${realm} şifreniz değiştirildi`,
			paragraphs: [
				`${realm} hesabınızın şifresi değiştirildi: ${when}. Tüm oturumlarınız kapatıldı.`,
			],
			closing: `Bu siz değilseniz şifrenizi hemen sıfırlayın ve ${realm} yöneticisine haber verin.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `${realm} için iki adımlı giriş açık`,
			paragraphs: [
				`${realm} hesabınıza bir kimlik doğrulama uygulaması eklendi: ${when}. Bundan sonra giriş yapmak için oradaki bir kod gerekir.`,
			],
			closing: `Bu siz değilseniz şifrenizi hemen sıfırlayın ve ${realm} yöneticisine haber verin.`,
		}),
		invitation: ({ realm, inviter = 'Biri' }) => ({
			subject: `${realm} için davet aldınız`,
			paragraphs: [
				`${inviter} sizi Vrata konsolunda “${realm}” kuruluşunda çalışmaya davet ediyor.`,
				'Bu e-posta adresiyle giriş yapın veya hesap oluşturun, ardından daveti kabul edin. Davet 7 gün geçerlidir.',
			],
			action: 'Konsolu aç',
			closing:
				'Bu kişiyi tanımıyorsanız e-postayı yok sayın. Siz istemeden hiçbir şey olmaz.',
		}),
	},
};
