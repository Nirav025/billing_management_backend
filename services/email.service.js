const nodemailer = require("nodemailer");
const AppError = require("../utils/appError");

let cachedTransporter = null;

const getTransporter = () => {
    const email = process.env.SMTP_EMAIL;
    const appPassword = process.env.SMTP_APP_PASSWORD;

    if (!email || !appPassword) {
        throw new AppError(
            500,
            "Email service is not configured. Please set SMTP_EMAIL and SMTP_APP_PASSWORD."
        );
    }

    if (!cachedTransporter) {
        cachedTransporter = nodemailer.createTransport({
            service: "gmail",
            auth: {
                user: email,
                pass: appPassword
            }
        });
    }

    return cachedTransporter;
};

const escapeHtml = (value) =>
    String(value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const wrapEmailLayout = ({ title, preheader, contentHtml }) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F9FAFB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <span style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F9FAFB;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFFFF;border:1px solid #E5E7EB;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#FFF7ED 0%,#FCE7D8 100%);padding:24px 28px;border-bottom:1px solid #EAD9CA;">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="width:34px;height:34px;background-color:#EA580C;border-radius:8px;text-align:center;vertical-align:middle;color:#FFFFFF;font-weight:800;font-size:18px;">L</td>
                  <td style="padding-left:10px;font-size:18px;font-weight:800;color:#292524;letter-spacing:-0.02em;">LedgerFlow</td>
                </tr>
              </table>
              <p style="margin:6px 0 0;font-size:12px;color:#78716C;">Billing Management System</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${contentHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#F9FAFB;border-top:1px solid #E5E7EB;font-size:12px;color:#6A707E;line-height:1.5;">
              If you did not request this email, you can safely ignore it. For security reasons, never share verification codes or reset links with anyone.
              <br /><br />
              &copy; ${new Date().getFullYear()} LedgerFlow Billing Management System
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

const sendOtpEmail = async ({ to, name, otp, expiresInMinutes = 5 }) => {
    const transporter = getTransporter();
    const safeName = escapeHtml(name || "User");
    const safeOtp = escapeHtml(otp);

    const html = wrapEmailLayout({
        title: "Verify your LedgerFlow account",
        preheader: `Your verification code is ${safeOtp}. It expires in ${expiresInMinutes} minutes.`,
        contentHtml: `
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827;">Verify your email address</h1>
          <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
            Hi ${safeName},<br />
            Welcome to LedgerFlow! Use the one-time verification code below to activate your account:
          </p>
          <div style="margin:24px 0;padding:18px;background-color:#FFF7ED;border:1px solid #FED7AA;border-radius:10px;text-align:center;">
            <span style="display:inline-block;font-family:'Courier New',monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#C2410C;">${safeOtp}</span>
          </div>
          <p style="margin:0 0 8px;font-size:13px;color:#4B5563;line-height:1.5;">
            This code will expire in <strong>${expiresInMinutes} minutes</strong>.
          </p>
          <p style="margin:0;font-size:13px;color:#6A707E;line-height:1.5;">
            Enter this code on the verification screen to complete your registration.
          </p>
        `
    });

    await transporter.sendMail({
        from: `"LedgerFlow" <${process.env.SMTP_EMAIL}>`,
        to,
        subject: `${safeOtp} is your LedgerFlow verification code`,
        text: `Hi ${name || "User"}, your LedgerFlow verification code is ${otp}. It expires in ${expiresInMinutes} minutes.`,
        html
    });
};

const sendPasswordResetEmail = async ({ to, name, resetUrl, expiresInMinutes = 15 }) => {
    const transporter = getTransporter();
    const safeName = escapeHtml(name || "User");
    const safeUrl = escapeHtml(resetUrl);

    const html = wrapEmailLayout({
        title: "Reset your LedgerFlow password",
        preheader: `Reset your password. This link expires in ${expiresInMinutes} minutes.`,
        contentHtml: `
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827;">Reset your password</h1>
          <p style="margin:0 0 18px;font-size:14px;color:#374151;line-height:1.6;">
            Hi ${safeName},<br />
            We received a request to reset the password for your LedgerFlow account. Click the button below to choose a new password:
          </p>
          <div style="margin:24px 0;text-align:center;">
            <a href="${safeUrl}" style="display:inline-block;padding:12px 26px;background-color:#EA580C;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;border-radius:8px;">
              Reset Password
            </a>
          </div>
          <p style="margin:0 0 12px;font-size:13px;color:#4B5563;line-height:1.5;">
            This link will expire in <strong>${expiresInMinutes} minutes</strong> and can only be used once.
          </p>
          <p style="margin:0 0 6px;font-size:12px;color:#6A707E;">If the button doesn't work, copy and paste this URL into your browser:</p>
          <p style="margin:0;font-size:12px;color:#005DA8;word-break:break-all;">${safeUrl}</p>
        `
    });

    await transporter.sendMail({
        from: `"LedgerFlow" <${process.env.SMTP_EMAIL}>`,
        to,
        subject: "Reset your LedgerFlow password",
        text: `Hi ${name || "User"}, reset your LedgerFlow password using this link (expires in ${expiresInMinutes} minutes): ${resetUrl}`,
        html
    });
};

module.exports = {
    sendOtpEmail,
    sendPasswordResetEmail
};
