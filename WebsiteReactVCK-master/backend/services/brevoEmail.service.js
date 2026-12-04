/**
 * ==============================================================================
 * MOLY COURSE - BREVO EMAIL SERVICE (Sendinblue v3 REST API)
 * ==============================================================================
 * Dịch vụ gửi email giao dịch (Transactional Email) sử dụng Brevo REST API v3.
 * Tự động hỗ trợ:
 * 1. Chế độ Mock / Sandbox: Khi chưa cấu hình BREVO_API_KEY (không gọi API ngoài).
 * 2. Chế độ Production: Gửi email thực qua https://api.brevo.com/v3/smtp/email.
 * 3. Tự động lọc địa chỉ email không hợp lệ / synthetic (.invalid/.local/.internal).
 * 4. Tự động ghi nhật ký gửi email vào bảng email_delivery_logs cho trang Báo cáo gửi mail Admin.
 * 5. Escape HTML đầy đủ để tránh vỡ nội dung (nhất là công thức toán <, >) và ngăn HTML injection.
 * ==============================================================================
 */

import { recordEmailDeliveryLog } from "./emailDeliveryLog.service.js";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const SYNTHETIC_EMAIL_SUFFIXES = [".invalid", ".local", ".internal"];

export const escapeEmailHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const isDeliverableEmail = (rawEmail) => {
  const normalized = String(rawEmail || "").trim().toLowerCase();
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return false;
  return !SYNTHETIC_EMAIL_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
};

export const getEffectiveFrontendUrl = (overrideUrl = null) => {
  const raw = String(overrideUrl || process.env.FRONTEND_URL || "http://localhost:5173");
  const primaryOrigin = raw
    .split(",")
    .map((origin) => origin.trim())
    .find(Boolean) || "http://localhost:5173";
  return primaryOrigin.replace(/\/+$/, "");
};

export const getSupportEmail = () =>
  (
    process.env.SUPPORT_EMAIL
    || process.env.BREVO_SUPPORT_EMAIL
    || process.env.BREVO_SENDER_EMAIL
    || process.env.EMAIL_FROM
    || "notification@molystudio.online"
  ).trim();

/**
 * Lấy cấu hình Brevo từ biến môi trường
 */
const getBrevoConfig = () => {
  const apiKey = (process.env.BREVO_API_KEY || "").trim();
  const senderEmail = (
    process.env.BREVO_SENDER_EMAIL
    || process.env.EMAIL_FROM
    || "notification@molystudio.online"
  ).trim();
  const senderName = (process.env.BREVO_SENDER_NAME || "Moly Course").trim();
  const isConfigured = Boolean(apiKey && apiKey !== "YOUR_BREVO_API_KEY" && apiKey.length > 10);

  return { apiKey, senderEmail, senderName, isConfigured };
};

/**
 * Thông tin trạng thái an toàn (không lộ API key) cho giao diện quản trị
 */
export const getBrevoHealthStatus = () => {
  const { senderEmail, senderName, isConfigured } = getBrevoConfig();
  return {
    provider: "brevo",
    isConfigured,
    mode: isConfigured ? "production" : "mock",
    senderEmail,
    senderName,
    supportEmail: getSupportEmail(),
    frontendUrl: getEffectiveFrontendUrl(),
    nodeEnv: process.env.NODE_ENV || "development",
  };
};

/**
 * Xác định email có thực sự được giao thành công hay không.
 * Ở môi trường production (hoặc khi requireNonMock = true), chế độ mock KHÔNG được coi là đã gửi thật.
 */
export const isRealDeliverySuccess = (
  delivery,
  { requireNonMock = process.env.NODE_ENV === "production" } = {},
) => Boolean(delivery?.success === true && (!requireNonMock || delivery?.mock !== true));

/**
 * Chạy tác vụ gửi email hàng loạt song song có giới hạn concurrency để tránh timeout HTTP.
 */
export const runWithConcurrency = async (items, concurrency = 5, worker) => {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const limit = Math.max(1, Math.min(Number(concurrency) || 5, list.length));
  const results = new Array(list.length);
  let cursor = 0;

  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const current = cursor;
      cursor += 1;
      if (current >= list.length) break;
      results[current] = await worker(list[current], current);
    }
  });
  await Promise.all(runners);
  return results;
};

const stripHtmlTags = (value) =>
  String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const mergeAuditContext = (defaults, paramContext, argContext) => ({
  ...defaults,
  ...(paramContext && typeof paramContext === "object" ? paramContext : {}),
  ...(argContext && typeof argContext === "object" ? argContext : {}),
});

/**
 * Khung HTML email chuẩn thương hiệu Moly Course
 */
