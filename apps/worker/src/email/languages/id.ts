// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const id: Language = {
	fallback: 'Jika tombol tidak berfungsi, salin tautan ini ke browser Anda:',
	fromSite: (realm, slug) =>
		`Vrata mengirim email ini untuk “${realm}” (${slug}), situs yang menyimpan akunnya di sini.`,
	fromConsole: 'Email ini berasal dari konsol Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Konfirmasi alamat email Anda untuk ${realm}`,
			paragraphs: [
				`Seseorang membuat akun di ${realm} dengan alamat email ini. Jika itu Anda, konfirmasi alamatnya.`,
				'Tautan berfungsi satu kali dan kedaluwarsa setelah 24 jam.',
			],
			action: 'Konfirmasi alamat',
			closing: 'Jika itu bukan Anda, abaikan email ini dan jangan buka tautannya.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Atur ulang kata sandi Anda untuk ${realm}`,
			paragraphs: [
				`Seseorang meminta pengaturan ulang kata sandi akun Anda di ${realm}. Jika itu Anda, pilih kata sandi baru.`,
				'Tautan berfungsi satu kali dan kedaluwarsa setelah 30 menit. Jika Anda meminta beberapa kali, hanya tautan terbaru yang berfungsi.',
			],
			action: 'Pilih kata sandi baru',
			closing: 'Jika itu bukan Anda, abaikan email ini. Kata sandi Anda tetap sama.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Anda sudah punya akun di ${realm}`,
			paragraphs: [
				`Seseorang mencoba membuat akun di ${realm} dengan alamat email ini, tetapi akunnya sudah ada.`,
				'Jika itu Anda, masuklah dengan kata sandi Anda. Jika lupa, gunakan tautan lupa kata sandi di halaman masuk.',
			],
			closing: 'Jika itu bukan Anda, Anda tidak perlu melakukan apa pun.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Kata sandi Anda untuk ${realm} telah diubah`,
			paragraphs: [
				`Kata sandi akun Anda di ${realm} telah diubah: ${when}. Anda telah dikeluarkan dari semua perangkat.`,
			],
			closing: `Jika itu bukan Anda, atur ulang kata sandi sekarang dan beri tahu administrator ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `Proses masuk dua langkah aktif untuk ${realm}`,
			paragraphs: [
				`Aplikasi autentikator ditambahkan ke akun Anda di ${realm}: ${when}. Mulai sekarang, untuk masuk diperlukan kode darinya.`,
			],
			closing: `Jika itu bukan Anda, atur ulang kata sandi sekarang dan beri tahu administrator ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Seseorang' }) => ({
			subject: `Anda diundang ke ${realm}`,
			paragraphs: [
				`${inviter} mengundang Anda untuk bekerja di organisasi “${realm}” di konsol Vrata.`,
				'Masuk atau buat akun dengan alamat email ini, lalu terima undangannya. Undangan berlaku 7 hari.',
			],
			action: 'Buka konsol',
			closing:
				'Jika Anda tidak tahu siapa ini, abaikan email ini. Tidak ada yang terjadi tanpa Anda.',
		}),
	},
};
