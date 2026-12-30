using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;
using Planna.Application.Identity;

namespace Planna.Infrastructure.Identity;

public sealed class SmtpLoginCodeSender(
    string host, int port, string username, string password, string from,
    bool useSsl = true) : ILoginCodeSender
{
    public async Task SendAsync(string email, string? nickname, string code, string purpose,
        CancellationToken ct)
    {
        var subject = purpose switch
        {
            AuthEmailPurposes.Register => "Planna 注册验证码",
            AuthEmailPurposes.PasswordReset => "Planna 重置密码验证码",
            AuthEmailPurposes.EmailChange => "Planna 修改邮箱验证码",
            AuthEmailPurposes.AccountDelete => "Planna 安全复核验证码",
            _ => "Planna 登录验证码"
        };
        var rendered = VerificationEmailTemplate.Render(nickname, email, code);
        var message = new MimeMessage();
        message.From.Add(new MailboxAddress("Planna", from));
        message.To.Add(new MailboxAddress(email, email));
        message.Subject = subject;
        var bodyBuilder = new BodyBuilder
        {
            TextBody = rendered.Text,
            HtmlBody = rendered.Html
        };
        message.Body = bodyBuilder.ToMessageBody();

        using var client = new SmtpClient();
        var socketOptions = useSsl
            ? SecureSocketOptions.SslOnConnect
            : SecureSocketOptions.StartTls;
        await client.ConnectAsync(host, port, socketOptions, ct);
        await client.AuthenticateAsync(username, password, ct);
        await client.SendAsync(message, ct);
        await client.DisconnectAsync(quit: true, ct);
    }
}