const createBaseEmailHtml = ({ title, preheader = "", bodyContent, showSecurityNote = true }) => {
  const safeTitle = escapeEmailHtml(title || "Moly Course");
  const safePreheader = escapeEmailHtml(preheader || "");
  const supportEmail = getSupportEmail();
  const safeSupportEmail = escapeEmailHtml(supportEmail);
  const currentYear = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #1e293b;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      width: 100%;
      background-color: #f8fafc;
      padding: 40px 16px;
    }
    .container {
      max-width: 580px;
      margin: 0 auto;
      background-color: #ffffff;
      border-radius: 20px;
      overflow: hidden;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.01);
      border: 1px solid #e2e8f0;
    }
    .header {
      background: linear-gradient(135deg, #dc2626 0%, #ea580c 50%, #f59e0b 100%);
      padding: 32px 30px;
      text-align: center;
      color: #ffffff;
    }
    .logo-badge {
      display: inline-block;
      background-color: rgba(255, 255, 255, 0.2);
      backdrop-filter: blur(8px);
      padding: 6px 16px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.15em;
      text-transform: uppercase;
      margin-bottom: 12px;
      border: 1px solid rgba(255, 255, 255, 0.3);
    }
    .header-title {
      margin: 0;
      font-size: 24px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.3;
    }
    .content {
      padding: 36px 32px;
      line-height: 1.6;
    }
    .otp-box {
      background: linear-gradient(135deg, #fff1f2 0%, #fff7ed 100%);
      border: 2px dashed #f87171;
      border-radius: 16px;
      padding: 24px;
      text-align: center;
      margin: 28px 0;
    }
    .otp-label {
      font-size: 12px;
      font-weight: 700;
      color: #991b1b;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      margin-bottom: 8px;
    }
    .otp-code {
      font-family: 'SF Mono', Monaco, Consolas, 'Courier New', monospace;
      font-size: 38px;
      font-weight: 900;
      color: #dc2626;
      letter-spacing: 0.25em;
      margin: 4px 0;
      padding-left: 0.25em;
    }
    .otp-expire {
      font-size: 12px;
      color: #b45309;
      font-weight: 600;
      margin-top: 8px;
    }
    .btn {
      display: inline-block;
      background: linear-gradient(135deg, #dc2626 0%, #ea580c 100%);
      color: #ffffff !important;
      text-decoration: none;
      padding: 14px 32px;
      border-radius: 12px;
      font-weight: 700;
      font-size: 14px;
      box-shadow: 0 4px 14px 0 rgba(220, 38, 38, 0.39);
      margin: 20px 0;
    }
    .security-note {
      background-color: #f1f5f9;
      border-radius: 12px;
      padding: 16px;
      font-size: 12px;
      color: #64748b;
      line-height: 1.5;
      margin-top: 24px;
      border-left: 4px solid #94a3b8;
    }
    .footer {
      background-color: #f8fafc;
      padding: 24px 32px;
      text-align: center;
      border-top: 1px solid #e2e8f0;
      font-size: 12px;
      color: #94a3b8;
      line-height: 1.6;
    }
    .footer a {
      color: #ea580c;
      text-decoration: none;
      font-weight: 600;
    }
  </style>
</head>
<body>
  ${safePreheader ? `<span style="display:none;font-size:0px;line-height:0px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;">${safePreheader}</span>` : ""}
  <div class="wrapper">
    <div class="container">
      <div class="header">
        <div class="logo-badge">Moly Course</div>
        <h1 class="header-title">${safeTitle}</h1>
      </div>
      <div class="content">
        ${bodyContent}
        ${
          showSecurityNote
            ? `<div class="security-note">
                <strong>🔒 Lưu ý an ninh:</strong> Tuyệt đối không cung cấp mã xác thực này cho bất kỳ ai, kể cả nhân viên hỗ trợ Moly Course. Nếu bạn không thực hiện yêu cầu này, vui lòng đổi mật khẩu ngay hoặc bỏ qua email.
              </div>`
            : ""
        }
      </div>
      <div class="footer">
        <p style="margin: 0 0 8px 0;"><strong>Moly Course</strong> — Nền tảng học tập &amp; luyện thi trực tuyến HSK &amp; CSCA</p>
        <p style="margin: 0;">Mọi thắc mắc vui lòng liên hệ: <a href="mailto:${safeSupportEmail}">${safeSupportEmail}</a></p>
        <p style="margin: 8px 0 0 0; font-size: 11px; color: #cbd5e1;">© ${currentYear} Moly Course. All rights reserved.</p>
      </div>
    </div>
  </div>
</body>
</html>`;
};

const logDeliveryAttempt = async ({ to, toName, subject, status, providerMessageId, errorMessage, auditContext }) => {
  const ctx = auditContext && typeof auditContext === "object" ? auditContext : {};
  await recordEmailDeliveryLog(
    {
      recipientEmail: to,
      recipientName: toName || ctx.recipientName,
      recipientUserId: ctx.recipientUserId,
      recipientRole: ctx.recipientRole,
      liveClassId: ctx.liveClassId,
      classTitle: ctx.classTitle,
      courseId: ctx.courseId,
      courseTitle: ctx.courseTitle,
      classSessionId: ctx.classSessionId,
      sessionTitle: ctx.sessionTitle,
      entityType: ctx.entityType,
      entityId: ctx.entityId,
      entityTitle: ctx.entityTitle,
      category: ctx.category || "general",
      eventType: ctx.eventType || `email.${ctx.category || "general"}`,
      templateName: ctx.templateName || "sendBrevoEmail",
      triggerSource: ctx.triggerSource || "web",
      reasonLabel: ctx.reasonLabel,
      subject,
      actionUrl: ctx.actionUrl,
      status,
      provider: "brevo",
      providerMessageId,
      errorMessage,
      actorUserId: ctx.actorUserId,
      metadata: ctx.metadata || {},
      sourceRef: ctx.sourceRef,
    },
    { db: ctx.db || null },
  );
};

/**
 * Gửi email qua Brevo REST API v3
 */
export const sendBrevoEmail = async ({ to, toName, subject, htmlContent, textContent, auditContext }) => {
  const { apiKey, senderEmail, senderName, isConfigured } = getBrevoConfig();
  const normalizedTo = String(to || "").trim();

  if (!isDeliverableEmail(normalizedTo)) {
    const errorMessage = "Địa chỉ email không hợp lệ hoặc là email nội bộ (synthetic)";
    await logDeliveryAttempt({
      to: normalizedTo || "(empty)",
      toName,
      subject,
      status: "skipped",
      errorMessage,
      auditContext,
    });
    return {
      success: false,
      skipped: true,
      error: errorMessage,
    };
  }

  // ── MOCK / SANDBOX MODE: Khi chưa cấu hình key ────────────────────────────
  if (!isConfigured) {
    const mockId = `mock-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    console.log("==================================================================");
    console.log(`📧 [BREVO EMAIL SERVICE - MOCK MODE]`);
    console.log(`👉 Trạng thái: Chưa cấu hình BREVO_API_KEY`);
    console.log(`📨 Người gửi: "${senderName}" <${senderEmail}>`);
    console.log(`📬 Người nhận: ${toName ? `"${toName}" ` : ""}<${normalizedTo}>`);
    console.log(`📌 Tiêu đề: ${subject}`);
    if (textContent) {
      console.log(`📝 Nội dung tóm tắt: ${textContent.slice(0, 160)}...`);
    }
    console.log("==================================================================");

    await logDeliveryAttempt({
      to: normalizedTo,
      toName,
      subject,
      status: "mock",
      providerMessageId: mockId,
      errorMessage: "BREVO_API_KEY chưa được cấu hình (Mock mode)",
      auditContext,
    });

    return {
      success: true,
      mock: true,
      messageId: mockId,
    };
  }

  // ── PRODUCTION MODE: Gửi thực tế qua Brevo API ────────────────────────────
  let timeoutId = null;
  try {
    const payload = {
      sender: {
        name: senderName,
        email: senderEmail,
      },
      to: [
        {
          email: normalizedTo,
          name: toName || normalizedTo.split("@")[0],
        },
      ],
      subject,
      htmlContent,
    };

    if (textContent) {
      payload.textContent = textContent;
    }

    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

    const response = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    timeoutId = null;

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      const conciseError = `Brevo API error: ${response.status}${errorText ? ` - ${errorText.slice(0, 300)}` : ""}`;
      console.error(`[BREVO API ERROR] Status ${response.status}:`, errorText);
      await logDeliveryAttempt({
        to: normalizedTo,
        toName,
        subject,
        status: "failed",
        errorMessage: conciseError,
        auditContext,
      });
      return {
        success: false,
        error: `Brevo API error: ${response.status}`,
      };
    }

    const result = await response.json().catch(() => ({}));
    console.log(`[BREVO SUCCESS] Email sent to ${normalizedTo}, messageId: ${result.messageId || "ok"}`);

    await logDeliveryAttempt({
      to: normalizedTo,
      toName,
      subject,
      status: "sent",
      providerMessageId: result.messageId || null,
      auditContext,
    });

    return {
      success: true,
      messageId: result.messageId,
    };
  } catch (error) {
    if (timeoutId) clearTimeout(timeoutId);
    const errorMessage = error?.name === "AbortError"
      ? "Brevo API request timeout (10s)"
      : error?.message || "Unknown Brevo exception";
    console.error("[BREVO EMAIL SERVICE EXCEPTION]:", errorMessage);
    await logDeliveryAttempt({
      to: normalizedTo,
      toName,
      subject,
      status: "failed",
      errorMessage,
      auditContext,
    });
    return {
      success: false,
      error: errorMessage,
    };
  }
};

/**
 * 1. Gửi mã OTP xác nhận đăng ký tài khoản
 */
