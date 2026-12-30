using System.Net;
using System.Text.Json.Serialization;

namespace Planna.Application.Identity;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EmailChallengeRequest(
    [property: JsonPropertyName("email")] string Email);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RegisterRequest(
    [property: JsonPropertyName("nickname")] string Nickname,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("password")] string Password,
    [property: JsonPropertyName("code")] string Code);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ResetPasswordRequest(
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("password")] string Password,
    [property: JsonPropertyName("code")] string Code);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ChangePasswordRequest(
    [property: JsonPropertyName("current_password")] string CurrentPassword,
    [property: JsonPropertyName("new_password")] string NewPassword);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RequestEmailChangeCodeRequest(
    [property: JsonPropertyName("new_email")] string NewEmail,
    [property: JsonPropertyName("current_password")] string CurrentPassword);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ChangeEmailRequest(
    [property: JsonPropertyName("new_email")] string NewEmail,
    [property: JsonPropertyName("current_password")] string CurrentPassword,
    [property: JsonPropertyName("code")] string Code);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record LoginRequest(
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("password")] string Password,
    [property: JsonPropertyName("device_name")] string DeviceName,
    [property: JsonPropertyName("platform")] string Platform);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CodeLoginRequest(
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("device_name")] string DeviceName,
    [property: JsonPropertyName("platform")] string Platform);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RefreshRequest(
    [property: JsonPropertyName("refresh_token")] string RefreshToken);

public sealed record AuthUserView(
    [property: JsonPropertyName("id")] Guid Id,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("nickname")] string Nickname);

public sealed record RegistrationResponse(
    [property: JsonPropertyName("user")] AuthUserView User);

public sealed record PasswordResetResponse(
    [property: JsonPropertyName("user")] AuthUserView User);

public sealed record ChangePasswordResponse(
    [property: JsonPropertyName("user")] AuthUserView User);

public sealed record ChangeEmailResponse(
    [property: JsonPropertyName("user")] AuthUserView User);

public sealed record AuthResponse(
    [property: JsonPropertyName("access_token")] string AccessToken,
    [property: JsonPropertyName("refresh_token")] string RefreshToken,
    [property: JsonPropertyName("expires_in")] int ExpiresIn,
    [property: JsonPropertyName("refresh_expires_at")] DateTimeOffset RefreshExpiresAt,
    [property: JsonPropertyName("user")] AuthUserView User);

public enum AuthStatus { Success, Accepted, Invalid, RateLimited }
public sealed record AuthResult(AuthStatus Status, AuthResponse? Tokens = null, int? RetryAfterSeconds = null);

public enum RegistrationStatus
{
    Success, InvalidInput, InvalidCode, EmailAlreadyRegistered, IdempotencyConflict, RateLimited
}
public sealed record RegistrationResult(
    RegistrationStatus Status, RegistrationResponse? Registration = null, int? RetryAfterSeconds = null);

public enum PasswordResetStatus
{
    Success, InvalidInput, InvalidCode, IdempotencyConflict, RateLimited
}
public sealed record PasswordResetResult(
    PasswordResetStatus Status, AuthUserView? User = null, int? RetryAfterSeconds = null);

public enum PasswordChangeStatus
{
    Success, InvalidInput, InvalidCurrentPassword, IdempotencyConflict, RateLimited
}
public sealed record PasswordChangeResult(
    PasswordChangeStatus Status, AuthUserView? User = null, int? RetryAfterSeconds = null);

public enum EmailChangeChallengeStatus
{
    Accepted, InvalidInput, InvalidCurrentPassword, EmailUnavailable, RateLimited
}
public sealed record EmailChangeChallengeResult(
    EmailChangeChallengeStatus Status, int? RetryAfterSeconds = null);

public enum EmailChangeStatus
{
    Success, InvalidInput, InvalidCurrentPassword, InvalidCode, EmailUnavailable,
    IdempotencyConflict, RateLimited
}
public sealed record EmailChangeResult(
    EmailChangeStatus Status, AuthUserView? User = null, int? RetryAfterSeconds = null);

public static class AuthEmailPurposes
{
    public const string LoginCode = "login_code";
    public const string Register = "register";
    public const string PasswordReset = "password_reset";
    public const string EmailChange = "email_change";
    public const string AccountDelete = "account_delete";
}

public interface IAuthService
{
    Task<AuthResult> LoginChallengeAsync(string email, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct);
    Task<AuthResult> RegisterChallengeAsync(string email, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct);
    Task<RegistrationResult> RegisterAsync(RegisterRequest request, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct);
    Task<AuthResult> PasswordResetChallengeAsync(string email, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct);
    Task<PasswordResetResult> ResetPasswordAsync(ResetPasswordRequest request, Guid requestKey,
        Guid deviceId, IPAddress? remoteAddress, CancellationToken ct);
    Task<PasswordChangeResult> ChangePasswordAsync(Guid ownerId, Guid sessionId,
        ChangePasswordRequest request, Guid requestKey, Guid deviceId, IPAddress? remoteAddress,
        CancellationToken ct);
    Task<EmailChangeChallengeResult> EmailChangeChallengeAsync(Guid ownerId, string newEmail,
        string currentPassword, Guid requestKey, Guid deviceId, IPAddress? remoteAddress,
        CancellationToken ct);
    Task<EmailChangeResult> ChangeEmailAsync(Guid ownerId, Guid sessionId,
        ChangeEmailRequest request, Guid requestKey, Guid deviceId, IPAddress? remoteAddress,
        CancellationToken ct);
    Task<AuthResult> LoginAsync(LoginRequest request, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct);
    Task<AuthResult> LoginWithCodeAsync(CodeLoginRequest request, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct);
    Task<AuthResult> RefreshAsync(string refreshToken, CancellationToken ct);
    Task<bool> SessionActiveAsync(Guid ownerId, Guid sessionId, CancellationToken ct);
}

public interface IPasswordHasher
{
    string Hash(string password);
    bool Verify(string password, string encodedHash);
    void VerifyDummy(string password);
}

public interface ILoginCodeSender
{
    Task SendAsync(string email, string? nickname, string code, string purpose, CancellationToken ct);
}

public interface IAccessTokenIssuer
{
    string Issue(Guid ownerId, Guid sessionId);
}
