// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const ko: Language = {
	fallback: '버튼이 작동하지 않으면 이 링크를 브라우저에 복사하세요:',
	fromSite: (realm, slug) =>
		`이 메일은 여기에서 계정을 관리하는 사이트 ‘${realm}’ (${slug})을(를) 대신해 Vrata가 보냈습니다.`,
	fromConsole: '이 메일은 Vrata 콘솔에서 보냈습니다.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `${realm} 이메일 주소를 확인해 주세요`,
			paragraphs: [
				`누군가 이 이메일 주소로 ${realm} 계정을 만들었습니다. 본인이라면 주소를 확인해 주세요.`,
				'링크는 한 번만 사용할 수 있으며 24시간 후 만료됩니다.',
			],
			action: '주소 확인',
			closing: '본인이 아니라면 이 메일을 무시하고 링크를 열지 마세요.',
		}),
		reset_password: ({ realm }) => ({
			subject: `${realm} 비밀번호 재설정`,
			paragraphs: [
				`누군가 ${realm} 계정의 비밀번호 재설정을 요청했습니다. 본인이라면 새 비밀번호를 선택하세요.`,
				'링크는 한 번만 사용할 수 있으며 30분 후 만료됩니다. 여러 번 요청했다면 가장 최근 링크만 작동합니다.',
			],
			action: '새 비밀번호 선택',
			closing: '본인이 아니라면 이 메일을 무시하세요. 비밀번호는 그대로 유지됩니다.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `이미 ${realm} 계정이 있습니다`,
			paragraphs: [
				`누군가 이 이메일 주소로 ${realm} 계정을 만들려고 했지만 이미 계정이 있습니다.`,
				'본인이라면 비밀번호로 로그인하세요. 비밀번호를 잊었다면 로그인 페이지의 비밀번호 찾기 링크를 사용하세요.',
			],
			closing: '본인이 아니라면 아무것도 하지 않아도 됩니다.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `${realm} 비밀번호가 변경되었습니다`,
			paragraphs: [
				`${realm} 계정의 비밀번호가 변경되었습니다: ${when}. 모든 기기에서 로그아웃되었습니다.`,
			],
			closing: `본인이 아니라면 지금 비밀번호를 재설정하고 ${realm} 관리자에게 알리세요.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `${realm} 2단계 로그인이 켜졌습니다`,
			paragraphs: [
				`${realm} 계정에 인증 앱이 추가되었습니다: ${when}. 이제부터 로그인하려면 앱의 코드가 필요합니다.`,
			],
			closing: `본인이 아니라면 지금 비밀번호를 재설정하고 ${realm} 관리자에게 알리세요.`,
		}),
		invitation: ({ realm, inviter = '누군가' }) => ({
			subject: `${realm}에 초대되었습니다`,
			paragraphs: [
				`${inviter} 님이 Vrata 콘솔의 ‘${realm}’ 조직에서 함께 일하자고 초대했습니다.`,
				'이 이메일 주소로 로그인하거나 계정을 만든 다음 초대를 수락하세요. 초대는 7일 동안 유효합니다.',
			],
			action: '콘솔 열기',
			closing:
				'누구인지 모르겠다면 이 메일을 무시하세요. 직접 수락하지 않으면 아무 일도 일어나지 않습니다.',
		}),
	},
};