export const sendSignupOtpEmail = async ({ email, username, otpCode, auditContext: paramAudit }, auditContext) => {
  const title = "Mã Xác Thực Đăng Ký Tài Khoản";
  const safeUsername = escapeEmailHtml(username || "học viên");
  const safeOtp = escapeEmailHtml(otpCode);
  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${safeUsername}</strong>,</p>
    <p style="font-size: 14px; color: #475569;">
      Cảm ơn bạn đã lựa chọn tham gia học tập tại <strong>Moly Course</strong>. Để hoàn tất quy trình tạo tài khoản và bảo mật email, vui lòng nhập mã xác thực gồm 6 chữ số dưới đây:
    </p>

    <div class="otp-box">
      <div class="otp-label">MÃ XÁC THỰC CỦA BẠN</div>
      <div class="otp-code">${safeOtp}</div>
      <div class="otp-expire">⏳ Mã có hiệu lực trong vòng 5 phút</div>
    </div>

    <p style="font-size: 14px; color: #475569;">
      Vui lòng quay lại màn hình đăng ký và nhập mã này để kích hoạt tài khoản của bạn.
    </p>
  `;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] Mã xác thực đăng ký tài khoản: ${otpCode}`,
    htmlContent: createBaseEmailHtml({
      title,
      preheader: `Mã OTP của bạn là ${otpCode}. Có hiệu lực trong 5 phút.`,
      bodyContent,
      showSecurityNote: true,
    }),
    textContent: `Mã xác thực đăng ký tài khoản Moly Course của bạn là: ${otpCode}. Mã có hiệu lực trong 5 phút.`,
    auditContext: mergeAuditContext(
      {
        category: "auth",
        eventType: "auth.signup_otp",
        templateName: "sendSignupOtpEmail",
        triggerSource: "web",
        recipientRole: "guest",
        reasonLabel: "Gửi mã OTP xác thực đăng ký tài khoản",
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 2. Gửi email chào mừng học viên gia nhập Moly Course
 */
export const sendWelcomeEmail = async ({ email, username, auditContext: paramAudit }, auditContext) => {
  const title = "Chào Mừng Gia Nhập Moly Course!";
  const safeUsername = escapeEmailHtml(username || "học viên");
  const coursesUrl = `${getEffectiveFrontendUrl()}/courses`;
  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${safeUsername}</strong> 🎉,</p>
    <p style="font-size: 14px; color: #475569;">
      Tài khoản của bạn tại <strong>Moly Course</strong> đã được kích hoạt thành công! Giờ đây bạn đã có thể bắt đầu hành trình chinh phục các khóa học chất lượng cao:
    </p>

    <div style="background-color: #f8fafc; border-radius: 12px; padding: 18px; margin: 20px 0; border: 1px solid #e2e8f0;">
      <ul style="margin: 0; padding-left: 20px; font-size: 14px; color: #334155; line-height: 1.8;">
        <li>🎓 <strong>Mục Khóa Học CSCA:</strong> Luyện thi chuẩn hóa Toán học &amp; Dự bị Đại học chuyên sâu.</li>
        <li>🇨🇳 <strong>Mục Khóa Học Tiếng Trung:</strong> Lộ trình chuẩn HSK 1 đến HSK 6 và luyện phản xạ khẩu ngữ HSKK.</li>
        <li>📁 <strong>Kho Tài Liệu:</strong> Slide bài giảng, sổ tay từ vựng và audio luyện nghe miễn phí.</li>
        <li>📝 <strong>Bài Tập Tương Tác:</strong> Làm bài trắc nghiệm ngay dưới video bài học và nhận giải thích chi tiết.</li>
      </ul>
    </div>

    <div style="text-align: center;">
      <a href="${escapeEmailHtml(coursesUrl)}" class="btn">
        Khám Phá Khóa Học Ngay →
      </a>
    </div>

    <p style="font-size: 13px; color: #64748b; margin-top: 20px;">
      Chúc bạn có những giờ học hiệu quả và đạt thành tích xuất sắc cùng Moly Course!
    </p>
  `;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: "Chào mừng bạn đến với nền tảng học tập Moly Course!",
    htmlContent: createBaseEmailHtml({
      title,
      preheader: "Tài khoản của bạn đã được kích hoạt thành công. Bắt đầu học ngay!",
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: `Chào mừng ${username || "bạn"} đến với Moly Course! Tài khoản của bạn đã được kích hoạt thành công.`,
    auditContext: mergeAuditContext(
      {
        category: "auth",
        eventType: "auth.welcome",
        templateName: "sendWelcomeEmail",
        triggerSource: "web",
        recipientRole: "student",
        actionUrl: coursesUrl,
        reasonLabel: "Chào mừng học viên hoàn tất đăng ký tài khoản",
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 3. Gửi mã xác nhận quên mật khẩu / đặt lại mật khẩu
 */
export const sendPasswordResetOtpEmail = async ({ email, resetCode, auditContext: paramAudit }, auditContext) => {
  const title = "Yêu Cầu Đặt Lại Mật Khẩu";
  const safeEmail = escapeEmailHtml(email);
  const safeCode = escapeEmailHtml(resetCode);
  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào,</p>
    <p style="font-size: 14px; color: #475569;">
      Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản liên kết với email <strong>${safeEmail}</strong> trên nền tảng <strong>Moly Course</strong>.
    </p>

    <div class="otp-box">
      <div class="otp-label">MÃ ĐẶT LẠI MẬT KHẨU</div>
      <div class="otp-code">${safeCode}</div>
      <div class="otp-expire">⏳ Mã có hiệu lực trong vòng 5 phút</div>
    </div>

    <p style="font-size: 14px; color: #475569;">
      Vui lòng nhập mã này vào trang xác thực để tiến hành thiết lập mật khẩu mới cho tài khoản của bạn.
    </p>
  `;

  return sendBrevoEmail({
    to: email,
    subject: `[Moly Course] Mã xác thực đặt lại mật khẩu: ${resetCode}`,
    htmlContent: createBaseEmailHtml({
      title,
      preheader: `Mã xác thực đặt lại mật khẩu của bạn là ${resetCode}. Hết hạn sau 5 phút.`,
      bodyContent,
      showSecurityNote: true,
    }),
    textContent: `Mã xác thực đặt lại mật khẩu Moly Course của bạn là: ${resetCode}. Mã có hiệu lực trong 5 phút.`,
    auditContext: mergeAuditContext(
      {
        category: "auth",
        eventType: "auth.password_reset_otp",
        templateName: "sendPasswordResetOtpEmail",
        triggerSource: "web",
        recipientRole: "student",
        reasonLabel: "Gửi mã OTP đặt lại mật khẩu",
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 4. Gửi email thông báo đổi mật khẩu thành công
 */
export const sendPasswordChangedNotificationEmail = async (
  { email, username, auditContext: paramAudit },
  auditContext,
) => {
  const title = "Mật Khẩu Đã Được Thay Đổi";
  const changedAtVn = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const supportEmail = getSupportEmail();
  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${escapeEmailHtml(username || "học viên")}</strong>,</p>
    <p style="font-size: 14px; color: #475569;">
      Mật khẩu cho tài khoản Moly Course của bạn (email: <strong>${escapeEmailHtml(email)}</strong>) vừa được cập nhật thành công vào lúc <strong>${escapeEmailHtml(changedAtVn)}</strong>.
    </p>

    <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 16px; margin: 20px 0; color: #166534; font-size: 14px;">
      ✓ Tất cả các phiên đăng nhập cũ trên các thiết bị khác đã được đăng xuất an toàn. Bạn có thể sử dụng mật khẩu mới để đăng nhập lại.
    </div>

    <p style="font-size: 13px; color: #dc2626; font-weight: 600;">
      ⚠️ Cảnh báo: Nếu bạn KHÔNG thực hiện thay đổi này, hãy liên hệ ngay với đội ngũ hỗ trợ của Moly Course tại ${escapeEmailHtml(supportEmail)} để bảo vệ tài khoản.
    </p>
  `;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: "[Moly Course] Mật khẩu tài khoản của bạn đã được thay đổi",
    htmlContent: createBaseEmailHtml({
      title,
      preheader: "Mật khẩu của bạn tại Moly Course vừa được đổi thành công.",
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: `Mật khẩu tài khoản Moly Course của bạn vừa được thay đổi thành công vào lúc ${changedAtVn}.`,
    auditContext: mergeAuditContext(
      {
        category: "auth",
        eventType: "auth.password_changed",
        templateName: "sendPasswordChangedNotificationEmail",
        triggerSource: "web",
        recipientRole: "student",
        reasonLabel: "Thông báo tài khoản vừa đổi mật khẩu thành công",
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 5. Gửi email thông báo chung (Chấm bài, Tóm tắt tái sử dụng Quiz, Lịch học...)
 * Lưu ý bảo mật: `message` luôn được escape HTML an toàn (tránh lỗi công thức toán <, >).
 * Chỉ sử dụng `htmlBody` cho HTML cấu trúc đã tự escape từ hệ thống nội bộ.
 */
export const sendNotificationEmail = async (
  { email, username, title, message = "", htmlBody = null, actionUrl, actionText, auditContext: paramAudit },
  auditContext,
) => {
  const safeUsername = escapeEmailHtml(username || "học viên");
  const safeTitle = title || "Thông báo từ Moly Course";
  const plainTextMessage = message ? String(message) : stripHtmlTags(htmlBody || "");
  const renderedMessageHtml = htmlBody
    ? String(htmlBody)
    : escapeEmailHtml(plainTextMessage).replace(/\r?\n/g, "<br/>");
  const safeActionUrl = actionUrl ? escapeEmailHtml(actionUrl) : "";
  const safeActionText = escapeEmailHtml(actionText || "Xem Chi Tiết →");

  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${safeUsername}</strong>,</p>
    <div style="font-size: 14px; color: #475569; line-height: 1.7;">
      ${renderedMessageHtml}
    </div>
    ${
      safeActionUrl
        ? `<div style="text-align: center; margin: 24px 0;">
            <a href="${safeActionUrl}" class="btn">${safeActionText}</a>
          </div>`
        : ""
    }
  `;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] ${safeTitle}`,
    htmlContent: createBaseEmailHtml({
      title: safeTitle,
      preheader: plainTextMessage.slice(0, 120),
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: `${safeTitle}: ${plainTextMessage}`,
    auditContext: mergeAuditContext(
      {
        category: "general",
        eventType: "notification.email",
        templateName: "sendNotificationEmail",
        triggerSource: "web",
        actionUrl: actionUrl || null,
        reasonLabel: safeTitle,
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 6. Gửi email xác nhận đăng ký khóa học thành công
 */
export const sendCourseEnrollmentEmail = async (
  { email, username, courseName, courseUrl, auditContext: paramAudit },
  auditContext,
) => {
  const title = "Đăng Ký Khóa Học Thành Công!";
  const safeUsername = escapeEmailHtml(username || "học viên");
  const safeCourseName = escapeEmailHtml(courseName || "tại Moly Course");
  const safeCourseCardName = escapeEmailHtml(courseName || "Khóa học Moly Course");
  const safeCourseUrl = courseUrl ? escapeEmailHtml(courseUrl) : "";
  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${safeUsername}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.7;">
      Chúc mừng bạn đã đăng ký thành công khóa học <strong>${safeCourseName}</strong>! Toàn bộ bài giảng video, bài tập và tài liệu học tập của khóa học đã sẵn sàng để bạn trải nghiệm.
    </p>

    <div style="background-color: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 18px; margin: 24px 0; text-align: center;">
      <p style="font-size: 13px; color: #9a3412; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin: 0 0 6px 0;">Khóa học của bạn</p>
      <p style="font-size: 18px; font-weight: 800; color: #ea580c; margin: 0;">${safeCourseCardName}</p>
    </div>

    ${
      safeCourseUrl
        ? `<div style="text-align: center; margin: 28px 0;">
            <a href="${safeCourseUrl}" class="btn" style="background: linear-gradient(135deg, #dc2626 0%, #ea580c 100%); color: #ffffff; padding: 14px 32px; border-radius: 12px; font-weight: 700; text-decoration: none; display: inline-block;">Bắt Đầu Học Ngay →</a>
          </div>`
        : ""
    }

    <p style="font-size: 13px; color: #64748b; line-height: 1.6;">
      💡 <em>Mẹo học tập: Hãy duy trì thói quen học ít nhất 30 phút mỗi ngày và hoàn thành đầy đủ bài tập để đạt kết quả tốt nhất!</em>
    </p>
  `;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] Đăng ký thành công khóa học: ${courseName || ""}`,
    htmlContent: createBaseEmailHtml({
      title,
      preheader: `Chúc mừng bạn đã đăng ký thành công khóa học ${courseName || "tại Moly Course"}.`,
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: `Chúc mừng ${username || "bạn"} đã đăng ký thành công khóa học: ${courseName || ""}. Truy cập Moly Course để bắt đầu học ngay!`,
    auditContext: mergeAuditContext(
      {
        category: "enrollment",
        eventType: "course.enrolled",
        templateName: "sendCourseEnrollmentEmail",
        triggerSource: "web",
        recipientRole: "student",
        courseTitle: courseName || null,
        entityType: "course",
        entityTitle: courseName || null,
        actionUrl: courseUrl || null,
        reasonLabel: "Xác nhận đăng ký / mở quyền khóa học",
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 7. Gửi email xác nhận mở quyền lớp học / khóa Record (Live, Record Mirror, Record Độc lập).
 */
export const sendClassEnrollmentApprovedEmail = async (
  {
    email,
    username,
    className,
    courseName,
    instructorName,
    classUrl,
    learningMode = "live",
    isIndependentRecord = false,
    isTest = false,
    auditContext: paramAudit,
  },
  auditContext,
) => {
  const publicName = (value) => String(value || "")
    .replace(/\b(?:independent|inherited|mirror)\b/gi, "")
    .replace(/độc\s+lập|kế\s+thừa/gi, "")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s*[-–—]\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  className = publicName(className);
  courseName = publicName(courseName);
  const safeUsername = escapeEmailHtml(username || "học viên");
  const isRecording = String(learningMode).toLowerCase() === "recording";
  const isStandaloneRecord = isRecording && Boolean(isIndependentRecord);
  const displayTargetName = isStandaloneRecord
    ? (courseName || className || "khóa học Record của bạn")
    : (className || courseName || "lớp học của bạn");
  const safeClassName = escapeEmailHtml(displayTargetName);
  const safeCourseName = escapeEmailHtml(courseName || "Moly Course");
  const safeInstructorName = escapeEmailHtml(instructorName || "Đang cập nhật");
  const safeClassUrl = classUrl ? escapeEmailHtml(classUrl) : "";
  const learningModeLabel = isRecording ? "Học qua bản ghi (Record)" : "Học trực tiếp";
  const actionLabel = isStandaloneRecord
    ? "Bắt Đầu Học Khóa Record →"
    : isRecording
      ? "Mở Khóa Học Record →"
      : "Mở Lớp Học →";
  const title = isTest
    ? "Email Kiểm Tra Xác Nhận Ghi Danh"
    : isStandaloneRecord
      ? "Chúc Mừng Bạn Đã Được Mở Khóa Học Record!"
      : "Chúc Mừng Bạn Đã Được Thêm Vào Lớp!";
  const introLine = `Chúc mừng bạn! Bạn đã được thêm vào lớp học <strong>${safeClassName}</strong> trên Moly Course.`;
  const cardHeading = isStandaloneRecord ? "Thông tin khóa học Record" : "Thông tin lớp học";
  const showCourseRow = !isStandaloneRecord || (courseName && className && courseName !== className);
  const showInstructorRow = Boolean(instructorName) || !isStandaloneRecord;
  const bodyContent = `
    ${isTest
      ? `<div style="background-color: #fef3c7; border: 1px solid #f59e0b; border-radius: 10px; padding: 12px 14px; margin: 0 0 20px 0; color: #92400e; font-size: 13px; line-height: 1.6;"><strong>Đây là email kiểm tra.</strong> Không có dữ liệu ghi danh nào được thay đổi.</div>`
      : ""}
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${safeUsername}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.7;">
      ${introLine}
    </p>

    <div style="background: linear-gradient(135deg, #fff7ed 0%, #fff1f2 100%); border: 1px solid #fed7aa; border-radius: 14px; padding: 20px; margin: 24px 0;">
      <p style="font-size: 12px; color: #9a3412; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; margin: 0 0 10px 0;">${cardHeading}</p>
      <p style="font-size: 19px; font-weight: 800; color: #c2410c; margin: 0 0 12px 0;">${safeClassName}</p>
      ${showCourseRow ? `<p style="font-size: 13px; color: #475569; margin: 5px 0;"><strong>Khóa học:</strong> ${safeCourseName}</p>` : ""}
      ${showInstructorRow ? `<p style="font-size: 13px; color: #475569; margin: 5px 0;"><strong>Giảng viên:</strong> ${safeInstructorName}</p>` : ""}
      <p style="font-size: 13px; color: #475569; margin: 5px 0;"><strong>Hình thức:</strong> ${learningModeLabel}</p>
    </div>

    ${safeClassUrl
      ? `<div style="text-align: center; margin: 28px 0;">
          <a href="${safeClassUrl}" class="btn">${actionLabel}</a>
        </div>`
      : ""}

    <p style="font-size: 13px; color: #64748b; line-height: 1.7;">
      ${isStandaloneRecord
        ? "Bạn có thể đăng nhập Moly Course để xem toàn bộ bài giảng video theo lộ trình, tài liệu đi kèm và làm bài tập/quiz bất cứ lúc nào."
        : isRecording
          ? "Bạn có thể đăng nhập Moly Course để xem bản ghi, lộ trình buổi học, tài liệu và hoàn thành bài tập/quiz đúng hạn."
          : "Bạn có thể đăng nhập Moly Course để xem lịch học, tài liệu, bài tập và các thông báo mới nhất của lớp."}
    </p>
  `;

  const subjectTarget = `Chúc mừng bạn đã được thêm vào lớp học: ${displayTargetName}`;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] ${isTest ? "[KIỂM TRA] " : ""}${subjectTarget}`,
    htmlContent: createBaseEmailHtml({
      title,
      preheader: `Bạn đã được thêm vào lớp học ${displayTargetName} trên Moly Course.`,
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: [
      isTest ? "ĐÂY LÀ EMAIL KIỂM TRA - Không có dữ liệu ghi danh nào được thay đổi." : null,
      `Xin chào ${username || "học viên"},`,
      `Chúc mừng bạn đã được thêm vào lớp học ${displayTargetName} trên Moly Course.`,
      showCourseRow && courseName ? `Khóa học: ${courseName}.` : null,
      instructorName ? `Giảng viên: ${instructorName}.` : null,
      `Hình thức: ${learningModeLabel}.`,
      classUrl ? `${isRecording ? "Mở khóa học Record" : "Mở lớp học"}: ${classUrl}` : null,
    ].filter(Boolean).join("\n"),
    auditContext: mergeAuditContext(
      {
        category: isTest ? "admin_test" : "enrollment",
        eventType: isTest ? "admin.test_email" : "class.enrollment_approved",
        templateName: "sendClassEnrollmentApprovedEmail",
        triggerSource: isTest ? "admin_test" : "web",
        recipientRole: "student",
        classTitle: className || null,
        courseTitle: courseName || null,
        entityType: "class_enrollment",
        entityTitle: displayTargetName,
        actionUrl: classUrl || null,
        reasonLabel: isTest
          ? "Email kiểm tra mẫu xác nhận ghi danh"
          : isStandaloneRecord
            ? "Mở quyền truy cập khóa học Record"
            : "Xác nhận thêm học viên vào lớp học",
      },
      paramAudit,
      auditContext,
    ),
  });
};

const formatVietnamDeadlineForEmail = (value) => {
  if (!value) return "Chưa đặt hạn nộp cụ thể";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Chưa đặt hạn nộp cụ thể";
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

const cleanHomeworkDescription = (value) => {
  if (!value || typeof value !== "string") return "";
  const stripped = value
    .replace(/<!--\s*MOLI_QUIZ_META:[\s\S]*?-->/g, "")
    .trim();
  if (!stripped) return "";
  return stripped.length > 500 ? `${stripped.slice(0, 500).trim()}...` : stripped;
};

/**
 * 8. Gửi email thông báo Bài tập về nhà / Quiz mới (kèm hạn nộp, lớp học, buổi học, hướng dẫn)
 */
export const sendHomeworkAssignedEmail = async (
  {
    email,
    username,
    homeworkKind = "assignment",
    assignmentType = "homework",
    title: homeworkTitle,
    description,
    dueDate,
    classTitle,
    courseTitle,
    sessionTitle,
    instructorName,
    maxScore,
    durationMinutes,
    attemptLimit,
    passingScore,
    actionUrl,
    auditContext: paramAudit,
  },
  auditContext,
) => {
  const isQuizHomework = homeworkKind === "quiz" || assignmentType === "quiz";
  const typeLabelMap = {
    homework: "Bài tập về nhà",
    essay: "Bài tập tự luận về nhà",
    hskk: "Bài tập luyện nói (HSKK) về nhà",
    quiz: "Quiz về nhà",
  };
  const badgeLabel = isQuizHomework
    ? "Quiz Về Nhà"
    : typeLabelMap[String(assignmentType || "homework").toLowerCase()] || "Bài tập về nhà";
  const headerTitle = isQuizHomework ? "Quiz Về Nhà Mới!" : "Bài Tập Về Nhà Mới!";
  const subjectPrefix = isQuizHomework ? "Quiz về nhà mới" : "Bài tập về nhà mới";
  const ctaText = isQuizHomework ? "Làm Quiz Về Nhà Ngay →" : "Xem & Nộp Bài Tập Ngay →";
  const deadlineText = formatVietnamDeadlineForEmail(dueDate);
  const cleanedDescription = cleanHomeworkDescription(description);
  const frontendUrl = getEffectiveFrontendUrl();
  const resolvedActionUrl = actionUrl || `${frontendUrl}/lms/dashboard`;
  const safeTitle = homeworkTitle || "Bài tập về nhà mới";

  const detailRows = [
    classTitle ? `<li>🏫 <strong>Lớp học:</strong> ${escapeEmailHtml(classTitle)}</li>` : "",
    courseTitle ? `<li>📘 <strong>Khóa học:</strong> ${escapeEmailHtml(courseTitle)}</li>` : "",
    sessionTitle ? `<li>🗓️ <strong>Buổi học:</strong> ${escapeEmailHtml(sessionTitle)}</li>` : "",
    instructorName ? `<li>👨‍🏫 <strong>Giảng viên:</strong> ${escapeEmailHtml(instructorName)}</li>` : "",
    `<li>⏰ <strong>Hạn nộp:</strong> <span style="color: #dc2626; font-weight: 700;">${escapeEmailHtml(deadlineText)}</span></li>`,
    isQuizHomework
      ? `<li>⏱️ <strong>Thời lượng:</strong> ${Number(durationMinutes) > 0 ? `${Number(durationMinutes)} phút` : "Không giới hạn"}${Number(attemptLimit) > 0 ? ` • <strong>Số lượt làm:</strong> tối đa ${Number(attemptLimit)} lượt` : ""}${Number.isFinite(Number(passingScore)) && Number(passingScore) > 0 ? ` • <strong>Điểm đạt:</strong> ${Number(passingScore)}%` : ""}</li>`
      : Number(maxScore) > 0
        ? `<li>🎯 <strong>Thang điểm:</strong> ${escapeEmailHtml(maxScore)} điểm</li>`
        : "",
  ].filter(Boolean).join("");

  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${escapeEmailHtml(username || "học viên")}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.7;">
      Giảng viên vừa giao một <strong>${escapeEmailHtml(badgeLabel.toLowerCase())}</strong> mới cho lớp của bạn trên hệ thống <strong>Moly Course</strong>. Vui lòng xem thông tin chi tiết bên dưới để chủ động hoàn thành đúng hạn:
    </p>

    <div style="background-color: #fff7ed; border: 1px solid #fed7aa; border-radius: 14px; padding: 20px; margin: 22px 0;">
      <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #ea580c; margin-bottom: 6px;">
        ${escapeEmailHtml(badgeLabel)}
      </div>
      <div style="font-size: 18px; font-weight: 800; color: #0f172a; margin-bottom: 14px; line-height: 1.4;">
        ${escapeEmailHtml(safeTitle)}
      </div>
      <ul style="margin: 0; padding-left: 20px; font-size: 14px; color: #334155; line-height: 1.9;">
        ${detailRows}
      </ul>
    </div>

    ${
      cleanedDescription
        ? `<div style="background-color: #f8fafc; border-left: 4px solid #ea580c; border-radius: 8px; padding: 14px 16px; margin: 18px 0; font-size: 13px; color: #475569; line-height: 1.6; white-space: pre-line;"><strong>📌 Hướng dẫn / Yêu cầu:</strong><br/>${escapeEmailHtml(cleanedDescription)}</div>`
        : ""
    }

    <div style="text-align: center; margin: 26px 0;">
      <a href="${escapeEmailHtml(resolvedActionUrl)}" class="btn">${escapeEmailHtml(ctaText)}</a>
    </div>

    <p style="font-size: 13px; color: #64748b; line-height: 1.6; margin-top: 16px;">
      💡 <em>Lưu ý: Bạn nên hoàn thành và nộp bài trước thời hạn ít nhất 15–30 phút để tránh bị tính nộp muộn.</em>
    </p>
  `;

  const subjectClassSuffix = classTitle ? ` - Lớp ${classTitle}` : "";
  const textParts = [
    `[Moly Course] ${subjectPrefix}: ${safeTitle}`,
    classTitle ? `Lớp học: ${classTitle}` : null,
    courseTitle ? `Khóa học: ${courseTitle}` : null,
    sessionTitle ? `Buổi học: ${sessionTitle}` : null,
    `Hạn nộp: ${deadlineText}`,
    cleanedDescription ? `Hướng dẫn: ${cleanedDescription}` : null,
    `Làm bài tại: ${resolvedActionUrl}`,
  ].filter(Boolean);

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] ${subjectPrefix}: ${safeTitle}${subjectClassSuffix}`,
    htmlContent: createBaseEmailHtml({
      title: headerTitle,
      preheader: `${badgeLabel}: ${safeTitle} | Hạn nộp: ${deadlineText}${classTitle ? ` | Lớp: ${classTitle}` : ""}`,
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: textParts.join("\n"),
    auditContext: mergeAuditContext(
      {
        category: isQuizHomework ? "quiz_published" : "homework_assigned",
        eventType: isQuizHomework ? "quiz.published" : "assignment.published",
        templateName: "sendHomeworkAssignedEmail",
        triggerSource: "web",
        recipientRole: "student",
        classTitle: classTitle || null,
        courseTitle: courseTitle || null,
        sessionTitle: sessionTitle || null,
        entityType: isQuizHomework ? "quiz" : "assignment",
        entityTitle: safeTitle,
        actionUrl: resolvedActionUrl,
        reasonLabel: isQuizHomework ? "Công bố Quiz mới cho lớp học" : "Giao bài tập về nhà mới",
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 9. Gửi một lời nhắc nhẹ khi bài tập/quiz về nhà còn tối đa 12 giờ.
 */
export const sendHomeworkDueReminderEmail = async (
  {
    email,
    username,
    homeworkKind = "assignment",
    title: homeworkTitle,
    dueDate,
    classTitle,
    courseTitle,
    sessionTitle,
    actionUrl,
    isTest = false,
    auditContext: paramAudit,
  },
  auditContext,
) => {
  const isQuiz = homeworkKind === "quiz";
  const itemLabel = isQuiz ? "quiz về nhà" : "bài tập về nhà";
  const safeTitle = homeworkTitle || (isQuiz ? "Quiz về nhà" : "Bài tập về nhà");
  const deadlineText = formatVietnamDeadlineForEmail(dueDate);
  const frontendUrl = getEffectiveFrontendUrl();
  const resolvedActionUrl = actionUrl || `${frontendUrl}/lms/dashboard`;
  const testPrefix = isTest ? "[KIỂM TRA] " : "";

  const bodyContent = `
    ${isTest ? `<div style="margin-bottom: 18px; padding: 10px 12px; border-radius: 10px; background: #eff6ff; color: #1d4ed8; font-size: 12px; font-weight: 800; text-align: center;">EMAIL KIỂM TRA MẪU NHẮC HẠN — không thay đổi dữ liệu bài làm</div>` : ""}
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${escapeEmailHtml(username || "bạn")}</strong> 🌷</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.75;">
      Moly nhắc nhẹ là <strong>${escapeEmailHtml(itemLabel)}</strong> dưới đây sắp đến hạn rồi nè.
      Hệ thống chưa ghi nhận bài nộp của bạn, nên khi thuận tiện bạn nhớ vào hoàn thành nhé. Chúc bạn làm bài thật tốt! ✨
    </p>

    <div style="background: linear-gradient(135deg, #fff7ed 0%, #fefce8 100%); border: 1px solid #fed7aa; border-radius: 16px; padding: 20px; margin: 22px 0;">
      <div style="font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: .08em; color: #ea580c; margin-bottom: 7px;">Còn chưa đầy 12 giờ</div>
      <div style="font-size: 18px; font-weight: 900; color: #0f172a; line-height: 1.45; margin-bottom: 12px;">${escapeEmailHtml(safeTitle)}</div>
      <ul style="margin: 0; padding-left: 20px; color: #475569; font-size: 13px; line-height: 1.9;">
        ${classTitle ? `<li>🏫 <strong>Lớp:</strong> ${escapeEmailHtml(classTitle)}</li>` : ""}
        ${courseTitle ? `<li>📘 <strong>Khóa học:</strong> ${escapeEmailHtml(courseTitle)}</li>` : ""}
        ${sessionTitle ? `<li>🗓️ <strong>Buổi học:</strong> ${escapeEmailHtml(sessionTitle)}</li>` : ""}
        <li>⏰ <strong>Hạn hoàn thành:</strong> <span style="color: #dc2626; font-weight: 900;">${escapeEmailHtml(deadlineText)}</span></li>
      </ul>
    </div>

    <div style="text-align: center; margin: 26px 0 12px;">
      <a href="${escapeEmailHtml(resolvedActionUrl)}" class="btn">${isQuiz ? "Vào Làm Quiz Ngay →" : "Vào Làm Bài Ngay →"}</a>
    </div>

    <p style="font-size: 13px; color: #64748b; line-height: 1.7; text-align: center;">
      Cố lên một chút nữa thôi, hoàn thành sớm để mình thật thoải mái nha 💛
    </p>
  `;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] ${testPrefix}Nhắc nhẹ: ${safeTitle} sắp đến hạn rồi 🌷`,
    htmlContent: createBaseEmailHtml({
      title: "Moly Nhắc Bạn Một Chút Nè!",
      preheader: `${safeTitle} sẽ hết hạn lúc ${deadlineText}. Bạn nhớ hoàn thành nhé!`,
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: [
      isTest ? "ĐÂY LÀ EMAIL KIỂM TRA - Không thay đổi dữ liệu bài làm." : null,
      `Xin chào ${username || "bạn"},`,
      `${safeTitle} sắp đến hạn. Hệ thống chưa ghi nhận bài nộp của bạn.`,
      classTitle ? `Lớp: ${classTitle}` : null,
      `Hạn hoàn thành: ${deadlineText}`,
      `Vào làm bài: ${resolvedActionUrl}`,
    ].filter(Boolean).join("\n"),
    auditContext: mergeAuditContext(
      {
        category: isTest ? "admin_test" : (isQuiz ? "quiz_reminder_12h" : "assignment_reminder_12h"),
        eventType: isQuiz ? "quiz.due_12h" : "assignment.due_12h",
        templateName: "sendHomeworkDueReminderEmail",
        triggerSource: isTest ? "admin_test" : "worker",
        recipientRole: "student",
        classTitle: classTitle || null,
        courseTitle: courseTitle || null,
        sessionTitle: sessionTitle || null,
        entityType: isQuiz ? "quiz" : "assignment",
        entityTitle: safeTitle,
        actionUrl: resolvedActionUrl,
        reasonLabel: isQuiz
          ? "Nhắc hạn nộp Quiz về nhà (trước 12 giờ)"
          : "Nhắc hạn nộp Bài tập về nhà (trước 12 giờ)",
      },
      paramAudit,
      auditContext,
    ),
  });
};

const formatQuizReportNumber = (value, suffix = "") => {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return `${Number.isInteger(number) ? number : number.toFixed(1)}${suffix}`;
};

const formatQuizReportDuration = (seconds) => {
  const totalSeconds = Number(seconds);
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "—";
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = Math.round(totalSeconds % 60);
  return minutes > 0 ? `${minutes} phút ${remainingSeconds} giây` : `${remainingSeconds} giây`;
};

const formatQuizReportDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

const quizReportStudentStatus = (student) => {
  if (student?.status === "graded") return { label: "Đã nộp", color: "#166534", background: "#dcfce7" };
  if (student?.status === "pending_grading") return { label: "Đã nộp - chờ chấm", color: "#92400e", background: "#fef3c7" };
  if (student?.status === "in_progress") return { label: "Đang làm", color: "#1d4ed8", background: "#dbeafe" };
  return { label: "Chưa nộp", color: "#b91c1c", background: "#fee2e2" };
};

/**
 * 10. Gửi báo cáo tổng thể khi quiz đóng hoặc sau khi chấm xong phần tự luận.
 */
export const sendQuizClosedReportEmail = async (
  {
    email,
    username,
    report,
    reportKind,
    quizId,
    recipientRole,
    auditContext: paramAudit,
  },
  auditContext,
) => {
  const snapshot = report || {};
  const quiz = snapshot.quiz || {};
  const summary = snapshot.summary || {};
  const students = Array.isArray(snapshot.students) ? snapshot.students : [];
  const provisional = Boolean(snapshot.report?.provisional || reportKind === "provisional");
  const reportLabel = provisional ? "Báo cáo tạm thời" : "Báo cáo hoàn tất";
  const safeQuizTitle = quiz.title || `Quiz #${quizId || quiz.id || ""}`;
  const frontendUrl = getEffectiveFrontendUrl();
  const reportBasePath = recipientRole === "admin" ? "/admin/quizzes" : "/lms/teacher/quizzes";
  const reportUrl = `${frontendUrl}${reportBasePath}?reportQuizId=${encodeURIComponent(quizId || quiz.id || "")}`;

  const metricRows = [
    ["Sĩ số", formatQuizReportNumber(summary.rosterTotal)],
    ["Đã nộp", `${formatQuizReportNumber(summary.submitted)} (${formatQuizReportNumber(summary.rosterTotal > 0 ? (Number(summary.submitted || 0) / Number(summary.rosterTotal)) * 100 : 0, "%")})`],
    ["Đã chấm hoàn tất", formatQuizReportNumber(summary.fullyGraded)],
    ["Chờ chấm tự luận", formatQuizReportNumber(summary.pendingEssay)],
    ["Điểm trung bình", formatQuizReportNumber(summary.averageScore, "%")],
    ["Cao nhất / thấp nhất", `${formatQuizReportNumber(summary.maxScore, "%")} / ${formatQuizReportNumber(summary.minScore, "%")}`],
    ["Đạt / chưa đạt", `${formatQuizReportNumber(summary.passed)} / ${formatQuizReportNumber(summary.failed)}`],
    ["Tự động nộp", formatQuizReportNumber(summary.autoSubmitted)],
    ["Thời gian làm trung bình", formatQuizReportDuration(summary.averageDurationSeconds)],
  ];

  const metricsHtml = metricRows.map(([label, value]) => `
    <tr>
      <td style="padding: 9px 10px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 13px;">${escapeEmailHtml(label)}</td>
      <td style="padding: 9px 10px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 13px; font-weight: 800; text-align: right;">${escapeEmailHtml(value)}</td>
    </tr>`).join("");

  const studentRowsHtml = students.map((student, index) => {
    const status = quizReportStudentStatus(student);
    const learningMode = student.learningMode === "recording" ? "Record" : "Live";
    const hasScore = student.score !== null && student.score !== undefined
      && student.maxScore !== null && student.maxScore !== undefined;
    const result = student.passed === true ? "Đạt" : student.passed === false ? "Chưa đạt" : "—";
    return `
      <tr>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 12px; text-align: center;">${index + 1}</td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 12px; font-weight: 700;">${escapeEmailHtml(student.name || student.email || `Học viên #${student.userId || index + 1}`)}</td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #475569; font-size: 12px; text-align: center; font-weight: 700;">${learningMode}</td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; font-size: 12px; text-align: center;"><span style="display: inline-block; padding: 3px 7px; border-radius: 999px; color: ${status.color}; background: ${status.background}; font-weight: 800; white-space: nowrap;">${escapeEmailHtml(status.label)}</span></td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 12px; font-weight: 800; text-align: center; white-space: nowrap;">${hasScore ? `${formatQuizReportNumber(student.score)}/${formatQuizReportNumber(student.maxScore)}` : "—"}</td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 12px; text-align: center;">${formatQuizReportNumber(student.percentage, "%")}</td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 12px; text-align: center; white-space: nowrap;">${escapeEmailHtml(result)}</td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 12px; text-align: center;">${student.attemptNumber ? formatQuizReportNumber(student.attemptNumber) : "—"}</td>
        <td style="padding: 9px 8px; border-bottom: 1px solid #e2e8f0; color: #475569; font-size: 11px; text-align: center; white-space: nowrap;">${formatQuizReportDateTime(student.submittedAt)}</td>
      </tr>`;
  }).join("");

  const studentTableHtml = students.length > 0
    ? `<div style="margin: 22px 0;">
        <h3 style="margin: 0 0 10px; font-size: 14px; color: #0f172a;">Chi tiết tình trạng học viên</h3>
        <div style="overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 12px;">
          <table role="presentation" style="width: 100%; min-width: 760px; border-collapse: collapse;">
            <thead>
              <tr style="background: #f8fafc;">
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">STT</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: left;">Học viên</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">Hình thức</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">Trạng thái</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">Điểm</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">Tỷ lệ</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">Kết quả</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">Lượt</th>
                <th style="padding: 9px 8px; color: #475569; font-size: 11px; text-align: center;">Nộp lúc</th>
              </tr>
            </thead>
            <tbody>${studentRowsHtml}</tbody>
          </table>
        </div>
      </div>`
    : `<p style="margin: 22px 0; color: #64748b; font-size: 13px;">Lớp chưa có học viên trong danh sách báo cáo.</p>`;

  const bodyContent = `
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${escapeEmailHtml(username || "giảng viên")}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.7;">
      Quiz <strong>${escapeEmailHtml(safeQuizTitle)}</strong>${quiz.classTitle ? ` của lớp <strong>${escapeEmailHtml(quiz.classTitle)}</strong>` : ""} đã đến thời điểm tổng hợp kết quả.
      ${provisional ? "Báo cáo này đang tạm thời vì vẫn còn bài tự luận chờ chấm; hệ thống sẽ gửi bản hoàn tất sau khi chấm xong." : "Kết quả trong báo cáo đã hoàn tất theo dữ liệu chấm bài hiện tại."}
    </p>

    <div style="margin: 20px 0; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden;">
      <div style="background: ${provisional ? "#fffbeb" : "#ecfdf5"}; padding: 12px 14px; color: ${provisional ? "#92400e" : "#065f46"}; font-size: 12px; font-weight: 900; text-transform: uppercase; letter-spacing: .06em;">
        ${escapeEmailHtml(reportLabel)}${quiz.sessionTitle ? ` · ${escapeEmailHtml(quiz.sessionTitle)}` : ""}
      </div>
      <table role="presentation" style="width: 100%; border-collapse: collapse;">${metricsHtml}</table>
    </div>

    ${studentTableHtml}

    <div style="text-align: center; margin: 26px 0 10px;">
      <a href="${escapeEmailHtml(reportUrl)}" class="btn">Mở Báo Cáo Chi Tiết →</a>
    </div>
  `;

  const textContent = [
    `${reportLabel}: ${safeQuizTitle}`,
    quiz.classTitle ? `Lớp: ${quiz.classTitle}` : null,
    `Đã nộp: ${summary.submitted || 0}/${summary.rosterTotal || 0}`,
    `Đã chấm hoàn tất: ${summary.fullyGraded || 0}`,
    `Chờ chấm tự luận: ${summary.pendingEssay || 0}`,
    `Điểm trung bình: ${formatQuizReportNumber(summary.averageScore, "%")}`,
    `Đạt / chưa đạt: ${summary.passed || 0}/${summary.failed || 0}`,
    `Tự động nộp: ${summary.autoSubmitted || 0}`,
    ...students.map((student, index) => {
      const status = quizReportStudentStatus(student).label;
      const score = student.score !== null && student.score !== undefined
        ? `${formatQuizReportNumber(student.score)}/${formatQuizReportNumber(student.maxScore)}`
        : "—";
      const learningMode = student.learningMode === "recording" ? "Record" : "Live";
      return `${index + 1}. ${student.name || student.email || `Học viên #${student.userId || index + 1}`} | ${learningMode} | ${status} | Điểm: ${score} | ${formatQuizReportNumber(student.percentage, "%")} | Nộp: ${formatQuizReportDateTime(student.submittedAt)}`;
    }),
    `Xem chi tiết: ${reportUrl}`,
  ].filter(Boolean).join("\n");

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] ${reportLabel} quiz: ${safeQuizTitle}${quiz.classTitle ? ` - ${quiz.classTitle}` : ""}`,
    htmlContent: createBaseEmailHtml({
      title: `${reportLabel} Quiz`,
      preheader: `${safeQuizTitle}: ${summary.submitted || 0}/${summary.rosterTotal || 0} học viên đã nộp`,
      bodyContent,
      showSecurityNote: false,
    }),
    textContent,
    auditContext: mergeAuditContext(
      {
        category: "quiz_close_report",
        eventType: reportKind === "final" ? "quiz.close_report_final" : "quiz.close_report",
        templateName: "sendQuizClosedReportEmail",
        triggerSource: "worker",
        recipientRole: recipientRole || "teacher",
        liveClassId: quiz.classId || null,
        classTitle: quiz.classTitle || null,
        classSessionId: quiz.sessionId || null,
        sessionTitle: quiz.sessionTitle || null,
        entityType: "quiz",
        entityId: quizId || quiz.id || null,
        entityTitle: safeQuizTitle,
        actionUrl: reportUrl,
        reasonLabel: reportKind === "final"
          ? "Báo cáo tổng kết Quiz (bản hoàn tất sau chấm tự luận)"
          : provisional
            ? "Báo cáo tổng kết Quiz tạm thời (còn tự luận chờ chấm)"
            : "Báo cáo tổng kết khi Quiz đóng",
      },
      paramAudit,
      auditContext,
    ),
  });
};

/**
 * 11. Gửi email kiểm tra từ trang Quản trị Báo cáo gửi mail
 */
export const sendAdminTestEmail = async (
  { email, username, note = "", actorUserId = null, auditContext: paramAudit },
  auditContext,
) => {
  const sentAtVn = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const safeNote = note ? escapeEmailHtml(note) : "";
  const dashboardUrl = `${getEffectiveFrontendUrl()}/admin/email-reports`;
  const bodyContent = `
    <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; padding: 12px 14px; margin: 0 0 18px 0; color: #1d4ed8; font-size: 13px; font-weight: 700;">
      EMAIL KIỂM TRA HỆ THỐNG GỬI MAIL — Không ảnh hưởng dữ liệu học viên hay lớp học.
    </div>
    <p style="font-size: 15px; margin-top: 0;">Xin chào <strong>${escapeEmailHtml(username || "Quản trị viên")}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.7;">
      Đây là email kiểm tra kết nối Brevo REST API v3 được gửi từ mục <strong>Báo cáo gửi mail</strong> lúc <strong>${escapeEmailHtml(sentAtVn)}</strong>.
    </p>
    ${safeNote ? `<div style="background-color: #f8fafc; border-left: 4px solid #2563eb; border-radius: 8px; padding: 12px 14px; margin: 16px 0; font-size: 13px; color: #334155;"><strong>Ghi chú:</strong> ${safeNote}</div>` : ""}
    <div style="text-align: center; margin: 24px 0;">
      <a href="${escapeEmailHtml(dashboardUrl)}" class="btn">Mở Báo Cáo Gửi Mail →</a>
    </div>
  `;

  return sendBrevoEmail({
    to: email,
    toName: username,
    subject: `[Moly Course] [KIỂM TRA] Xác nhận hệ thống gửi mail đang hoạt động`,
    htmlContent: createBaseEmailHtml({
      title: "Kiểm Tra Hệ Thống Gửi Mail",
      preheader: `Email kiểm tra hệ thống gửi lúc ${sentAtVn}`,
      bodyContent,
      showSecurityNote: false,
    }),
    textContent: `Email kiểm tra hệ thống gửi mail Moly Course lúc ${sentAtVn}.${note ? ` Ghi chú: ${note}` : ""}`,
    auditContext: mergeAuditContext(
      {
        category: "admin_test",
        eventType: "admin.test_email",
        templateName: "sendAdminTestEmail",
        triggerSource: "admin_test",
        recipientRole: "admin",
        entityType: "test",
        entityTitle: "Kiểm tra gửi mail Brevo",
        actionUrl: dashboardUrl,
        actorUserId,
        reasonLabel: "Admin gửi email kiểm tra kết nối Brevo",
        metadata: note ? { note } : {},
      },
      paramAudit,
      auditContext,
    ),
  });
};

export default {
  escapeEmailHtml,
  isDeliverableEmail,
  getEffectiveFrontendUrl,
  getSupportEmail,
  getBrevoHealthStatus,
  isRealDeliverySuccess,
  runWithConcurrency,
  sendBrevoEmail,
  sendSignupOtpEmail,
  sendWelcomeEmail,
  sendPasswordResetOtpEmail,
  sendPasswordChangedNotificationEmail,
  sendNotificationEmail,
  sendCourseEnrollmentEmail,
  sendClassEnrollmentApprovedEmail,
  sendHomeworkAssignedEmail,
  sendHomeworkDueReminderEmail,
  sendQuizClosedReportEmail,
  sendAdminTestEmail,
};
