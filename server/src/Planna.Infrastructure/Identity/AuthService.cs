using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Planna.Application.Identity;
using Planna.Infrastructure.Persistence;

namespace Planna.Infrastructure.Identity;

public sealed class AuthService(
    AuthContext db, LoginCodeCipher cipher, IAccessTokenIssuer issuer, IPasswordHasher passwordHasher,
    TimeProvider clock, string codePepper) : IAuthService
{
    private const int AccessSeconds = 43_200;
    private const int RefreshLifetimeDays = 30;
    private const int ChallengeWindowMinutes = 15;
    private const int LoginFailureWindowMinutes = 15;
    private const int MaxChallengeAttempts = 5;
    private const int MaxLoginEmailFailures = 5;
    private const int MaxLoginDeviceFailures = 10;
    private const int MaxLoginIpFailures = 40;
    private const int MaxRegisterEmailFailures = 5;
    private const int MaxRegisterDeviceFailures = 10;
    private const int MaxRegisterIpFailures = 40;
    private const int MaxResetEmailFailures = 5;
    private const int MaxResetDeviceFailures = 10;
    private const int MaxResetIpFailures = 40;
    private const int MaxChangeEmailFailures = 5;
    private const int MaxChangeDeviceFailures = 10;
    private const int MaxChangeIpFailures = 40;
    private const int MaxEmailChangeEmailFailures = 5;
    private const int MaxEmailChangeDeviceFailures = 10;
    private const int MaxEmailChangeIpFailures = 40;
    private readonly byte[] rateKey = Encoding.UTF8.GetBytes(codePepper);

    public Task<AuthResult> LoginChallengeAsync(string email, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct) =>
        ChallengeAsync(email, requestKey, deviceId, remoteAddress, AuthEmailPurposes.LoginCode, false, ct);

    public Task<AuthResult> RegisterChallengeAsync(string email, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct) =>
        ChallengeAsync(email, requestKey, deviceId, remoteAddress, AuthEmailPurposes.Register, false, ct);

    public Task<AuthResult> PasswordResetChallengeAsync(string email, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct) =>
        ChallengeAsync(email, requestKey, deviceId, remoteAddress, AuthEmailPurposes.PasswordReset, true, ct);

    private async Task<AuthResult> ChallengeAsync(string? email, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, string purpose, bool onlyForActiveAccount, CancellationToken ct)
    {
        var normalized = Normalize(email);
        if (normalized is null || requestKey == Guid.Empty || deviceId == Guid.Empty)
            return new(AuthStatus.Invalid);
        var ipHash = RateHash("ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("device", deviceId.ToString("N"));
        var now = clock.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(normalized, ct);
        var existing = await db.Challenges.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Email == normalized && x.RequestKey == requestKey, ct);
        if (existing is not null)
            return existing.Purpose == purpose ? new(AuthStatus.Accepted) : new(AuthStatus.Invalid);

        var since = now.AddMinutes(-ChallengeWindowMinutes);
        var emailWindow = db.Challenges.Where(x => x.Email == normalized && x.CreatedAt > since);
        if (await emailWindow.CountAsync(ct) >= 3)
            return RateLimited(await emailWindow.MinAsync(x => x.CreatedAt, ct), now);

        // The locks serialize the limits across all API instances before counting or inserting.
        await LockAsync("auth-ip:" + ipHash, ct);
        var ipWindow = db.Challenges.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipWindow.CountAsync(ct) >= 20)
            return RateLimited(await ipWindow.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-device:" + deviceHash, ct);
        var deviceWindow = db.Challenges.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceWindow.CountAsync(ct) >= 5)
            return RateLimited(await deviceWindow.MinAsync(x => x.CreatedAt, ct), now);

        var code = RandomNumberGenerator.GetInt32(100000, 1000000).ToString("D6");
        var challenge = new LoginChallengeRow
        {
            Id = Guid.NewGuid(),
            Email = normalized,
            Purpose = purpose,
            RequestKey = requestKey,
            CodeHash = CodeHash(purpose, normalized, code),
            ExpiresAt = now.AddMinutes(10),
            CreatedAt = now,
            IpHash = ipHash,
            DeviceHash = deviceHash
        };
        db.Challenges.Add(challenge);
        var deliver = !onlyForActiveAccount || await db.Users.AnyAsync(
            x => x.Email.ToLower() == normalized && x.DeletedAt == null, ct);
        if (deliver)
        {
            var encrypted = cipher.Encrypt(challenge.Id, normalized, code);
            db.EmailOutbox.Add(new LoginEmailOutboxRow
            {
                ChallengeId = challenge.Id,
                Ciphertext = encrypted.Ciphertext,
                Nonce = encrypted.Nonce,
                Tag = encrypted.Tag,
                NextAttemptAt = now,
                CreatedAt = now
            });
        }
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(AuthStatus.Accepted);
    }

    public async Task<RegistrationResult> RegisterAsync(RegisterRequest request, Guid requestKey,
        Guid deviceId, IPAddress? remoteAddress, CancellationToken ct)
    {
        var email = Normalize(request.Email);
        var nickname = NormalizeNickname(request.Nickname);
        if (requestKey == Guid.Empty || deviceId == Guid.Empty || email is null || nickname is null ||
            !IsValidNewPassword(request.Password) || !IsSixDigitCode(request.Code))
            return new(RegistrationStatus.InvalidInput);

        var now = clock.GetUtcNow();
        var requestHash = RegistrationHash(email, nickname, request.Password, request.Code);
        var ipHash = RateHash("register-ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("register-device", deviceId.ToString("N"));
        var emailHash = RateHash("register-email", email);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockAsync("register-key:" + requestKey.ToString("N"), ct);

        var prior = await db.RegistrationResults.AsNoTracking()
            .FirstOrDefaultAsync(x => x.RequestKey == requestKey, ct);
        if (prior is not null)
        {
            if (!FixedTimeEquals(prior.RequestHash, requestHash))
                return new(RegistrationStatus.IdempotencyConflict);
            var priorUser = await db.Users.AsNoTracking()
                .FirstOrDefaultAsync(x => x.Id == prior.UserId && x.DeletedAt == null, ct);
            return priorUser is null
                ? new(RegistrationStatus.InvalidCode)
                : new(RegistrationStatus.Success,
                    new RegistrationResponse(new AuthUserView(priorUser.Id, priorUser.Email, priorUser.Nickname)));
        }

        await LockAsync("register:" + email, ct);
        var since = now.AddMinutes(-LoginFailureWindowMinutes);
        var emailFailures = db.LoginFailures.Where(x => x.EmailHash == emailHash && x.CreatedAt > since);
        if (await emailFailures.CountAsync(ct) >= MaxRegisterEmailFailures)
            return RegistrationRateLimited(await emailFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-register-ip:" + ipHash, ct);
        var ipFailures = db.LoginFailures.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipFailures.CountAsync(ct) >= MaxRegisterIpFailures)
            return RegistrationRateLimited(await ipFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-register-device:" + deviceHash, ct);
        var deviceFailures = db.LoginFailures.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceFailures.CountAsync(ct) >= MaxRegisterDeviceFailures)
            return RegistrationRateLimited(await deviceFailures.MinAsync(x => x.CreatedAt, ct), now);

        var challenge = await db.Challenges
            .Where(x => x.Email == email && x.Purpose == AuthEmailPurposes.Register)
            .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).FirstOrDefaultAsync(ct);
        if (challenge is null) return await RecordRegistrationFailure(emailHash, ipHash, deviceHash, now, ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE auth_login_challenges SET attempts=attempts WHERE id={challenge.Id}", ct);
        await db.Entry(challenge).ReloadAsync(ct);
        if (challenge.ConsumedAt is not null || challenge.ExpiresAt <= now ||
            challenge.Attempts >= MaxChallengeAttempts)
            return await RecordRegistrationFailure(emailHash, ipHash, deviceHash, now, ct);
        var expected = CodeHash(AuthEmailPurposes.Register, email, request.Code);
        if (!FixedTimeEqualsHex(challenge.CodeHash, expected))
        {
            challenge.Attempts++;
            return await RecordRegistrationFailure(emailHash, ipHash, deviceHash, now, ct);
        }

        var existingUser = await db.Users.AnyAsync(x => x.Email.ToLower() == email && x.DeletedAt == null, ct);
        if (existingUser) return new(RegistrationStatus.EmailAlreadyRegistered);

        var user = new AuthUserRow
        {
            Id = Guid.NewGuid(),
            Email = email,
            Nickname = nickname,
            PasswordHash = passwordHasher.Hash(request.Password),
            EmailVerifiedAt = now
        };
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO owner_sync_clocks(owner_id) VALUES ({user.Id})", ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"INSERT INTO task_lists(id,owner_id,name,kind) VALUES ({Guid.NewGuid()},{user.Id},'Inbox','inbox')", ct);
        challenge.ConsumedAt = now;
        db.RegistrationResults.Add(new RegistrationResultRow
        {
            RequestKey = requestKey,
            RequestHash = requestHash,
            UserId = user.Id,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(RegistrationStatus.Success,
            new RegistrationResponse(new AuthUserView(user.Id, user.Email, user.Nickname)));
    }

    public async Task<PasswordResetResult> ResetPasswordAsync(ResetPasswordRequest request,
        Guid requestKey, Guid deviceId, IPAddress? remoteAddress, CancellationToken ct)
    {
        var email = Normalize(request.Email);
        if (requestKey == Guid.Empty || deviceId == Guid.Empty || email is null ||
            !IsValidNewPassword(request.Password) || !IsSixDigitCode(request.Code))
            return new(PasswordResetStatus.InvalidInput);

        var now = clock.GetUtcNow();
        var requestHash = PasswordResetHash(email, request.Password, request.Code);
        var ipHash = RateHash("password-reset-ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("password-reset-device", deviceId.ToString("N"));
        var emailHash = RateHash("password-reset-email", email);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockAsync("password-reset-key:" + requestKey.ToString("N"), ct);

        var prior = await db.PasswordResetResults.AsNoTracking()
            .FirstOrDefaultAsync(x => x.RequestKey == requestKey, ct);
        if (prior is not null)
        {
            if (!FixedTimeEquals(prior.RequestHash, requestHash))
                return new(PasswordResetStatus.IdempotencyConflict);
            var priorUser = await db.Users.AsNoTracking()
                .FirstOrDefaultAsync(x => x.Id == prior.UserId && x.DeletedAt == null, ct);
            return priorUser is null
                ? new(PasswordResetStatus.InvalidCode)
                : new(PasswordResetStatus.Success,
                    new AuthUserView(priorUser.Id, priorUser.Email, priorUser.Nickname));
        }

        await LockAsync("password-reset:" + email, ct);
        var since = now.AddMinutes(-LoginFailureWindowMinutes);
        var emailFailures = db.LoginFailures.Where(x => x.EmailHash == emailHash && x.CreatedAt > since);
        if (await emailFailures.CountAsync(ct) >= MaxResetEmailFailures)
            return PasswordResetRateLimited(await emailFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-password-reset-ip:" + ipHash, ct);
        var ipFailures = db.LoginFailures.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipFailures.CountAsync(ct) >= MaxResetIpFailures)
            return PasswordResetRateLimited(await ipFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-password-reset-device:" + deviceHash, ct);
        var deviceFailures = db.LoginFailures.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceFailures.CountAsync(ct) >= MaxResetDeviceFailures)
            return PasswordResetRateLimited(await deviceFailures.MinAsync(x => x.CreatedAt, ct), now);

        var challenge = await db.Challenges
            .Where(x => x.Email == email && x.Purpose == AuthEmailPurposes.PasswordReset)
            .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).FirstOrDefaultAsync(ct);
        if (challenge is null)
            return await RecordPasswordResetFailure(emailHash, ipHash, deviceHash, now, ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE auth_login_challenges SET attempts=attempts WHERE id={challenge.Id}", ct);
        await db.Entry(challenge).ReloadAsync(ct);
        if (challenge.ConsumedAt is not null || challenge.ExpiresAt <= now ||
            challenge.Attempts >= MaxChallengeAttempts)
            return await RecordPasswordResetFailure(emailHash, ipHash, deviceHash, now, ct);
        var expected = CodeHash(AuthEmailPurposes.PasswordReset, email, request.Code);
        if (!FixedTimeEqualsHex(challenge.CodeHash, expected))
        {
            challenge.Attempts++;
            return await RecordPasswordResetFailure(emailHash, ipHash, deviceHash, now, ct);
        }

        var user = await db.Users
            .FirstOrDefaultAsync(x => x.Email.ToLower() == email && x.DeletedAt == null, ct);
        if (user is null)
            return await RecordPasswordResetFailure(emailHash, ipHash, deviceHash, now, ct);
        user.PasswordHash = passwordHasher.Hash(request.Password);
        user.EmailVerifiedAt ??= now;
        challenge.ConsumedAt = now;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE device_sessions SET revoked_at={now}, version=version+1
            WHERE user_id={user.Id} AND revoked_at IS NULL
            """, ct);
        db.PasswordResetResults.Add(new PasswordResetResultRow
        {
            RequestKey = requestKey,
            RequestHash = requestHash,
            UserId = user.Id,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(PasswordResetStatus.Success,
            new AuthUserView(user.Id, user.Email, user.Nickname));
    }

    public async Task<PasswordChangeResult> ChangePasswordAsync(Guid ownerId, Guid sessionId,
        ChangePasswordRequest request, Guid requestKey, Guid deviceId, IPAddress? remoteAddress,
        CancellationToken ct)
    {
        if (requestKey == Guid.Empty || deviceId == Guid.Empty || !IsValidNewPassword(request.NewPassword) ||
            !IsValidLoginPassword(request.CurrentPassword))
            return new(PasswordChangeStatus.InvalidInput);
        var ipHash = RateHash("password-change-ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("password-change-device", deviceId.ToString("N"));
        var now = clock.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockAsync("password-change-key:" + requestKey.ToString("N"), ct);
        var hash = PasswordChangeHash(ownerId, request.CurrentPassword, request.NewPassword);
        var prior = await db.PasswordChangeResults.AsNoTracking()
            .FirstOrDefaultAsync(x => x.RequestKey == requestKey, ct);
        if (prior is not null)
        {
            if (prior.UserId != ownerId || !FixedTimeEquals(prior.RequestHash, hash))
                return new(PasswordChangeStatus.IdempotencyConflict);
            var priorUser = await db.Users.AsNoTracking()
                .FirstOrDefaultAsync(x => x.Id == ownerId && x.DeletedAt == null, ct);
            return priorUser is null
                ? new(PasswordChangeStatus.InvalidCurrentPassword)
                : new(PasswordChangeStatus.Success,
                    new AuthUserView(priorUser.Id, priorUser.Email, priorUser.Nickname));
        }

        await LockAsync("password-change:" + ownerId.ToString("N"), ct);
        var user = await db.Users
            .FirstOrDefaultAsync(x => x.Id == ownerId && x.DeletedAt == null, ct);
        var session = await db.Sessions.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Id == sessionId && x.UserId == ownerId && x.RevokedAt == null, ct);
        if (user is null || session is null)
            return new(PasswordChangeStatus.InvalidCurrentPassword);
        var emailHash = RateHash("password-change-email", user.Email.ToLowerInvariant());
        var since = now.AddMinutes(-LoginFailureWindowMinutes);
        var emailFailures = db.LoginFailures.Where(x => x.EmailHash == emailHash && x.CreatedAt > since);
        if (await emailFailures.CountAsync(ct) >= MaxChangeEmailFailures)
            return PasswordChangeRateLimited(await emailFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-password-change-ip:" + ipHash, ct);
        var ipFailures = db.LoginFailures.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipFailures.CountAsync(ct) >= MaxChangeIpFailures)
            return PasswordChangeRateLimited(await ipFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-password-change-device:" + deviceHash, ct);
        var deviceFailures = db.LoginFailures.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceFailures.CountAsync(ct) >= MaxChangeDeviceFailures)
            return PasswordChangeRateLimited(await deviceFailures.MinAsync(x => x.CreatedAt, ct), now);

        if (user.PasswordHash is null || !passwordHasher.Verify(request.CurrentPassword, user.PasswordHash))
            return await RecordPasswordChangeFailure(emailHash, ipHash, deviceHash, now, ct);
        user.PasswordHash = passwordHasher.Hash(request.NewPassword);
        user.EmailVerifiedAt ??= now;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE device_sessions SET revoked_at={now}, version=version+1
            WHERE user_id={user.Id} AND id<>{sessionId} AND revoked_at IS NULL
            """, ct);
        db.PasswordChangeResults.Add(new PasswordChangeResultRow
        {
            RequestKey = requestKey,
            RequestHash = hash,
            UserId = user.Id,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE users SET updated_at={now} WHERE id={user.Id}", ct);
        await transaction.CommitAsync(ct);
        return new(PasswordChangeStatus.Success,
            new AuthUserView(user.Id, user.Email, user.Nickname));
    }

    public async Task<EmailChangeChallengeResult> EmailChangeChallengeAsync(Guid ownerId,
        string newEmail, string currentPassword, Guid requestKey, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct)
    {
        var email = Normalize(newEmail);
        if (ownerId == Guid.Empty || requestKey == Guid.Empty || deviceId == Guid.Empty ||
            email is null || !IsValidLoginPassword(currentPassword))
            return new(EmailChangeChallengeStatus.InvalidInput);
        var ipHash = RateHash("email-change-ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("email-change-device", deviceId.ToString("N"));
        var now = clock.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockAsync("email-change-challenge-key:" + ownerId.ToString("N") + ":" +
            requestKey.ToString("N"), ct);
        var existing = await db.Challenges.AsNoTracking()
            .FirstOrDefaultAsync(x => x.UserId == ownerId && x.RequestKey == requestKey, ct);
        if (existing is not null)
            return existing.Purpose == AuthEmailPurposes.EmailChange && existing.Email == email
                ? new(EmailChangeChallengeStatus.Accepted)
                : new(EmailChangeChallengeStatus.InvalidInput);

        await LockAsync("email-change:" + ownerId.ToString("N"), ct);
        var user = await db.Users.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Id == ownerId && x.DeletedAt == null, ct);
        if (user is null) return new(EmailChangeChallengeStatus.InvalidCurrentPassword);
        var emailHash = RateHash("email-change-email", user.Email.ToLowerInvariant());
        var since = now.AddMinutes(-LoginFailureWindowMinutes);
        var emailFailures = db.LoginFailures.Where(x => x.EmailHash == emailHash && x.CreatedAt > since);
        if (await emailFailures.CountAsync(ct) >= MaxEmailChangeEmailFailures)
            return EmailChangeChallengeRateLimited(await emailFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-email-change-ip:" + ipHash, ct);
        var ipFailures = db.LoginFailures.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipFailures.CountAsync(ct) >= MaxEmailChangeIpFailures)
            return EmailChangeChallengeRateLimited(await ipFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-email-change-device:" + deviceHash, ct);
        var deviceFailures = db.LoginFailures.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceFailures.CountAsync(ct) >= MaxEmailChangeDeviceFailures)
            return EmailChangeChallengeRateLimited(await deviceFailures.MinAsync(x => x.CreatedAt, ct), now);
        if (user.PasswordHash is null || !passwordHasher.Verify(currentPassword, user.PasswordHash))
            return await RecordEmailChangeChallengeFailure(emailHash, ipHash, deviceHash, now, ct);
        if (string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase))
            return new(EmailChangeChallengeStatus.InvalidInput);
        if (await db.Users.AnyAsync(x => x.Email.ToLower() == email && x.Id != ownerId &&
                x.DeletedAt == null, ct))
            return new(EmailChangeChallengeStatus.EmailUnavailable);

        await LockAsync("auth-challenge:" + email, ct);
        var emailWindow = db.Challenges.Where(x => x.Email == email && x.CreatedAt > since);
        if (await emailWindow.CountAsync(ct) >= 3)
            return EmailChangeChallengeRateLimited(await emailWindow.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-ip:" + ipHash, ct);
        var ipWindow = db.Challenges.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipWindow.CountAsync(ct) >= 20)
            return EmailChangeChallengeRateLimited(await ipWindow.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-device:" + deviceHash, ct);
        var deviceWindow = db.Challenges.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceWindow.CountAsync(ct) >= 5)
            return EmailChangeChallengeRateLimited(await deviceWindow.MinAsync(x => x.CreatedAt, ct), now);

        var code = RandomNumberGenerator.GetInt32(100000, 1000000).ToString("D6");
        var challenge = new LoginChallengeRow
        {
            Id = Guid.NewGuid(),
            Email = email,
            Purpose = AuthEmailPurposes.EmailChange,
            UserId = ownerId,
            RequestKey = requestKey,
            CodeHash = CodeHash(AuthEmailPurposes.EmailChange, email, code),
            ExpiresAt = now.AddMinutes(10),
            CreatedAt = now,
            IpHash = ipHash,
            DeviceHash = deviceHash
        };
        var encrypted = cipher.Encrypt(challenge.Id, email, code);
        db.Challenges.Add(challenge);
        db.EmailOutbox.Add(new LoginEmailOutboxRow
        {
            ChallengeId = challenge.Id,
            Ciphertext = encrypted.Ciphertext,
            Nonce = encrypted.Nonce,
            Tag = encrypted.Tag,
            NextAttemptAt = now,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(EmailChangeChallengeStatus.Accepted);
    }

    public async Task<EmailChangeResult> ChangeEmailAsync(Guid ownerId, Guid sessionId,
        ChangeEmailRequest request, Guid requestKey, Guid deviceId, IPAddress? remoteAddress,
        CancellationToken ct)
    {
        var newEmail = Normalize(request.NewEmail);
        if (ownerId == Guid.Empty || sessionId == Guid.Empty || requestKey == Guid.Empty ||
            deviceId == Guid.Empty || newEmail is null || !IsValidLoginPassword(request.CurrentPassword) ||
            !IsSixDigitCode(request.Code))
            return new(EmailChangeStatus.InvalidInput);
        var now = clock.GetUtcNow();
        var requestHash = EmailChangeHash(ownerId, newEmail, request.CurrentPassword, request.Code);
        var ipHash = RateHash("email-change-ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("email-change-device", deviceId.ToString("N"));
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockAsync("email-change-key:" + requestKey.ToString("N"), ct);
        var prior = await db.EmailChangeResults.AsNoTracking()
            .FirstOrDefaultAsync(x => x.RequestKey == requestKey, ct);
        if (prior is not null)
        {
            if (prior.UserId != ownerId || !FixedTimeEquals(prior.RequestHash, requestHash))
                return new(EmailChangeStatus.IdempotencyConflict);
            var priorUser = await db.Users.AsNoTracking()
                .FirstOrDefaultAsync(x => x.Id == ownerId && x.DeletedAt == null, ct);
            return priorUser is null
                ? new(EmailChangeStatus.InvalidCurrentPassword)
                : new(EmailChangeStatus.Success,
                    new AuthUserView(priorUser.Id, priorUser.Email, priorUser.Nickname));
        }

        await LockAsync("email-change:" + ownerId.ToString("N"), ct);
        var user = await db.Users
            .FirstOrDefaultAsync(x => x.Id == ownerId && x.DeletedAt == null, ct);
        var session = await db.Sessions.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Id == sessionId && x.UserId == ownerId && x.RevokedAt == null, ct);
        if (user is null || session is null)
            return new(EmailChangeStatus.InvalidCurrentPassword);
        var emailHash = RateHash("email-change-email", user.Email.ToLowerInvariant());
        var since = now.AddMinutes(-LoginFailureWindowMinutes);
        var emailFailures = db.LoginFailures.Where(x => x.EmailHash == emailHash && x.CreatedAt > since);
        if (await emailFailures.CountAsync(ct) >= MaxEmailChangeEmailFailures)
            return EmailChangeRateLimited(await emailFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-email-change-ip:" + ipHash, ct);
        var ipFailures = db.LoginFailures.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipFailures.CountAsync(ct) >= MaxEmailChangeIpFailures)
            return EmailChangeRateLimited(await ipFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-email-change-device:" + deviceHash, ct);
        var deviceFailures = db.LoginFailures.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceFailures.CountAsync(ct) >= MaxEmailChangeDeviceFailures)
            return EmailChangeRateLimited(await deviceFailures.MinAsync(x => x.CreatedAt, ct), now);

        if (user.PasswordHash is null || !passwordHasher.Verify(request.CurrentPassword, user.PasswordHash))
            return await RecordEmailChangeFailure(emailHash, ipHash, deviceHash, now,
                EmailChangeStatus.InvalidCurrentPassword, ct);
        var challenge = await db.Challenges
            .Where(x => x.UserId == ownerId && x.Email == newEmail &&
                x.Purpose == AuthEmailPurposes.EmailChange)
            .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).FirstOrDefaultAsync(ct);
        if (challenge is null)
            return await RecordEmailChangeFailure(emailHash, ipHash, deviceHash, now,
                EmailChangeStatus.InvalidCode, ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE auth_login_challenges SET attempts=attempts WHERE id={challenge.Id}", ct);
        await db.Entry(challenge).ReloadAsync(ct);
        if (challenge.ConsumedAt is not null || challenge.ExpiresAt <= now ||
            challenge.Attempts >= MaxChallengeAttempts)
            return await RecordEmailChangeFailure(emailHash, ipHash, deviceHash, now,
                EmailChangeStatus.InvalidCode, ct);
        var expected = CodeHash(AuthEmailPurposes.EmailChange, newEmail, request.Code);
        if (!FixedTimeEqualsHex(challenge.CodeHash, expected))
        {
            challenge.Attempts++;
            return await RecordEmailChangeFailure(emailHash, ipHash, deviceHash, now,
                EmailChangeStatus.InvalidCode, ct);
        }
        if (string.Equals(user.Email, newEmail, StringComparison.OrdinalIgnoreCase))
            return new(EmailChangeStatus.InvalidInput);
        await LockAsync("register:" + newEmail, ct);
        if (await db.Users.AnyAsync(x => x.Email.ToLower() == newEmail && x.Id != ownerId &&
                x.DeletedAt == null, ct))
            return new(EmailChangeStatus.EmailUnavailable);

        user.Email = newEmail;
        user.EmailVerifiedAt = now;
        challenge.ConsumedAt = now;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE device_sessions SET revoked_at={now}, version=version+1
            WHERE user_id={user.Id} AND id<>{sessionId} AND revoked_at IS NULL
            """, ct);
        db.EmailChangeResults.Add(new EmailChangeResultRow
        {
            RequestKey = requestKey,
            RequestHash = requestHash,
            UserId = user.Id,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE users SET updated_at={now} WHERE id={user.Id}", ct);
        await transaction.CommitAsync(ct);
        return new(EmailChangeStatus.Success,
            new AuthUserView(user.Id, user.Email, user.Nickname));
    }

    public async Task<AuthResult> LoginAsync(LoginRequest request, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct)
    {
        var email = Normalize(request.Email);
        if (deviceId == Guid.Empty || email is null || !IsValidLoginPassword(request.Password) ||
            !IsValidDevice(request.DeviceName, request.Platform))
            return new(AuthStatus.Invalid);
        var ipHash = RateHash("login-ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("login-device", deviceId.ToString("N"));
        var emailHash = RateHash("login-email", email);
        var now = clock.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(email, ct);
        var since = now.AddMinutes(-LoginFailureWindowMinutes);
        var emailFailures = db.LoginFailures.Where(x => x.EmailHash == emailHash && x.CreatedAt > since);
        if (await emailFailures.CountAsync(ct) >= MaxLoginEmailFailures)
            return RateLimited(await emailFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-login-ip:" + ipHash, ct);
        var ipFailures = db.LoginFailures.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipFailures.CountAsync(ct) >= MaxLoginIpFailures)
            return RateLimited(await ipFailures.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-login-device:" + deviceHash, ct);
        var deviceFailures = db.LoginFailures.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceFailures.CountAsync(ct) >= MaxLoginDeviceFailures)
            return RateLimited(await deviceFailures.MinAsync(x => x.CreatedAt, ct), now);

        var user = await db.Users.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Email.ToLower() == email && x.DeletedAt == null, ct);
        var verified = false;
        if (user?.PasswordHash is not null)
            verified = passwordHasher.Verify(request.Password, user.PasswordHash);
        else
            passwordHasher.VerifyDummy(request.Password);
        if (!verified || user is null)
            return await RecordLoginFailure(emailHash, ipHash, deviceHash, now, AuthStatus.Invalid, ct);

        var response = await CreateSessionAsync(user.Id, user.Email, user.Nickname,
            request.DeviceName.Trim(), request.Platform, now, ct);
        await transaction.CommitAsync(ct);
        return new(AuthStatus.Success, response);
    }

    public async Task<AuthResult> LoginWithCodeAsync(CodeLoginRequest request, Guid deviceId,
        IPAddress? remoteAddress, CancellationToken ct)
    {
        var email = Normalize(request.Email);
        if (deviceId == Guid.Empty || email is null || !IsSixDigitCode(request.Code) ||
            !IsValidDevice(request.DeviceName, request.Platform))
            return new(AuthStatus.Invalid);

        var ipHash = RateHash("login-ip", NormalizeAddress(remoteAddress));
        var deviceHash = RateHash("login-device", deviceId.ToString("N"));
        var now = clock.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Match challenge creation's lock order before taking source locks.
        await LockAsync(email, ct);
        await LockAsync("auth-login-ip:" + ipHash, ct);
        var since = now.AddMinutes(-LoginFailureWindowMinutes);
        var ipWindow = db.LoginFailures.Where(x => x.IpHash == ipHash && x.CreatedAt > since);
        if (await ipWindow.CountAsync(ct) >= MaxLoginIpFailures)
            return RateLimited(await ipWindow.MinAsync(x => x.CreatedAt, ct), now);
        await LockAsync("auth-login-device:" + deviceHash, ct);
        var deviceWindow = db.LoginFailures.Where(x => x.DeviceHash == deviceHash && x.CreatedAt > since);
        if (await deviceWindow.CountAsync(ct) >= MaxLoginDeviceFailures)
            return RateLimited(await deviceWindow.MinAsync(x => x.CreatedAt, ct), now);

        var challenge = await db.Challenges
            .Where(x => x.Email == email && x.Purpose == AuthEmailPurposes.LoginCode)
            .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).FirstOrDefaultAsync(ct);
        if (challenge is null)
            return await RecordLoginFailure(null, ipHash, deviceHash, now, AuthStatus.Invalid, ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE auth_login_challenges SET attempts=attempts WHERE id={challenge.Id}", ct);
        await db.Entry(challenge).ReloadAsync(ct);
        if (challenge.ConsumedAt is not null || challenge.ExpiresAt <= now ||
            challenge.Attempts >= MaxChallengeAttempts)
            return await RecordLoginFailure(null, ipHash, deviceHash, now, AuthStatus.Invalid, ct);

        var newHash = CodeHash(AuthEmailPurposes.LoginCode, email, request.Code);
        var legacyHash = LegacyCodeHash(email, request.Code);
        if (!FixedTimeEqualsHex(challenge.CodeHash, newHash) &&
            !FixedTimeEqualsHex(challenge.CodeHash, legacyHash))
        {
            challenge.Attempts++;
            return await RecordLoginFailure(null, ipHash, deviceHash, now, AuthStatus.Invalid, ct);
        }

        var user = await db.Users.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Email.ToLower() == email && x.DeletedAt == null, ct);
        if (user is null)
            return await RecordLoginFailure(null, ipHash, deviceHash, now, AuthStatus.Invalid, ct);

        challenge.ConsumedAt = now;
        var response = await CreateSessionAsync(user.Id, user.Email, user.Nickname,
            request.DeviceName.Trim(), request.Platform, now, ct);
        await transaction.CommitAsync(ct);
        return new(AuthStatus.Success, response);
    }

    private async Task<AuthResponse> CreateSessionAsync(Guid userId, string email, string nickname,
        string deviceName, string platform, DateTimeOffset now, CancellationToken ct)
    {
        var refresh = NewRefreshToken();
        var refreshExpiresAt = TruncateToMicroseconds(now.AddDays(RefreshLifetimeDays));
        var session = new DeviceSessionRow
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            DeviceName = deviceName,
            Platform = platform,
            RefreshTokenHash = Hash(refresh),
            CreatedAt = now,
            RefreshExpiresAt = refreshExpiresAt
        };
        db.Sessions.Add(session);
        await db.SaveChangesAsync(ct);
        db.RefreshTokens.Add(new RefreshTokenRow
        {
            TokenHash = session.RefreshTokenHash,
            SessionId = session.Id,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        return new AuthResponse(issuer.Issue(userId, session.Id), refresh, AccessSeconds,
            refreshExpiresAt, new AuthUserView(userId, email, nickname));
    }

    private async Task<AuthResult> RecordLoginFailure(string? emailHash, string ipHash,
        string deviceHash, DateTimeOffset now, AuthStatus status, CancellationToken ct)
    {
        db.LoginFailures.Add(new LoginFailureRow
        {
            Id = Guid.NewGuid(),
            IpHash = ipHash,
            DeviceHash = deviceHash,
            EmailHash = emailHash,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.CurrentTransaction!.CommitAsync(ct);
        return new(status);
    }

    private async Task<RegistrationResult> RecordRegistrationFailure(string emailHash, string ipHash,
        string deviceHash, DateTimeOffset now, CancellationToken ct)
    {
        db.LoginFailures.Add(new LoginFailureRow
        {
            Id = Guid.NewGuid(),
            IpHash = ipHash,
            DeviceHash = deviceHash,
            EmailHash = emailHash,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.CurrentTransaction!.CommitAsync(ct);
        return new(RegistrationStatus.InvalidCode);
    }

    private async Task<EmailChangeResult> RecordEmailChangeFailure(string emailHash, string ipHash,
        string deviceHash, DateTimeOffset now, EmailChangeStatus status, CancellationToken ct)
    {
        db.LoginFailures.Add(new LoginFailureRow
        {
            Id = Guid.NewGuid(),
            IpHash = ipHash,
            DeviceHash = deviceHash,
            EmailHash = emailHash,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.CurrentTransaction!.CommitAsync(ct);
        return new(status);
    }

    private async Task<EmailChangeChallengeResult> RecordEmailChangeChallengeFailure(string emailHash,
        string ipHash, string deviceHash, DateTimeOffset now, CancellationToken ct)
    {
        db.LoginFailures.Add(new LoginFailureRow
        {
            Id = Guid.NewGuid(),
            IpHash = ipHash,
            DeviceHash = deviceHash,
            EmailHash = emailHash,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.CurrentTransaction!.CommitAsync(ct);
        return new(EmailChangeChallengeStatus.InvalidCurrentPassword);
    }

    private async Task<PasswordChangeResult> RecordPasswordChangeFailure(string emailHash, string ipHash,
        string deviceHash, DateTimeOffset now, CancellationToken ct)
    {
        db.LoginFailures.Add(new LoginFailureRow
        {
            Id = Guid.NewGuid(),
            IpHash = ipHash,
            DeviceHash = deviceHash,
            EmailHash = emailHash,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.CurrentTransaction!.CommitAsync(ct);
        return new(PasswordChangeStatus.InvalidCurrentPassword);
    }

    private async Task<PasswordResetResult> RecordPasswordResetFailure(string emailHash, string ipHash,
        string deviceHash, DateTimeOffset now, CancellationToken ct)
    {
        db.LoginFailures.Add(new LoginFailureRow
        {
            Id = Guid.NewGuid(),
            IpHash = ipHash,
            DeviceHash = deviceHash,
            EmailHash = emailHash,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await db.Database.CurrentTransaction!.CommitAsync(ct);
        return new(PasswordResetStatus.InvalidCode);
    }

    public async Task<AuthResult> RefreshAsync(string refreshToken, CancellationToken ct)
    {
        if (refreshToken is null || refreshToken.Length != 64 || !refreshToken.All(Uri.IsHexDigit))
            return new(AuthStatus.Invalid);
        var hash = Hash(refreshToken);
        var now = clock.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var token = await db.RefreshTokens.FirstOrDefaultAsync(x => x.TokenHash == hash, ct);
        if (token is null) return new(AuthStatus.Invalid);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE refresh_token_history SET consumed_at=consumed_at WHERE token_hash={hash}", ct);
        await db.Entry(token).ReloadAsync(ct);
        // Serialize refresh with device revocation before issuing another token.
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE device_sessions SET version=version WHERE id={token.SessionId}", ct);
        var session = await db.Sessions.FirstOrDefaultAsync(x => x.Id == token.SessionId, ct);
        if (session is null || session.RevokedAt is not null) return new(AuthStatus.Invalid);
        if (session.RefreshExpiresAt <= now)
        {
            session.RevokedAt = now;
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return new(AuthStatus.Invalid);
        }
        if (token.ConsumedAt is not null || session.RefreshTokenHash != hash)
        {
            session.RevokedAt = now;
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return new(AuthStatus.Invalid);
        }
        var user = await db.Users.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Id == session.UserId && x.DeletedAt == null, ct);
        if (user is null) return new(AuthStatus.Invalid);

        var next = NewRefreshToken();
        var nextHash = Hash(next);
        var refreshExpiresAt = TruncateToMicroseconds(now.AddDays(RefreshLifetimeDays));
        token.ConsumedAt = now;
        session.RefreshTokenHash = nextHash;
        session.RefreshExpiresAt = refreshExpiresAt;
        db.RefreshTokens.Add(new RefreshTokenRow
        {
            TokenHash = nextHash,
            SessionId = session.Id,
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(AuthStatus.Success, new AuthResponse(
            issuer.Issue(user.Id, session.Id), next, AccessSeconds, refreshExpiresAt,
            new AuthUserView(user.Id, user.Email, user.Nickname)));
    }

    public Task<bool> SessionActiveAsync(Guid ownerId, Guid sessionId, CancellationToken ct) =>
        db.Sessions.AsNoTracking().AnyAsync(x => x.Id == sessionId && x.UserId == ownerId &&
            x.RevokedAt == null && db.Users.Any(u => u.Id == ownerId && u.DeletedAt == null), ct);

    private Task<int> LockAsync(string key, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);

    private static AuthResult RateLimited(DateTimeOffset oldest, DateTimeOffset now)
    {
        var seconds = Math.Max(1, (int)Math.Ceiling(
            (oldest.AddMinutes(LoginFailureWindowMinutes) - now).TotalSeconds));
        return new(AuthStatus.RateLimited, RetryAfterSeconds: seconds);
    }

    private static RegistrationResult RegistrationRateLimited(DateTimeOffset oldest, DateTimeOffset now)
    {
        var seconds = Math.Max(1, (int)Math.Ceiling(
            (oldest.AddMinutes(LoginFailureWindowMinutes) - now).TotalSeconds));
        return new(RegistrationStatus.RateLimited, RetryAfterSeconds: seconds);
    }

    private static PasswordResetResult PasswordResetRateLimited(DateTimeOffset oldest, DateTimeOffset now)
    {
        var seconds = Math.Max(1, (int)Math.Ceiling(
            (oldest.AddMinutes(LoginFailureWindowMinutes) - now).TotalSeconds));
        return new(PasswordResetStatus.RateLimited, RetryAfterSeconds: seconds);
    }

    private static PasswordChangeResult PasswordChangeRateLimited(DateTimeOffset oldest, DateTimeOffset now)
    {
        var seconds = Math.Max(1, (int)Math.Ceiling(
            (oldest.AddMinutes(LoginFailureWindowMinutes) - now).TotalSeconds));
        return new(PasswordChangeStatus.RateLimited, RetryAfterSeconds: seconds);
    }

    private static EmailChangeResult EmailChangeRateLimited(DateTimeOffset oldest, DateTimeOffset now)
    {
        var seconds = Math.Max(1, (int)Math.Ceiling(
            (oldest.AddMinutes(LoginFailureWindowMinutes) - now).TotalSeconds));
        return new(EmailChangeStatus.RateLimited, RetryAfterSeconds: seconds);
    }

    private static EmailChangeChallengeResult EmailChangeChallengeRateLimited(DateTimeOffset oldest,
        DateTimeOffset now)
    {
        var seconds = Math.Max(1, (int)Math.Ceiling(
            (oldest.AddMinutes(LoginFailureWindowMinutes) - now).TotalSeconds));
        return new(EmailChangeChallengeStatus.RateLimited, RetryAfterSeconds: seconds);
    }

    private string RateHash(string purpose, string value) => Convert.ToHexString(
        HMACSHA256.HashData(rateKey, Encoding.UTF8.GetBytes("auth-rate:" + purpose + ":" + value)));

    private string RegistrationHash(string email, string nickname, string password, string code)
    {
        var payload = $"{email.Length}:{email}|{nickname.Length}:{nickname}|" +
            $"{password.Length}:{password}|{code}";
        return Convert.ToHexString(HMACSHA256.HashData(rateKey,
            Encoding.UTF8.GetBytes("auth-registration-result:" + payload)));
    }

    private string PasswordResetHash(string email, string password, string code)
    {
        var payload = $"{email.Length}:{email}|{password.Length}:{password}|{code}";
        return Convert.ToHexString(HMACSHA256.HashData(rateKey,
            Encoding.UTF8.GetBytes("auth-password-reset-result:" + payload)));
    }

    private string PasswordChangeHash(Guid ownerId, string currentPassword, string newPassword)
    {
        var payload = $"{ownerId:N}|{currentPassword.Length}:{currentPassword}|{newPassword.Length}:{newPassword}";
        return Convert.ToHexString(HMACSHA256.HashData(rateKey,
            Encoding.UTF8.GetBytes("auth-password-change-result:" + payload)));
    }

    private string EmailChangeHash(Guid ownerId, string newEmail, string currentPassword, string code)
    {
        var payload = $"{ownerId:N}|{newEmail.Length}:{newEmail}|" +
            $"{currentPassword.Length}:{currentPassword}|{code}";
        return Convert.ToHexString(HMACSHA256.HashData(rateKey,
            Encoding.UTF8.GetBytes("auth-email-change-result:" + payload)));
    }

    private static string NormalizeAddress(IPAddress? address)
    {
        if (address is null) return "unknown";
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6)
            return Convert.ToHexString(address.GetAddressBytes().AsSpan(0, 8));
        return address.ToString();
    }

    private static string? Normalize(string? email)
    {
        if (email is null) return null;
        var value = email.Trim().ToLowerInvariant();
        return value.Length is >= 3 and <= 320 && MailAddress.TryCreate(value, out var address) &&
            address.Address == value ? value : null;
    }

    private static string? NormalizeNickname(string? nickname)
    {
        if (string.IsNullOrWhiteSpace(nickname)) return null;
        var value = nickname.Trim();
        return value.Length <= 30 && !value.Any(char.IsControl) ? value : null;
    }

    private static bool IsValidNewPassword(string? password) =>
        password is not null && password.Length is >= 12 and <= 128 &&
        Encoding.UTF8.GetByteCount(password) <= 1024;

    private static bool IsValidLoginPassword(string? password) =>
        password is not null && password.Length is >= 1 and <= 128 &&
        Encoding.UTF8.GetByteCount(password) <= 1024;

    private static bool IsSixDigitCode(string? code) =>
        code is not null && code.Length == 6 && code.All(char.IsAsciiDigit);

    private static bool IsValidDevice(string? deviceName, string? platform) =>
        !string.IsNullOrWhiteSpace(deviceName) && deviceName.Length <= 120 &&
        platform is "android" or "ios" or "windows" or "macos" or "linux";

    private string CodeHash(string purpose, string email, string code) => Convert.ToHexString(
        HMACSHA256.HashData(Encoding.UTF8.GetBytes(codePepper),
            Encoding.UTF8.GetBytes("auth-code:" + purpose + ":" + email + ":" + code)));

    private string LegacyCodeHash(string email, string code) => Convert.ToHexString(
        HMACSHA256.HashData(Encoding.UTF8.GetBytes(codePepper),
            Encoding.UTF8.GetBytes(email + ":" + code)));

    private static bool FixedTimeEqualsHex(string expected, string actual)
    {
        if (expected.Length != actual.Length) return false;
        try
        {
            return CryptographicOperations.FixedTimeEquals(
                Convert.FromHexString(expected), Convert.FromHexString(actual));
        }
        catch (FormatException)
        {
            return false;
        }
    }

    private static bool FixedTimeEquals(string expected, string actual)
    {
        var left = Encoding.UTF8.GetBytes(expected);
        var right = Encoding.UTF8.GetBytes(actual);
        return left.Length == right.Length && CryptographicOperations.FixedTimeEquals(left, right);
    }

    private static DateTimeOffset TruncateToMicroseconds(DateTimeOffset value) =>
        new(value.Ticks - value.Ticks % 10, TimeSpan.Zero);

    private static string NewRefreshToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    private static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}