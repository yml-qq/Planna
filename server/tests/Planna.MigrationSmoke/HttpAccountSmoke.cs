using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Planna.Api;
using Planna.Application.Identity;
using Planna.Infrastructure.Identity;
using Planna.Infrastructure.Persistence;

internal static class HttpAccountSmoke
{
    private const string Password = "Planna-Strong-Pass-2026!";

    public static async Task RunAsync(NpgsqlConnection db)
    {
        Environment.SetEnvironmentVariable("JWT_ISSUER", "planna-http-test");
        Environment.SetEnvironmentVariable("JWT_AUDIENCE", "planna-http-test-client");
        Environment.SetEnvironmentVariable("JWT_SIGNING_KEY", "local-test-signing-key-32-bytes-minimum-2026");
        Environment.SetEnvironmentVariable("AUTH_CODE_PEPPER", "local-test-code-pepper-32-bytes-minimum-2026");
        Environment.SetEnvironmentVariable("AUTH_OUTBOX_KEY", Convert.ToBase64String(new byte[32]));
        await ResetAuthRateState(db);

        var sender = new CaptureSender();
        await using var factory = new AccountFactory(sender);
        using var client = factory.CreateClient();
        var hasher = factory.Services.GetRequiredService<IPasswordHasher>();

        const string email = "account-register@example.test";
        var registrationDevice = Guid.NewGuid();
        var challengeKey = Guid.NewGuid();
        Check(await Challenge(client, "/auth/register/challenges", email, challengeKey, registrationDevice),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) || !sender.Codes.TryGetValue((email, AuthEmailPurposes.Register), out var registerCode))
            throw new InvalidOperationException("Registration code was not queued and delivered.");
        if (await Scalar(db, "SELECT count(*) FROM auth_login_challenges WHERE email=$1 AND purpose='register'", email) != 1)
            throw new InvalidOperationException("Registration challenge purpose was not persisted.");
        Check(await Challenge(client, "/auth/register/challenges", email, challengeKey, registrationDevice),
            HttpStatusCode.Accepted);
        if (await Dispatch(factory, sender) || sender.SendCount != 1)
            throw new InvalidOperationException("Registration challenge replay sent duplicate mail.");

