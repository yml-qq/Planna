using System.Globalization;
using System.Net;

namespace Planna.Infrastructure.Identity;

internal static class VerificationEmailTemplate
{
    public const int ExpireMinutes = 10;

    public static (string Html, string Text, string DisplayName) Render(
        string? nickname, string email, string code)
    {
        var displayName = string.IsNullOrWhiteSpace(nickname)
            ? email.Split('@', 2)[0]
            : nickname.Trim();
        if (string.IsNullOrWhiteSpace(displayName))
            displayName = "用户";
        var html = HtmlTemplate
            .Replace("{昵称}", WebUtility.HtmlEncode(displayName))
            .Replace("{code}", WebUtility.HtmlEncode(code))
            .Replace("{expireMinutes}", ExpireMinutes.ToString(CultureInfo.InvariantCulture));
        var text = $"{displayName}，您的 Planna 验证码是 {code}，{ExpireMinutes} 分钟内有效。请勿向任何人透露。如非本人操作，请忽略此邮件。";
        return (html, text, displayName);
    }

    public const string HtmlTemplate = """
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
</head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Microsoft YaHei',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:30px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.05);">
          <!-- 顶部标题栏 -->
          <tr>
            <td style="background:#2563eb;padding:24px 40px;">
              <h1 style="margin:0;color:#ffffff;font-size:20px;font-weight:600;"><div style="width: 30px; height: 30px; float: left; text-align: center; line-height: 30px; margin-right: 10px; border-radius: 6px; background-color: #0097f3; margin-top: -3px;">&#10003;</div>Planna <span style="font-size: 14px; color: #fcfcfc">普拉清单</span></h1>
            </td>
          </tr>
          <!-- 正文 -->
          <tr>
            <td style="padding:36px 40px;">
              <p style="margin:0 0 16px;color:#333;font-size:15px;line-height:1.6;">
                您好，<strong>{昵称}</strong>:
              </p>
              <p style="margin:0 0 24px;color:#555;font-size:15px;line-height:1.6;">
                您正在进行邮箱验证，请在普拉清单中输入以下验证码：
              </p>
              <!-- 验证码大字 -->
              <div style="text-align:center;margin:24px 0;">
                <span style="display:inline-block;padding:14px 36px;background:#eff6ff;border:1px dashed #2563eb;border-radius:6px;font-size:32px;font-weight:700;letter-spacing:8px;color:#2563eb;">
                  {code}
                </span>
              </div>
              <p style="margin:0 0 8px;color:#555;font-size:14px;line-height:1.6;">
                验证码在 <strong style="color:#e11d48;">{expireMinutes} 分钟内有效</strong>，请勿向任何人透露。
              </p>
              <p style="margin:0 0 24px;color:#888;font-size:13px;line-height:1.6;">
                如非本人操作,请忽略此邮件,您的账号安全不会受到影响。
              </p>
              <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
              <p style="margin:0;color:#aaa;font-size:12px;line-height:1.6;">
                此邮件由 Planna 普拉清单自动发送，请勿直接回复。
              </p>
            </td>
          </tr>
          <!-- 底部 -->
          <tr>
            <td style="background:#fafafa;padding:20px 40px;text-align:center;">
              <p style="margin:0;color:#aaa;font-size:12px;">
                © Planna 普拉清单 · 保留所有权利
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
""";
}
