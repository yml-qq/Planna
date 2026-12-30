using System.Text;
using Microsoft.Extensions.Logging;
using Planna.Application.Identity;

namespace Planna.Worker;

/// <summary>
/// Development-only fallback sender. Writes verification codes to the Worker log and a local
/// file instead of sending real email when SMTP is not configured.
/// </summary>
internal sealed class DevLoginCodeSender(
    ILogger<DevLoginCodeSender> logger,
    string? configuredFilePath = null) : ILoginCodeSender
{
    private static readonly SemaphoreSlim WriteGate = new(1, 1);

    public static string ResolveFilePath(string? configuredFilePath)
    {
        if (!string.IsNullOrWhiteSpace(configuredFilePath))
            return Path.GetFullPath(configuredFilePath);
        return Path.Combine(Path.GetTempPath(), "planna-dev-mail.log");
    }

    public async Task SendAsync(string email, string? nickname, string code, string purpose,
        CancellationToken ct)
    {
        var path = ResolveFilePath(configuredFilePath);
        var directory = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(directory))
            Directory.CreateDirectory(directory);
        var line = $"[{DateTimeOffset.UtcNow:O}] purpose={purpose} email={email} code={code}";
        await WriteGate.WaitAsync(ct);
        try
        {
            await File.AppendAllTextAsync(path, line + Environment.NewLine,
                new UTF8Encoding(encoderShouldEmitUTF8Identifier: false), ct);
        }
        finally
        {
            WriteGate.Release();
        }
        logger.LogWarning(
            "PLANNA_DEV_VERIFICATION_CODE purpose={Purpose} email={Email} code={Code} file={File} (development only; no real email sent)",
            purpose, email, code, path);
    }
}