        // A login code cannot be used to register, and the registration code cannot be used to log in.
        Check(await Challenge(client, "/auth/login/code/challenges", email, Guid.NewGuid(), Guid.NewGuid()),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) || !sender.Codes.TryGetValue((email, AuthEmailPurposes.LoginCode), out var loginCode))
            throw new InvalidOperationException("Login code was not delivered alongside the registration code.");
        var crossPurpose = await SubmitRegister(client, email,
            " 小明 ", "another-password-2026", loginCode, Guid.NewGuid(), registrationDevice);
        Check(crossPurpose, HttpStatusCode.Unauthorized);
        await AssertErrorCode(crossPurpose, "INVALID_CODE");
        if (await Scalar(db, "SELECT attempts FROM auth_login_challenges WHERE email=$1 AND purpose='register'", email) != 1)
            throw new InvalidOperationException("Cross-purpose code did not count against the registration challenge.");

        Check(await SubmitRegister(client, email, " 小明 ", "short-pass", registerCode,
            Guid.NewGuid(), registrationDevice), HttpStatusCode.UnprocessableEntity);
        Check(await SubmitRegister(client, email, new string('名', 31), Password, registerCode,
            Guid.NewGuid(), registrationDevice), HttpStatusCode.UnprocessableEntity);
        Check(await SubmitRegister(client, email, " 小明 ", Password, "000000",
            Guid.NewGuid(), registrationDevice), HttpStatusCode.Unauthorized);
        if (await Scalar(db, "SELECT attempts FROM auth_login_challenges WHERE email=$1 AND purpose='register'", email) != 2)
            throw new InvalidOperationException("Wrong registration code did not increment attempts.");

        var registerKey = Guid.NewGuid();
        var registerBody = new RegisterRequest("  小明  ", "ACCOUNT-REGISTER@Example.Test", Password, registerCode);
        var registered = await Register(client, registerBody, registerKey, registrationDevice);
        Check(registered, HttpStatusCode.Created);
        var createdText = await registered.Content.ReadAsStringAsync();
        if (createdText.Contains("access_token", StringComparison.Ordinal) ||
            createdText.Contains("refresh_token", StringComparison.Ordinal))
            throw new InvalidOperationException("Registration unexpectedly returned tokens.");
        var created = JsonSerializer.Deserialize<RegistrationResponse>(createdText,
            new JsonSerializerOptions(JsonSerializerDefaults.Web))
            ?? throw new InvalidOperationException("Registration response missing.");
        if (created.User.Id == Guid.Empty || created.User.Email != email || created.User.Nickname != "小明")
            throw new InvalidOperationException("Registration profile projection is wrong.");

        var stored = await UserCredentials(db, email);
        if (stored is null || stored.Value.Hash is null || !stored.Value.Hash.StartsWith("$argon2id$") ||
            stored.Value.Hash.Contains(Password, StringComparison.Ordinal) ||
            !stored.Value.Hash.StartsWith("$argon2id$")
            || stored.Value.VerifiedAt is null ||
            !hasher.Verify(Password, stored.Value.Hash) || hasher.Verify("wrong-password", stored.Value.Hash))
            throw new InvalidOperationException("Argon2id password hash or verification is wrong.");
        if (await Scalar(db, "SELECT count(*) FROM owner_sync_clocks WHERE owner_id=$1", created.User.Id) != 1 ||
            await Scalar(db, "SELECT count(*) FROM task_lists WHERE owner_id=$1 AND kind='inbox' AND deleted_at IS NULL", created.User.Id) != 1 ||
            await Scalar(db, "SELECT count(*) FROM auth_login_challenges WHERE email=$1 AND purpose='register' AND consumed_at IS NOT NULL", email) != 1 ||
            await Scalar(db, "SELECT count(*) FROM auth_registration_results WHERE request_key=$1", registerKey) != 1)
            throw new InvalidOperationException("Registration transaction side effects are incomplete.");

        // Same idempotency key + same payload replays the original 201 without consuming another code.
        var replayed = await Register(client, registerBody, registerKey, registrationDevice);
        Check(replayed, HttpStatusCode.Created);
        var replayedUser = await replayed.Content.ReadFromJsonAsync<RegistrationResponse>()
            ?? throw new InvalidOperationException("Replay response missing.");
        if (replayedUser.User.Id != created.User.Id ||
            await Scalar(db, "SELECT count(*) FROM users WHERE email=$1 AND deleted_at IS NULL", email) != 1)
            throw new InvalidOperationException("Registration idempotent replay failed.");
        var reused = await Register(client, registerBody with { Nickname = "另一个昵称" }, registerKey, registrationDevice);
        Check(reused, HttpStatusCode.Conflict);
        await AssertErrorCode(reused, "IDEMPOTENCY_KEY_REUSED");

        // A fresh valid registration code for an existing email is still rejected.
        Check(await Challenge(client, "/auth/register/challenges", email, Guid.NewGuid(), Guid.NewGuid()),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) || !sender.Codes.TryGetValue((email, AuthEmailPurposes.Register), out var duplicateCode))
            throw new InvalidOperationException("Duplicate registration challenge code was not delivered.");
        var duplicate = await SubmitRegister(client, email, "重复账号", "duplicate-pass-2026", duplicateCode,
            Guid.NewGuid(), Guid.NewGuid());
        Check(duplicate, HttpStatusCode.Conflict);
        await AssertErrorCode(duplicate, "EMAIL_ALREADY_REGISTERED");

        // Two concurrent submissions with the same key and payload create one account.
        const string concurrentEmail = "account-concurrent@example.test";
        var concurrentDevice = Guid.NewGuid();
        Check(await Challenge(client, "/auth/register/challenges", concurrentEmail, Guid.NewGuid(), concurrentDevice),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) ||
            !sender.Codes.TryGetValue((concurrentEmail, AuthEmailPurposes.Register), out var concurrentCode))
            throw new InvalidOperationException("Concurrent registration code was not delivered.");
        var concurrentKey = Guid.NewGuid();
        var concurrentBody = new RegisterRequest("并发用户", concurrentEmail, Password, concurrentCode);
        var concurrentResponses = await Task.WhenAll(
            Register(client, concurrentBody, concurrentKey, concurrentDevice),
            Register(client, concurrentBody, concurrentKey, concurrentDevice));
        if (concurrentResponses.Any(x => x.StatusCode != HttpStatusCode.Created))
            throw new InvalidOperationException("Concurrent idempotent registration did not return 201 for both requests.");
        var concurrentUsers = await Task.WhenAll(concurrentResponses.Select(async response =>
            (await response.Content.ReadFromJsonAsync<RegistrationResponse>())!.User.Id));
        if (concurrentUsers[0] != concurrentUsers[1] ||
            await Scalar(db, "SELECT count(*) FROM users WHERE email=$1 AND deleted_at IS NULL", concurrentEmail) != 1)
            throw new InvalidOperationException("Concurrent registration created duplicate accounts.");

        // Password login: generic failures, 12h access token, 30d refresh expiry.
        var unknown = await LoginPassword(client, "account-unknown@example.test", Password, Guid.NewGuid());
        Check(unknown, HttpStatusCode.Unauthorized);
        await AssertErrorCode(unknown, "INVALID_CREDENTIALS");
        var wrong = await LoginPassword(client, email, "Wrong-Password-2026", registrationDevice);
        Check(wrong, HttpStatusCode.Unauthorized);
        await AssertErrorCode(wrong, "INVALID_CREDENTIALS");
        var loginDevice = Guid.NewGuid();
        var loggedIn = await LoginPassword(client, "ACCOUNT-REGISTER@Example.Test", Password, loginDevice);
        Check(loggedIn, HttpStatusCode.OK);
        var tokens = await loggedIn.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Password login tokens missing.");
        if (tokens.ExpiresIn != 43_200 || tokens.RefreshExpiresAt <= DateTimeOffset.UtcNow.AddDays(29) ||
            tokens.User.Id != created.User.Id || tokens.User.Nickname != "小明" ||
            string.IsNullOrWhiteSpace(tokens.AccessToken) || tokens.RefreshToken.Length != 64)
            throw new InvalidOperationException("Password login response is wrong.");
        AssertJwtLifetime(tokens.AccessToken, 43_200);
        if (await Scalar(db, "SELECT count(*) FROM users WHERE email='account-unknown@example.test'") != 0)
            throw new InvalidOperationException("Password login auto-created an unknown account.");
        var refreshHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(tokens.RefreshToken)));
        if (await Scalar(db, "SELECT count(*) FROM device_sessions WHERE user_id=$1 AND device_name='Account PC' AND platform='windows' AND refresh_token_hash=$2 AND refresh_expires_at IS NOT NULL", created.User.Id, refreshHash) != 1)
            throw new InvalidOperationException("Password login did not persist a secure device session.");
        using (var notes = await AuthorizedGet(client, "/notes", tokens.AccessToken))
            Check(notes, HttpStatusCode.OK);

        // Legacy code login still works for old accounts, but password login cannot use a null hash.
        const string legacyEmail = "account-legacy@example.test";
        var legacyId = Guid.NewGuid();
        await Execute(db, "INSERT INTO users(id,email,nickname) VALUES($1,$2,'旧用户')", legacyId, legacyEmail);
        var legacyDevice = Guid.NewGuid();
        Check(await Challenge(client, "/auth/login/code/challenges", legacyEmail, Guid.NewGuid(), legacyDevice),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) ||
            !sender.Codes.TryGetValue((legacyEmail, AuthEmailPurposes.LoginCode), out var legacyCode))
            throw new InvalidOperationException("Legacy login code was not delivered.");
        Check(await LoginPassword(client, legacyEmail, Password, legacyDevice), HttpStatusCode.Unauthorized);
        Check(await LoginWithCode(client, legacyEmail, legacyCode, Guid.NewGuid()), HttpStatusCode.OK);

        // Refresh rotation extends the 30-day sliding expiry; replay revokes the session.
        var session = await SessionForRefreshHash(db, refreshHash);
        await Execute(db, "UPDATE device_sessions SET refresh_expires_at=now()+interval '1 day' WHERE id=$1", session.Id);
        var refreshed = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken));
        Check(refreshed, HttpStatusCode.OK);
        var rotated = await refreshed.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Rotated token response missing.");
        if (rotated.RefreshToken == tokens.RefreshToken || rotated.RefreshExpiresAt <= DateTimeOffset.UtcNow.AddDays(29) ||
            rotated.User.Nickname != "小明" || rotated.ExpiresIn != 43_200)
            throw new InvalidOperationException("Sliding refresh response is wrong.");
        using (var notes = await AuthorizedGet(client, "/notes", rotated.AccessToken))
            Check(notes, HttpStatusCode.OK);
        Check(await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken)),
            HttpStatusCode.Unauthorized);
        using (var notes = await AuthorizedGet(client, "/notes", rotated.AccessToken))
            Check(notes, HttpStatusCode.Unauthorized);
        if (await Scalar(db, "SELECT count(*) FROM device_sessions WHERE id=$1 AND revoked_at IS NOT NULL", session.Id) != 1)
            throw new InvalidOperationException("Refresh replay did not revoke the device session.");

        // Expired refresh tokens are rejected and their session is revoked.
        var expiredLogin = await LoginPassword(client, email, Password, Guid.NewGuid());
        Check(expiredLogin, HttpStatusCode.OK);
        var expiredTokens = await expiredLogin.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Expired fixture login failed.");
        var expiredSession = await SessionForRefreshHash(db,
            Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(expiredTokens.RefreshToken))));
        await Execute(db, "UPDATE device_sessions SET created_at=now()-interval '31 days', refresh_expires_at=now()-interval '1 second' WHERE id=$1", expiredSession.Id);
        var expiredRefresh = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(expiredTokens.RefreshToken));
        Check(expiredRefresh, HttpStatusCode.Unauthorized);
        await AssertErrorCode(expiredRefresh, "INVALID_REFRESH_TOKEN");
        if (await Scalar(db, "SELECT count(*) FROM device_sessions WHERE id=$1 AND revoked_at IS NOT NULL", expiredSession.Id) != 1)
            throw new InvalidOperationException("Expired refresh did not revoke the session.");

        // Password and registration brute-force limits are independent from the legacy code buckets.
        await Execute(db, "DELETE FROM auth_login_failures");
        await Execute(db, "DELETE FROM auth_login_challenges");
        const string registerLimitEmail = "account-register-limit@example.test";
        Check(await Challenge(client, "/auth/register/challenges", registerLimitEmail, Guid.NewGuid(), Guid.NewGuid()),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) ||
            !sender.Codes.TryGetValue((registerLimitEmail, AuthEmailPurposes.Register), out var limitedCode))
            throw new InvalidOperationException("Registration limit fixture code was not delivered.");
        var limitDevice = Guid.NewGuid();
        for (var attempt = 0; attempt < 5; attempt++)
            Check(await SubmitRegister(client, registerLimitEmail, "限流用户", Password, "000000",
                Guid.NewGuid(), limitDevice), HttpStatusCode.Unauthorized);
        var blockedRegistration = await SubmitRegister(client, registerLimitEmail, "限流用户", Password, limitedCode,
            Guid.NewGuid(), limitDevice);
        Check(blockedRegistration, HttpStatusCode.TooManyRequests);
        AssertLimited(blockedRegistration);

        await Execute(db, "DELETE FROM auth_login_failures");
        var emailLimit = "account-email-limit@example.test";
        await InsertPasswordUser(db, hasher, emailLimit, "邮箱限流");
        var emailLimitDevice = Guid.NewGuid();
        for (var attempt = 0; attempt < 5; attempt++)
            Check(await LoginPassword(client, emailLimit, "Wrong-Password-2026", emailLimitDevice),
                HttpStatusCode.Unauthorized);
        var blockedEmail = await LoginPassword(client, emailLimit, Password, Guid.NewGuid());
        Check(blockedEmail, HttpStatusCode.TooManyRequests);
        AssertLimited(blockedEmail);

        await Execute(db, "DELETE FROM auth_login_failures");
        var deviceLimitDevice = Guid.NewGuid();
        for (var i = 0; i < 2; i++)
        {
            var deviceEmail = $"account-device-limit-{i}@example.test";
            await InsertPasswordUser(db, hasher, deviceEmail, $"设备限流{i}");
            for (var attempt = 0; attempt < 5; attempt++)
                Check(await LoginPassword(client, deviceEmail, "Wrong-Password-2026", deviceLimitDevice),
                    HttpStatusCode.Unauthorized);
        }
        var blockedDevice = await LoginPassword(client, "account-device-third@example.test", Password, deviceLimitDevice);
        Check(blockedDevice, HttpStatusCode.TooManyRequests);
        AssertLimited(blockedDevice);

        if (await Scalar(db, "SELECT count(*) FROM auth_login_failures WHERE email_hash IS NOT NULL") != 10)
            throw new InvalidOperationException("Password failure events did not persist email/source hashes.");

        // Password reset: legacy code-only accounts can set a password, and all sessions are revoked.
        await ResetAuthRateState(db);
        const string resetEmail = "account-reset@example.test";
        const string resetPassword = "Planna-Reset-Pass-2026!";
        var resetUserId = Guid.NewGuid();
        await Execute(db, "INSERT INTO users(id,email,nickname) VALUES($1,$2,'旧验证码账号')",
            resetUserId, resetEmail);
        var legacyLoginDevice = Guid.NewGuid();
        Check(await Challenge(client, "/auth/login/code/challenges", resetEmail, Guid.NewGuid(), legacyLoginDevice),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) ||
            !sender.Codes.TryGetValue((resetEmail, AuthEmailPurposes.LoginCode), out var resetLoginCode))
            throw new InvalidOperationException("Legacy login code for reset fixture was not delivered.");
        var oldLoginResponse = await LoginWithCode(client, resetEmail, resetLoginCode, legacyLoginDevice);
        Check(oldLoginResponse, HttpStatusCode.OK);
        var oldTokens = await oldLoginResponse.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Legacy reset fixture login missing.");
        using (var notes = await AuthorizedGet(client, "/notes", oldTokens.AccessToken))
            Check(notes, HttpStatusCode.OK);
        var oldRefreshHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(oldTokens.RefreshToken)));
        var oldSession = await SessionForRefreshHash(db, oldRefreshHash);

        var resetChallengeKey = Guid.NewGuid();
        var resetDevice = Guid.NewGuid();
        Check(await Challenge(client, "/auth/password/reset/challenges", resetEmail, resetChallengeKey, resetDevice),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) ||
            !sender.Codes.TryGetValue((resetEmail, AuthEmailPurposes.PasswordReset), out var resetCode))
            throw new InvalidOperationException("Password reset code was not queued and delivered.");
        if (await Scalar(db, "SELECT count(*) FROM auth_login_challenges WHERE email=$1 AND purpose='password_reset'", resetEmail) != 1)
            throw new InvalidOperationException("Password reset challenge purpose was not persisted.");
        Check(await Challenge(client, "/auth/password/reset/challenges", resetEmail, resetChallengeKey, resetDevice),
            HttpStatusCode.Accepted);
        if (await Dispatch(factory, sender))
            throw new InvalidOperationException("Password reset challenge replay queued duplicate mail.");

        const string unknownResetEmail = "account-reset-unknown@example.test";
        Check(await Challenge(client, "/auth/password/reset/challenges", unknownResetEmail, Guid.NewGuid(), Guid.NewGuid()),
            HttpStatusCode.Accepted);
        if (await Scalar(db, "SELECT count(*) FROM auth_login_challenges WHERE email=$1 AND purpose='password_reset'", unknownResetEmail) != 1 ||
            await Scalar(db, "SELECT count(*) FROM auth_email_outbox AS o JOIN auth_login_challenges AS c ON c.id=o.challenge_id WHERE c.email=$1", unknownResetEmail) != 0)
            throw new InvalidOperationException("Unknown-email reset challenge created a delivery job.");
        if (await Dispatch(factory, sender))
            throw new InvalidOperationException("Unknown-email reset challenge was delivered.");

        Check(await SubmitReset(client, resetEmail, "short-pass", resetCode, Guid.NewGuid(), resetDevice),
            HttpStatusCode.UnprocessableEntity);
        Check(await SubmitReset(client, resetEmail, resetPassword, "000000", Guid.NewGuid(), resetDevice),
            HttpStatusCode.Unauthorized);
        if (await Scalar(db, "SELECT attempts FROM auth_login_challenges WHERE email=$1 AND purpose='password_reset'", resetEmail) != 1)
            throw new InvalidOperationException("Wrong reset code did not increment attempts.");

        var resetKey = Guid.NewGuid();
        var resetResponse = await SubmitReset(client, resetEmail, resetPassword, resetCode, resetKey, resetDevice);
        Check(resetResponse, HttpStatusCode.OK);
        var resetBody = await resetResponse.Content.ReadFromJsonAsync<PasswordResetResponse>()
            ?? throw new InvalidOperationException("Password reset response missing.");
        if (resetBody.User.Id != resetUserId || resetBody.User.Email != resetEmail || resetBody.User.Nickname != "旧验证码账号")
            throw new InvalidOperationException("Password reset profile projection mismatch.");
        var resetStored = await UserCredentials(db, resetEmail);
        if (resetStored?.Hash is null || !resetStored.Value.Hash.StartsWith("$argon2id$") ||
            !hasher.Verify(resetPassword, resetStored.Value.Hash) || resetStored.Value.VerifiedAt is null)
            throw new InvalidOperationException("Password reset did not store an Argon2id hash.");
        if (await Scalar(db, "SELECT count(*) FROM auth_login_challenges WHERE email=$1 AND purpose='password_reset' AND consumed_at IS NOT NULL", resetEmail) != 1 ||
            await Scalar(db, "SELECT count(*) FROM auth_password_reset_results WHERE request_key=$1", resetKey) != 1 ||
            await Scalar(db, "SELECT count(*) FROM device_sessions WHERE id=$1 AND revoked_at IS NOT NULL", oldSession.Id) != 1)
            throw new InvalidOperationException("Password reset side effects are incomplete.");
        using (var notes = await AuthorizedGet(client, "/notes", oldTokens.AccessToken))
            Check(notes, HttpStatusCode.Unauthorized);
        Check(await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(oldTokens.RefreshToken)),
            HttpStatusCode.Unauthorized);

        var resetReplay = await SubmitReset(client, resetEmail, resetPassword, resetCode, resetKey, resetDevice);
        Check(resetReplay, HttpStatusCode.OK);
        var resetReplayBody = await resetReplay.Content.ReadFromJsonAsync<PasswordResetResponse>()
            ?? throw new InvalidOperationException("Password reset replay response missing.");
        if (resetReplayBody.User.Id != resetUserId)
            throw new InvalidOperationException("Password reset replay mismatch.");
        Check(await SubmitReset(client, resetEmail, "Another-Reset-Pass-2026!", resetCode, resetKey, resetDevice),
            HttpStatusCode.Conflict);
        Check(await LoginPassword(client, resetEmail, "Old-Or-Wrong-Pass-2026", Guid.NewGuid()),
            HttpStatusCode.Unauthorized);
        Check(await LoginPassword(client, resetEmail, resetPassword, Guid.NewGuid()), HttpStatusCode.OK);

        // Reset failure rate limit uses its own email/device buckets.
        await Execute(db, "DELETE FROM auth_login_failures");
        await Execute(db, "DELETE FROM auth_login_challenges");
        const string resetLimitEmail = "account-reset-limit@example.test";
        var resetLimitUserId = Guid.NewGuid();
        await Execute(db, "INSERT INTO users(id,email,nickname) VALUES($1,$2,'重置限流')",
            resetLimitUserId, resetLimitEmail);
        Check(await Challenge(client, "/auth/password/reset/challenges", resetLimitEmail, Guid.NewGuid(), Guid.NewGuid()),
            HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) ||
            !sender.Codes.TryGetValue((resetLimitEmail, AuthEmailPurposes.PasswordReset), out var resetLimitCode))
            throw new InvalidOperationException("Password reset limit code was not delivered.");
        var resetLimitDevice = Guid.NewGuid();
        for (var attempt = 0; attempt < 5; attempt++)
            Check(await SubmitReset(client, resetLimitEmail, resetPassword, "000000",
                Guid.NewGuid(), resetLimitDevice), HttpStatusCode.Unauthorized);
        var blockedReset = await SubmitReset(client, resetLimitEmail, resetPassword, resetLimitCode,
            Guid.NewGuid(), resetLimitDevice);
        Check(blockedReset, HttpStatusCode.TooManyRequests);
        AssertLimited(blockedReset);

        // Change password while logged in: verify current password, keep this session, revoke others.
        await ResetAuthRateState(db);
        const string changeEmail = "account-change@example.test";
        const string changeNewPassword = "Change-Password-2026!";
        await InsertPasswordUser(db, hasher, changeEmail, "改密用户");
        var currentDevice = Guid.NewGuid();
        var otherDevice = Guid.NewGuid();
        var currentLogin = await LoginPassword(client, changeEmail, Password, currentDevice);
        Check(currentLogin, HttpStatusCode.OK);
        var currentTokens = await currentLogin.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Current change-password session missing.");
        var otherLogin = await LoginPassword(client, changeEmail, Password, otherDevice);
        Check(otherLogin, HttpStatusCode.OK);
        var otherTokens = await otherLogin.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Other change-password session missing.");

        Check(await SubmitChange(client, null, Password, changeNewPassword, Guid.NewGuid(), currentDevice),
            HttpStatusCode.Unauthorized);
        var wrongCurrent = await SubmitChange(client, currentTokens.AccessToken, "Wrong-Current-2026!",
            changeNewPassword, Guid.NewGuid(), currentDevice);
        Check(wrongCurrent, HttpStatusCode.Unauthorized);
        await AssertErrorCode(wrongCurrent, "INVALID_CURRENT_PASSWORD");
        Check(await SubmitChange(client, currentTokens.AccessToken, Password, "short-pass",
            Guid.NewGuid(), currentDevice), HttpStatusCode.UnprocessableEntity);

        var changeKey = Guid.NewGuid();
        var changed = await SubmitChange(client, currentTokens.AccessToken, Password, changeNewPassword,
            changeKey, currentDevice);
        Check(changed, HttpStatusCode.OK);
        var changedBody = await changed.Content.ReadFromJsonAsync<ChangePasswordResponse>()
            ?? throw new InvalidOperationException("Change password response missing.");
        if (changedBody.User.Email != changeEmail)
            throw new InvalidOperationException("Change password profile mismatch.");
        var changedStored = await UserCredentials(db, changeEmail);
        if (changedStored?.Hash is null || !hasher.Verify(changeNewPassword, changedStored.Value.Hash) ||
            hasher.Verify(Password, changedStored.Value.Hash))
            throw new InvalidOperationException("Change password did not replace the Argon2id hash.");
        var otherHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(otherTokens.RefreshToken)));
        var currentHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(currentTokens.RefreshToken)));
        if (await Scalar(db, "SELECT count(*) FROM device_sessions WHERE refresh_token_hash=$1 AND revoked_at IS NOT NULL", otherHash) != 1 ||
            await Scalar(db, "SELECT count(*) FROM device_sessions WHERE refresh_token_hash=$1 AND revoked_at IS NULL", currentHash) != 1)
            throw new InvalidOperationException("Change password session revocation boundary failed.");
        using (var otherNotes = await AuthorizedGet(client, "/notes", otherTokens.AccessToken))
            Check(otherNotes, HttpStatusCode.Unauthorized);
        Check(await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(otherTokens.RefreshToken)),
            HttpStatusCode.Unauthorized);
        using (var currentNotes = await AuthorizedGet(client, "/notes", currentTokens.AccessToken))
            Check(currentNotes, HttpStatusCode.OK);
        var currentRefresh = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(currentTokens.RefreshToken));
        Check(currentRefresh, HttpStatusCode.OK);

        var changeReplay = await SubmitChange(client, currentTokens.AccessToken, Password, changeNewPassword,
            changeKey, currentDevice);
        Check(changeReplay, HttpStatusCode.OK);
        var changeReplayBody = await changeReplay.Content.ReadFromJsonAsync<ChangePasswordResponse>()
            ?? throw new InvalidOperationException("Change password replay response missing.");
        if (changeReplayBody.User.Id != changedBody.User.Id)
            throw new InvalidOperationException("Change password idempotent replay mismatch.");
        Check(await SubmitChange(client, currentTokens.AccessToken, Password, "Another-Change-Pass-2026!",
            changeKey, currentDevice), HttpStatusCode.Conflict);
        Check(await LoginPassword(client, changeEmail, Password, Guid.NewGuid()), HttpStatusCode.Unauthorized);
        Check(await LoginPassword(client, changeEmail, changeNewPassword, Guid.NewGuid()), HttpStatusCode.OK);

        // Change-password failure rate limit is independent per email/device/IP bucket.
        await Execute(db, "DELETE FROM auth_login_failures");
        const string changeLimitEmail = "account-change-limit@example.test";
        await InsertPasswordUser(db, hasher, changeLimitEmail, "改密限流");
        var changeLimitDevice = Guid.NewGuid();
        var limitLogin = await LoginPassword(client, changeLimitEmail, Password, changeLimitDevice);
        Check(limitLogin, HttpStatusCode.OK);
        var limitTokens = await limitLogin.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Change limit session missing.");
        for (var attempt = 0; attempt < 5; attempt++)
            Check(await SubmitChange(client, limitTokens.AccessToken, "Wrong-Current-2026!",
                changeNewPassword, Guid.NewGuid(), changeLimitDevice), HttpStatusCode.Unauthorized);
        var blockedChange = await SubmitChange(client, limitTokens.AccessToken, Password, changeNewPassword,
            Guid.NewGuid(), changeLimitDevice);
        Check(blockedChange, HttpStatusCode.TooManyRequests);
        AssertLimited(blockedChange);

        // Change email: verify current password and code sent to the new address; keep current session.
        await ResetAuthRateState(db);
        const string changeEmailOld = "account-email-change@example.test";
        const string changeEmailNew = "account-email-new@example.test";
        const string changeEmailTaken = "account-email-taken@example.test";
        await InsertPasswordUser(db, hasher, changeEmailOld, "改邮箱用户");
        await InsertPasswordUser(db, hasher, changeEmailTaken, "已占用邮箱");
        var emailCurrentDevice = Guid.NewGuid();
        var emailOtherDevice = Guid.NewGuid();
        var emailCurrentLogin = await LoginPassword(client, changeEmailOld, Password, emailCurrentDevice);
        Check(emailCurrentLogin, HttpStatusCode.OK);
        var emailCurrentTokens = await emailCurrentLogin.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Current change-email session missing.");
        var emailOtherLogin = await LoginPassword(client, changeEmailOld, Password, emailOtherDevice);
        Check(emailOtherLogin, HttpStatusCode.OK);
        var emailOtherTokens = await emailOtherLogin.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Other change-email session missing.");

        var wrongEmailPassword = await SubmitEmailChangeChallenge(client, emailCurrentTokens.AccessToken,
            changeEmailNew, "Wrong-Current-2026!", Guid.NewGuid(), emailCurrentDevice);
        Check(wrongEmailPassword, HttpStatusCode.Unauthorized);
        await AssertErrorCode(wrongEmailPassword, "INVALID_CURRENT_PASSWORD");
        var takenEmail = await SubmitEmailChangeChallenge(client, emailCurrentTokens.AccessToken,
            changeEmailTaken, Password, Guid.NewGuid(), emailCurrentDevice);
        Check(takenEmail, HttpStatusCode.Conflict);
        await AssertErrorCode(takenEmail, "EMAIL_UNAVAILABLE");
        Check(await SubmitEmailChangeChallenge(client, null, changeEmailNew, Password,
            Guid.NewGuid(), emailCurrentDevice), HttpStatusCode.Unauthorized);

        var emailChallengeKey = Guid.NewGuid();
        Check(await SubmitEmailChangeChallenge(client, emailCurrentTokens.AccessToken, changeEmailNew,
            Password, emailChallengeKey, emailCurrentDevice), HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) ||
            !sender.Codes.TryGetValue((changeEmailNew, AuthEmailPurposes.EmailChange), out var emailChangeCode))
            throw new InvalidOperationException("Email change code was not delivered to the new address.");
        Check(await SubmitEmailChangeChallenge(client, emailCurrentTokens.AccessToken, changeEmailNew,
            Password, emailChallengeKey, emailCurrentDevice), HttpStatusCode.Accepted);
        if (await Dispatch(factory, sender))
            throw new InvalidOperationException("Email change challenge replay queued duplicate mail.");

        Check(await SubmitEmailChange(client, emailCurrentTokens.AccessToken, changeEmailNew,
            Password, "000000", Guid.NewGuid(), emailCurrentDevice), HttpStatusCode.Unauthorized);
        if (await Scalar(db, "SELECT attempts FROM auth_login_challenges WHERE email=$1 AND purpose='email_change'", changeEmailNew) != 1)
            throw new InvalidOperationException("Wrong email-change code did not increment attempts.");

        var emailChangeKey = Guid.NewGuid();
        var emailChanged = await SubmitEmailChange(client, emailCurrentTokens.AccessToken, changeEmailNew,
            Password, emailChangeCode, emailChangeKey, emailCurrentDevice);
        Check(emailChanged, HttpStatusCode.OK);
        var emailChangedBody = await emailChanged.Content.ReadFromJsonAsync<ChangeEmailResponse>()
            ?? throw new InvalidOperationException("Change email response missing.");
        if (emailChangedBody.User.Email != changeEmailNew || emailChangedBody.User.Nickname != "改邮箱用户")
            throw new InvalidOperationException("Change email profile mismatch.");
        if (await Scalar(db, "SELECT count(*) FROM users WHERE email=$1 AND deleted_at IS NULL", changeEmailOld) != 0 ||
            await Scalar(db, "SELECT count(*) FROM users WHERE email=$1 AND deleted_at IS NULL", changeEmailNew) != 1)
            throw new InvalidOperationException("Change email did not move the account email.");
        var emailNewStored = await UserCredentials(db, changeEmailNew);
        if (emailNewStored?.Hash is null || !hasher.Verify(Password, emailNewStored.Value.Hash) ||
            emailNewStored.Value.VerifiedAt is null)
            throw new InvalidOperationException("Change email did not preserve the credential and verify email.");
        var emailOtherHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(emailOtherTokens.RefreshToken)));
        var emailCurrentHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(emailCurrentTokens.RefreshToken)));
        if (await Scalar(db, "SELECT count(*) FROM device_sessions WHERE refresh_token_hash=$1 AND revoked_at IS NOT NULL", emailOtherHash) != 1 ||
            await Scalar(db, "SELECT count(*) FROM device_sessions WHERE refresh_token_hash=$1 AND revoked_at IS NULL", emailCurrentHash) != 1)
            throw new InvalidOperationException("Change email session revocation boundary failed.");
        using (var otherNotes = await AuthorizedGet(client, "/notes", emailOtherTokens.AccessToken))
            Check(otherNotes, HttpStatusCode.Unauthorized);
        using (var currentNotes = await AuthorizedGet(client, "/notes", emailCurrentTokens.AccessToken))
            Check(currentNotes, HttpStatusCode.OK);
        if (await Scalar(db, "SELECT count(*) FROM auth_login_challenges WHERE email=$1 AND purpose='email_change' AND consumed_at IS NOT NULL", changeEmailNew) != 1 ||
            await Scalar(db, "SELECT count(*) FROM auth_email_change_results WHERE request_key=$1", emailChangeKey) != 1)
            throw new InvalidOperationException("Change email side effects are incomplete.");

        var emailReplay = await SubmitEmailChange(client, emailCurrentTokens.AccessToken, changeEmailNew,
            Password, emailChangeCode, emailChangeKey, emailCurrentDevice);
        Check(emailReplay, HttpStatusCode.OK);
        var emailReplayBody = await emailReplay.Content.ReadFromJsonAsync<ChangeEmailResponse>()
            ?? throw new InvalidOperationException("Change email replay response missing.");
        if (emailReplayBody.User.Id != emailChangedBody.User.Id || emailReplayBody.User.Email != changeEmailNew)
            throw new InvalidOperationException("Change email idempotent replay mismatch.");
        Check(await SubmitEmailChange(client, emailCurrentTokens.AccessToken, "account-email-another@example.test",
            Password, emailChangeCode, emailChangeKey, emailCurrentDevice), HttpStatusCode.Conflict);
        Check(await LoginPassword(client, changeEmailOld, Password, Guid.NewGuid()), HttpStatusCode.Unauthorized);
        Check(await LoginPassword(client, changeEmailNew, Password, Guid.NewGuid()), HttpStatusCode.OK);

        // Email-change challenge current-password failures are rate limited.
        await Execute(db, "DELETE FROM auth_login_failures");
        const string emailLimitOld = "account-email-change-limit@example.test";
        await InsertPasswordUser(db, hasher, emailLimitOld, "改邮箱限流");
        var emailLimitLogin = await LoginPassword(client, emailLimitOld, Password, Guid.NewGuid());
        Check(emailLimitLogin, HttpStatusCode.OK);
        var emailLimitTokens = await emailLimitLogin.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Email change limit session missing.");
        var emailChangeLimitDevice = Guid.NewGuid();
        for (var attempt = 0; attempt < 5; attempt++)
            Check(await SubmitEmailChangeChallenge(client, emailLimitTokens.AccessToken,
                $"account-email-limit-{attempt}@example.test", "Wrong-Current-2026!",
                Guid.NewGuid(), emailChangeLimitDevice), HttpStatusCode.Unauthorized);
        var blockedEmailChange = await SubmitEmailChangeChallenge(client, emailLimitTokens.AccessToken,
            "account-email-limit-final@example.test", Password, Guid.NewGuid(), emailChangeLimitDevice);
        Check(blockedEmailChange, HttpStatusCode.TooManyRequests);
        AssertLimited(blockedEmailChange);

        Console.WriteLine("PASS: change password current-password check, other-session revocation, idempotency and rate limits");
        Console.WriteLine("PASS: change email verification, other-session revocation, idempotency and challenge rate limits");
        Console.WriteLine("PASS: email registration, idempotency, Argon2id, password login, legacy code boundary, sliding refresh and auth rate limits");
        Console.WriteLine("PASS: password reset for legacy accounts, session revocation, idempotency replay and reset rate limits");
    }

    private static async Task ResetAuthRateState(NpgsqlConnection db)
    {
        await Execute(db, "DELETE FROM auth_email_outbox");
        await Execute(db, "DELETE FROM auth_login_challenges");
        await Execute(db, "DELETE FROM auth_login_failures");
        await Execute(db, "DELETE FROM auth_registration_results");
        await Execute(db, "DELETE FROM auth_password_reset_results");
        await Execute(db, "DELETE FROM auth_password_change_results");
        await Execute(db, "DELETE FROM auth_email_change_results");
    }

    private static async Task<HttpResponseMessage> Challenge(HttpClient client, string path, string email,
        Guid key, Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path)
        {
            Content = JsonContent.Create(new EmailChallengeRequest(email))
        };
        request.Headers.Add("Idempotency-Key", key.ToString());
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static Task<HttpResponseMessage> SubmitRegister(HttpClient client, string email, string nickname,
        string password, string code, Guid key, Guid deviceId) =>
        Register(client, new RegisterRequest(nickname, email, password, code), key, deviceId);

    private static async Task<HttpResponseMessage> SubmitEmailChangeChallenge(HttpClient client,
        string? accessToken, string newEmail, string currentPassword, Guid key, Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/email/change/challenges")
        {
            Content = JsonContent.Create(new RequestEmailChangeCodeRequest(newEmail, currentPassword))
        };
        if (accessToken is not null)
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        request.Headers.Add("Idempotency-Key", key.ToString());
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> SubmitEmailChange(HttpClient client,
        string? accessToken, string newEmail, string currentPassword, string code, Guid key,
        Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/email/change")
        {
            Content = JsonContent.Create(new ChangeEmailRequest(newEmail, currentPassword, code))
        };
        if (accessToken is not null)
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        request.Headers.Add("Idempotency-Key", key.ToString());
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> SubmitChange(HttpClient client, string? accessToken,
        string currentPassword, string newPassword, Guid? key, Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/password/change")
        {
            Content = JsonContent.Create(new ChangePasswordRequest(currentPassword, newPassword))
        };
        if (accessToken is not null)
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        if (key is not null) request.Headers.Add("Idempotency-Key", key.Value.ToString());
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> SubmitReset(HttpClient client, string email,
        string password, string code, Guid key, Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/password/reset")
        {
            Content = JsonContent.Create(new ResetPasswordRequest(email, password, code))
        };
        request.Headers.Add("Idempotency-Key", key.ToString());
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> Register(HttpClient client, RegisterRequest body,
        Guid key, Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/register")
        {
            Content = JsonContent.Create(body)
        };
        request.Headers.Add("Idempotency-Key", key.ToString());
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> LoginPassword(HttpClient client, string email,
        string password, Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/login")
        {
            Content = JsonContent.Create(new LoginRequest(email, password, "Account PC", "windows"))
        };
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> LoginWithCode(HttpClient client, string email,
        string code, Guid deviceId)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/login/code")
        {
            Content = JsonContent.Create(new CodeLoginRequest(email, code, "Legacy PC", "windows"))
        };
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> AuthorizedGet(HttpClient client, string path, string token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.SendAsync(request);
    }

    private static async Task<bool> Dispatch(AccountFactory factory, ILoginCodeSender sender)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var dispatcher = new LoginEmailDispatcher(scope.ServiceProvider.GetRequiredService<AuthContext>(),
            sender, scope.ServiceProvider.GetRequiredService<LoginCodeCipher>(),
            scope.ServiceProvider.GetRequiredService<TimeProvider>(), NullLogger<LoginEmailDispatcher>.Instance);
        return await dispatcher.DispatchOneAsync(CancellationToken.None);
    }

    private static void AssertJwtLifetime(string token, int expectedSeconds)
    {
        var payload = token.Split('.')[1].Replace('-', '+').Replace('_', '/');
        payload = payload.PadRight(payload.Length + (4 - payload.Length % 4) % 4, '=');
        using var json = JsonDocument.Parse(Convert.FromBase64String(payload));
        if (json.RootElement.GetProperty("exp").GetInt64() -
            json.RootElement.GetProperty("iat").GetInt64() != expectedSeconds)
            throw new InvalidOperationException("Access token lifetime does not match.");
    }

    private static async Task AssertErrorCode(HttpResponseMessage response, string code)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        if (json.RootElement.GetProperty("error").GetProperty("code").GetString() != code ||
            !json.RootElement.TryGetProperty("request_id", out _))
            throw new InvalidOperationException($"Expected error code {code}.");
    }

    private static void AssertLimited(HttpResponseMessage response)
    {
        if (!response.Headers.TryGetValues("Retry-After", out var values) ||
            !int.TryParse(values.SingleOrDefault(), out var seconds) || seconds is < 1 or > 900)
            throw new InvalidOperationException("Rate limit response has no valid Retry-After.");
    }

    private static async Task InsertPasswordUser(NpgsqlConnection db, IPasswordHasher hasher,
        string email, string nickname)
    {
        await Execute(db, """
            INSERT INTO users(id,email,nickname,password_hash,email_verified_at)
            VALUES($1,$2,$3,$4,now())
            """, Guid.NewGuid(), email, nickname, hasher.Hash(Password));
    }

    private static async Task<(string? Hash, DateTime? VerifiedAt)?> UserCredentials(NpgsqlConnection db, string email)
    {
        await using var command = new NpgsqlCommand(
            "SELECT password_hash,email_verified_at FROM users WHERE email=$1 AND deleted_at IS NULL", db);
        command.Parameters.AddWithValue(email);
        await using var reader = await command.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return (reader.IsDBNull(0) ? null : reader.GetString(0),
            reader.IsDBNull(1) ? null : reader.GetDateTime(1));
    }

    private static async Task<(Guid Id, string RefreshHash)> SessionForRefreshHash(NpgsqlConnection db, string hash)
    {
        await using var command = new NpgsqlCommand(
            "SELECT id,refresh_token_hash FROM device_sessions WHERE refresh_token_hash=$1", db);
        command.Parameters.AddWithValue(hash);
        await using var reader = await command.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) throw new InvalidOperationException("Session fixture missing.");
        return (reader.GetGuid(0), reader.GetString(1));
    }

    private static async Task Execute(NpgsqlConnection database, string sql, params object[] values)
    {
        await using var command = new NpgsqlCommand(sql, database);
        foreach (var value in values) command.Parameters.AddWithValue(value);
        await command.ExecuteNonQueryAsync();
    }

    private static async Task<object?> ScalarValue(NpgsqlConnection database, string sql, params object[] values)
    {
        await using var command = new NpgsqlCommand(sql, database);
        foreach (var value in values) command.Parameters.AddWithValue(value);
        return await command.ExecuteScalarAsync();
    }

    private static async Task<long> Scalar(NpgsqlConnection database, string sql, params object[] values) =>
        Convert.ToInt64(await ScalarValue(database, sql, values) ?? -1L);

    private static void Check(HttpResponseMessage response, HttpStatusCode expected)
    {
        if (response.StatusCode != expected)
            throw new InvalidOperationException($"Expected HTTP {(int)expected}, got {(int)response.StatusCode}.");
    }

    private sealed class CaptureSender : ILoginCodeSender
    {
        private readonly Dictionary<(string Email, string Purpose), string> codes = [];
        public IReadOnlyDictionary<(string Email, string Purpose), string> Codes => codes;
        public int SendCount { get; private set; }
        public Task SendAsync(string email, string? nickname, string code, string purpose, CancellationToken ct)
        {
            codes[(email, purpose)] = code;
            SendCount++;
            return Task.CompletedTask;
        }
    }

    private sealed class AccountFactory(ILoginCodeSender sender) : WebApplicationFactory<ApiAssemblyMarker>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseContentRoot(AppContext.BaseDirectory);
            builder.ConfigureTestServices(services => services.AddSingleton(sender));
        }
    }
}