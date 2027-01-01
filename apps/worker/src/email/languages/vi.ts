// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const vi: Language = {
	fallback: 'Nếu nút không hoạt động, hãy sao chép liên kết này vào trình duyệt:',
	fromSite: (realm, slug) =>
		`Vrata gửi email này thay cho “${realm}” (${slug}), một trang web lưu tài khoản tại đây.`,
	fromConsole: 'Email này được gửi từ bảng điều khiển Vrata.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Xác nhận địa chỉ email của bạn cho ${realm}`,
			paragraphs: [
				`Có người đã tạo tài khoản tại ${realm} bằng địa chỉ email này. Nếu đó là bạn, hãy xác nhận địa chỉ.`,
				'Liên kết dùng được một lần và hết hạn sau 24 giờ.',
			],
			action: 'Xác nhận địa chỉ',
			closing: 'Nếu không phải bạn, hãy bỏ qua email này và đừng mở liên kết.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Đặt lại mật khẩu của bạn cho ${realm}`,
			paragraphs: [
				`Có người đã yêu cầu đặt lại mật khẩu tài khoản của bạn tại ${realm}. Nếu đó là bạn, hãy chọn mật khẩu mới.`,
				'Liên kết dùng được một lần và hết hạn sau 30 phút. Nếu bạn yêu cầu nhiều lần, chỉ liên kết mới nhất hoạt động.',
			],
			action: 'Chọn mật khẩu mới',
			closing: 'Nếu không phải bạn, hãy bỏ qua email này. Mật khẩu của bạn vẫn giữ nguyên.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `Bạn đã có tài khoản tại ${realm}`,
			paragraphs: [
				`Có người đã thử tạo tài khoản tại ${realm} bằng địa chỉ email này, nhưng tài khoản đã tồn tại.`,
				'Nếu đó là bạn, hãy đăng nhập bằng mật khẩu của mình. Nếu quên mật khẩu, hãy dùng liên kết quên mật khẩu trên trang đăng nhập.',
			],
			closing: 'Nếu không phải bạn, bạn không cần làm gì cả.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Mật khẩu của bạn cho ${realm} đã được thay đổi`,
			paragraphs: [
				`Mật khẩu tài khoản của bạn tại ${realm} đã được thay đổi: ${when}. Bạn đã được đăng xuất ở mọi nơi.`,
			],
			closing: `Nếu không phải bạn, hãy đặt lại mật khẩu ngay và báo cho quản trị viên của ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `Đã bật đăng nhập hai bước cho ${realm}`,
			paragraphs: [
				`Một ứng dụng xác thực đã được thêm vào tài khoản của bạn tại ${realm}: ${when}. Từ giờ, bạn cần mã từ ứng dụng này để đăng nhập.`,
			],
			closing: `Nếu không phải bạn, hãy đặt lại mật khẩu ngay và báo cho quản trị viên của ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Có người' }) => ({
			subject: `Bạn được mời vào ${realm}`,
			paragraphs: [
				`${inviter} mời bạn làm việc trong tổ chức “${realm}” trên bảng điều khiển Vrata.`,
				'Hãy đăng nhập hoặc tạo tài khoản bằng địa chỉ email này, sau đó chấp nhận lời mời. Lời mời có hiệu lực trong 7 ngày.',
			],
			action: 'Mở bảng điều khiển',
			closing:
				'Nếu bạn không biết người này, hãy bỏ qua email. Sẽ không có gì xảy ra nếu bạn không đồng ý.',
		}),
	},
};
