using Planna.Application.Identity;

namespace Planna.Api.Identity;

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/auth").WithTags("Identity");
        group.MapPost("/register/challenges", RegisterChallenge).WithName("CreateRegistrationChallenge");
        group.MapPost("/register", Register).WithName("RegisterAccount");
        group.MapPost("/password/reset/challenges", PasswordResetChallenge).WithName("CreatePasswordResetChallenge");
        group.MapPost("/password/reset", ResetPassword).WithName("ResetPassword");
        group.MapPost("/password/change", ChangePassword).WithName("ChangePassword").RequireAuthorization();
        group.MapPost("/email/change/challenges", EmailChangeChallenge).WithName("CreateEmailChangeChallenge").RequireAuthorization();
        group.MapPost("/email/change", ChangeEmail).WithName("ChangeEmail").RequireAuthorization();
        group.MapPost("/login", Login).WithName("Login");
        group.MapPost("/login/code/challenges", LoginCodeChallenge).WithName("CreateLoginChallenge");
        group.MapPost("/login/code", LoginWithCode).WithName("LoginWithCode");
        group.MapPost("/refresh", Refresh).WithName("RefreshToken");
        return app;
    }

    private static Task<IResult> RegisterChallenge(
        HttpContext http, EmailChallengeRequest request, IAuthService auth,
        TimeProvider clock, CancellationToken ct) =>
        Challenge(http, request.Email, 1, auth, clock, ct);

    private static Task<IResult> PasswordResetChallenge(
        HttpContext http, EmailChallengeRequest request, IAuthService auth,
        TimeProvider clock, CancellationToken ct) =>
        Challenge(http, request.Email, 2, auth, clock, ct);

    private static Task<IResult> LoginCodeChallenge(
        HttpContext http, EmailChallengeRequest request, IAuthService auth,
        TimeProvider clock, CancellationToken ct) =>
        Challenge(http, request.Email, 0, auth, clock, ct);

    private static async Task<IResult> Challenge(
        HttpContext http, string email, int kind, IAuthService auth,
        TimeProvider clock, CancellationToken ct)
    {
        if (!Guid.TryParse(http.Request.Headers["Idempotency-Key"], out var key) || key == Guid.Empty)
            return Error(http, 400, "INVALID_IDEMPOTENCY_KEY");
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = kind switch
        {
            1 => await auth.RegisterChallengeAsync(email, key, deviceId, http.Connection.RemoteIpAddress, ct),
            2 => await auth.PasswordResetChallengeAsync(email, key, deviceId, http.Connection.RemoteIpAddress, ct),
            _ => await auth.LoginChallengeAsync(email, key, deviceId, http.Connection.RemoteIpAddress, ct)
        };
        if (result.Status == AuthStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            AuthStatus.Accepted => TypedResults.Accepted((string?)null, new
            {
                expires_at = clock.GetUtcNow().AddMinutes(10)
            }),
            AuthStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            _ => Error(http, 422, "INVALID_EMAIL")
        };
    }

    private static async Task<IResult> Register(
        HttpContext http, RegisterRequest request, IAuthService auth, CancellationToken ct)
    {
        if (!Guid.TryParse(http.Request.Headers["Idempotency-Key"], out var key) || key == Guid.Empty)
            return Error(http, 400, "INVALID_IDEMPOTENCY_KEY");
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = await auth.RegisterAsync(request, key, deviceId,
            http.Connection.RemoteIpAddress, ct);
        if (result.Status == RegistrationStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            RegistrationStatus.Success => TypedResults.Json(result.Registration!, statusCode: 201),
            RegistrationStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            RegistrationStatus.EmailAlreadyRegistered => Error(http, 409, "EMAIL_ALREADY_REGISTERED"),
            RegistrationStatus.IdempotencyConflict => Error(http, 409, "IDEMPOTENCY_KEY_REUSED"),
            RegistrationStatus.InvalidCode => Error(http, 401, "INVALID_CODE"),
            _ => Error(http, 422, "INVALID_REGISTRATION")
        };
    }

    private static async Task<IResult> ResetPassword(
        HttpContext http, ResetPasswordRequest request, IAuthService auth, CancellationToken ct)
    {
        if (!Guid.TryParse(http.Request.Headers["Idempotency-Key"], out var key) || key == Guid.Empty)
            return Error(http, 400, "INVALID_IDEMPOTENCY_KEY");
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = await auth.ResetPasswordAsync(request, key, deviceId,
            http.Connection.RemoteIpAddress, ct);
        if (result.Status == PasswordResetStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            PasswordResetStatus.Success => TypedResults.Ok(new PasswordResetResponse(result.User!)),
            PasswordResetStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            PasswordResetStatus.IdempotencyConflict => Error(http, 409, "IDEMPOTENCY_KEY_REUSED"),
            PasswordResetStatus.InvalidCode => Error(http, 401, "INVALID_CODE"),
            _ => Error(http, 422, "INVALID_PASSWORD_RESET")
        };
    }

    private static async Task<IResult> ChangePassword(
        HttpContext http, ChangePasswordRequest request, IAuthService auth, CancellationToken ct)
    {
        if (!Guid.TryParse(http.User.FindFirst("sub")?.Value, out var owner) || owner == Guid.Empty ||
            !Guid.TryParse(http.User.FindFirst("sid")?.Value, out var sessionId) || sessionId == Guid.Empty)
            return Error(http, 401, "UNAUTHORIZED");
        if (!Guid.TryParse(http.Request.Headers["Idempotency-Key"], out var key) || key == Guid.Empty)
            return Error(http, 400, "INVALID_IDEMPOTENCY_KEY");
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = await auth.ChangePasswordAsync(owner, sessionId, request, key, deviceId,
            http.Connection.RemoteIpAddress, ct);
        if (result.Status == PasswordChangeStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            PasswordChangeStatus.Success => TypedResults.Ok(new ChangePasswordResponse(result.User!)),
            PasswordChangeStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            PasswordChangeStatus.IdempotencyConflict => Error(http, 409, "IDEMPOTENCY_KEY_REUSED"),
            PasswordChangeStatus.InvalidCurrentPassword => Error(http, 401, "INVALID_CURRENT_PASSWORD"),
            _ => Error(http, 422, "INVALID_PASSWORD_CHANGE")
        };
    }

    private static async Task<IResult> EmailChangeChallenge(
        HttpContext http, RequestEmailChangeCodeRequest request, IAuthService auth,
        TimeProvider clock, CancellationToken ct)
    {
        if (!Guid.TryParse(http.User.FindFirst("sub")?.Value, out var owner) || owner == Guid.Empty)
            return Error(http, 401, "UNAUTHORIZED");
        if (!Guid.TryParse(http.Request.Headers["Idempotency-Key"], out var key) || key == Guid.Empty)
            return Error(http, 400, "INVALID_IDEMPOTENCY_KEY");
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = await auth.EmailChangeChallengeAsync(owner, request.NewEmail,
            request.CurrentPassword, key, deviceId, http.Connection.RemoteIpAddress, ct);
        if (result.Status == EmailChangeChallengeStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            EmailChangeChallengeStatus.Accepted => TypedResults.Accepted((string?)null, new
            {
                expires_at = clock.GetUtcNow().AddMinutes(10)
            }),
            EmailChangeChallengeStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            EmailChangeChallengeStatus.InvalidCurrentPassword => Error(http, 401, "INVALID_CURRENT_PASSWORD"),
            EmailChangeChallengeStatus.EmailUnavailable => Error(http, 409, "EMAIL_UNAVAILABLE"),
            _ => Error(http, 422, "INVALID_EMAIL_CHANGE")
        };
    }

    private static async Task<IResult> ChangeEmail(
        HttpContext http, ChangeEmailRequest request, IAuthService auth, CancellationToken ct)
    {
        if (!Guid.TryParse(http.User.FindFirst("sub")?.Value, out var owner) || owner == Guid.Empty ||
            !Guid.TryParse(http.User.FindFirst("sid")?.Value, out var sessionId) || sessionId == Guid.Empty)
            return Error(http, 401, "UNAUTHORIZED");
        if (!Guid.TryParse(http.Request.Headers["Idempotency-Key"], out var key) || key == Guid.Empty)
            return Error(http, 400, "INVALID_IDEMPOTENCY_KEY");
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = await auth.ChangeEmailAsync(owner, sessionId, request, key, deviceId,
            http.Connection.RemoteIpAddress, ct);
        if (result.Status == EmailChangeStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            EmailChangeStatus.Success => TypedResults.Ok(new ChangeEmailResponse(result.User!)),
            EmailChangeStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            EmailChangeStatus.IdempotencyConflict => Error(http, 409, "IDEMPOTENCY_KEY_REUSED"),
            EmailChangeStatus.InvalidCurrentPassword => Error(http, 401, "INVALID_CURRENT_PASSWORD"),
            EmailChangeStatus.InvalidCode => Error(http, 401, "INVALID_CODE"),
            EmailChangeStatus.EmailUnavailable => Error(http, 409, "EMAIL_UNAVAILABLE"),
            _ => Error(http, 422, "INVALID_EMAIL_CHANGE")
        };
    }

    private static async Task<IResult> Login(
        HttpContext http, LoginRequest request, IAuthService auth, CancellationToken ct)
    {
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = await auth.LoginAsync(request, deviceId, http.Connection.RemoteIpAddress, ct);
        if (result.Status == AuthStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            AuthStatus.Success => TypedResults.Ok(result.Tokens),
            AuthStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            _ => Error(http, 401, "INVALID_CREDENTIALS")
        };
    }

    private static async Task<IResult> LoginWithCode(
        HttpContext http, CodeLoginRequest request, IAuthService auth, CancellationToken ct)
    {
        if (!Guid.TryParse(http.Request.Headers["X-Device-Id"], out var deviceId) || deviceId == Guid.Empty)
            return Error(http, 400, "INVALID_DEVICE_ID");
        var result = await auth.LoginWithCodeAsync(request, deviceId, http.Connection.RemoteIpAddress, ct);
        if (result.Status == AuthStatus.RateLimited && result.RetryAfterSeconds is { } seconds)
            http.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return result.Status switch
        {
            AuthStatus.Success => TypedResults.Ok(result.Tokens),
            AuthStatus.RateLimited => Error(http, 429, "RATE_LIMITED"),
            _ => Error(http, 401, "INVALID_CODE")
        };
    }

    private static async Task<IResult> Refresh(
        HttpContext http, RefreshRequest request, IAuthService auth, CancellationToken ct)
    {
        var result = await auth.RefreshAsync(request.RefreshToken, ct);
        return result.Status == AuthStatus.Success
            ? TypedResults.Ok(result.Tokens)
            : Error(http, 401, "INVALID_REFRESH_TOKEN");
    }

    private static IResult Error(HttpContext http, int status, string code) =>
        TypedResults.Json(new
        {
            request_id = http.TraceIdentifier,
            error = new { code, message = code, retryable = status is 429 or 503 }
        }, statusCode: status);
}