// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const ja: Language = {
	fallback: 'ボタンが使えない場合は、このリンクをブラウザーにコピーしてください：',
	fromSite: (realm, slug) =>
		`このメールは、ここでアカウントを管理しているサイト「${realm}」(${slug}) に代わって Vrata が送信しました。`,
	fromConsole: 'このメールは Vrata コンソールから送信されました。',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `${realm} のメールアドレスを確認してください`,
			paragraphs: [
				`このメールアドレスで ${realm} のアカウントが作成されました。ご本人の場合は、アドレスを確認してください。`,
				'リンクは 1 回だけ使え、24 時間後に無効になります。',
			],
			action: 'アドレスを確認',
			closing: 'お心当たりがない場合は、このメールを無視し、リンクを開かないでください。',
		}),
		reset_password: ({ realm }) => ({
			subject: `${realm} のパスワードを再設定してください`,
			paragraphs: [
				`${realm} のアカウントについて、パスワードの再設定がリクエストされました。ご本人の場合は、新しいパスワードを設定してください。`,
				'リンクは 1 回だけ使え、30 分後に無効になります。複数回リクエストした場合は、最新のリンクだけが使えます。',
			],
			action: '新しいパスワードを設定',
			closing:
				'お心当たりがない場合は、このメールを無視してください。パスワードは変わりません。',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `${realm} のアカウントはすでにあります`,
			paragraphs: [
				`このメールアドレスで ${realm} のアカウントを作成しようとした人がいますが、アカウントはすでに存在します。`,
				'ご本人の場合は、パスワードでログインしてください。お忘れの場合は、ログインページのパスワードを忘れた方向けのリンクを使ってください。',
			],
			closing: 'お心当たりがない場合は、何もする必要はありません。',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `${realm} のパスワードが変更されました`,
			paragraphs: [
				`${realm} のアカウントのパスワードが変更されました：${when}。すべてのデバイスからログアウトしました。`,
			],
			closing: `お心当たりがない場合は、すぐにパスワードを再設定し、${realm} の管理者に知らせてください。`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `${realm} の 2 段階ログインが有効になりました`,
			paragraphs: [
				`${realm} のアカウントに認証アプリが追加されました：${when}。今後のログインには、そのアプリのコードが必要です。`,
			],
			closing: `お心当たりがない場合は、すぐにパスワードを再設定し、${realm} の管理者に知らせてください。`,
		}),
		invitation: ({ realm, inviter = 'どなたか' }) => ({
			subject: `${realm} に招待されています`,
			paragraphs: [
				`${inviter} が、Vrata コンソールの組織「${realm}」にあなたを招待しています。`,
				'このメールアドレスでログインするかアカウントを作成し、招待を承諾してください。招待は 7 日間有効です。',
			],
			action: 'コンソールを開く',
			closing:
				'相手に心当たりがない場合は、このメールを無視してください。あなたが承諾しない限り、何も起こりません。',
		}),
	},
};
