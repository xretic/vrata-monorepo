// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const zh: Language = {
	fallback: '如果按钮无法使用，请将此链接复制到浏览器：',
	fromSite: (realm, slug) =>
		`此邮件由 Vrata 代表“${realm}”(${slug}) 发送，该网站在此管理其账号。`,
	fromConsole: '此邮件来自 Vrata 控制台。',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `确认您在 ${realm} 的邮箱地址`,
			paragraphs: [
				`有人使用此邮箱地址在 ${realm} 创建了账号。如果是您本人，请确认该地址。`,
				'链接只能使用一次，24 小时后失效。',
			],
			action: '确认地址',
			closing: '如果不是您本人，请忽略此邮件，不要打开链接。',
		}),
		reset_password: ({ realm }) => ({
			subject: `重置您在 ${realm} 的密码`,
			paragraphs: [
				`有人请求重置您在 ${realm} 的账号密码。如果是您本人，请设置新密码。`,
				'链接只能使用一次，30 分钟后失效。如果您多次请求，只有最新的链接有效。',
			],
			action: '设置新密码',
			closing: '如果不是您本人，请忽略此邮件。您的密码保持不变。',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `您在 ${realm} 已有账号`,
			paragraphs: [
				`有人尝试使用此邮箱地址在 ${realm} 创建账号，但账号已存在。`,
				'如果是您本人，请使用密码登录。如果忘记了密码，请使用登录页面上的忘记密码链接。',
			],
			closing: '如果不是您本人，则无需进行任何操作。',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `您在 ${realm} 的密码已更改`,
			paragraphs: [`您在 ${realm} 的账号密码已更改：${when}。您已在所有设备上退出登录。`],
			closing: `如果不是您本人，请立即重置密码并告知 ${realm} 的管理员。`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `${realm} 的两步登录已开启`,
			paragraphs: [
				`您在 ${realm} 的账号已添加身份验证器应用：${when}。从现在起，登录时需要其中的验证码。`,
			],
			closing: `如果不是您本人，请立即重置密码并告知 ${realm} 的管理员。`,
		}),
		invitation: ({ realm, inviter = '有人' }) => ({
			subject: `您受邀加入 ${realm}`,
			paragraphs: [
				`${inviter} 邀请您在 Vrata 控制台的“${realm}”组织中工作。`,
				'请使用此邮箱地址登录或创建账号，然后接受邀请。邀请 7 天内有效。',
			],
			action: '打开控制台',
			closing: '如果您不认识对方，请忽略此邮件。未经您同意，不会发生任何事情。',
		}),
	},
};
