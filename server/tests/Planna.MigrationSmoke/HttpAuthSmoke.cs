using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Planna.Api;
using Planna.Application.Identity;
using Planna.Application.Tasks;
using Planna.Infrastructure.Identity;
using Planna.Infrastructure.Persistence;

internal static class HttpAuthSmoke
{
    public static async Task RunAsync(NpgsqlConnection database)
    {
        Environment.SetEnvironmentVariable("JWT_ISSUER", "planna-http-test");
        Environment.SetEnvironmentVariable("JWT_AUDIENCE", "planna-http-test-client");
        Environment.SetEnvironmentVariable("JWT_SIGNING_KEY", "local-test-signing-key-32-bytes-minimum-2026");
        Environment.SetEnvironmentVariable("AUTH_CODE_PEPPER", "local-test-code-pepper-32-bytes-minimum-2026");
        Environment.SetEnvironmentVariable("AUTH_OUTBOX_KEY", Convert.ToBase64String(new byte[32]));
        var sender = new CaptureCodeSender();
        await using var factory = new AuthFactory();
        using var client = factory.CreateClient();
        const string email = "auth-smoke@example.test";
        await Execute(database, "INSERT INTO users(id,email,nickname) VALUES($1,$2,'Legacy')", Guid.NewGuid(), email);
        var key = Guid.NewGuid();

        var challenge = await Challenge(client, email, key);
        Check(challenge, HttpStatusCode.Accepted);
        if (sender.Codes.ContainsKey(email) || !await Dispatch(factory, sender))
            throw new InvalidOperationException("Challenge was not durably queued.");
        if (!sender.Codes.TryGetValue(email, out var code) ||
            sender.Purposes.GetValueOrDefault(email) != AuthEmailPurposes.LoginCode)
            throw new InvalidOperationException("Login code was not sent with the login purpose.");
        Check(await Challenge(client, email, key), HttpStatusCode.Accepted);
        if (sender.SendCount != 1 || await Dispatch(factory, sender))
            throw new InvalidOperationException("Challenge retry sent duplicate mail.");

        var loginDevice = Guid.NewGuid();
        var bad = await Login(client, new CodeLoginRequest(email, "000000", "Test device", "windows"), loginDevice);
        Check(bad, HttpStatusCode.Unauthorized);
        var login = await Login(client, new CodeLoginRequest(email, code, "Test device", "windows"), loginDevice);
        Check(login, HttpStatusCode.OK);
        var tokens = await login.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Missing token response.");
        if (tokens.ExpiresIn != 43_200 || string.IsNullOrWhiteSpace(tokens.AccessToken) ||
            tokens.RefreshToken.Length != 64 || tokens.User.Email != email ||
            tokens.RefreshExpiresAt <= DateTimeOffset.UtcNow.AddDays(29))
            throw new InvalidOperationException("Invalid login tokens or profile.");
        AssertJwtLifetime(tokens.AccessToken, 43_200);
        Check(await Login(client, new CodeLoginRequest(email, code, "Test device", "windows"), loginDevice),
            HttpStatusCode.Unauthorized);

        await Execute(database, """
            UPDATE device_sessions SET refresh_expires_at=now()+interval '1 day'
            WHERE user_id=(SELECT id FROM users WHERE email=$1)
            """, email);
        var refresh = await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken));
        Check(refresh, HttpStatusCode.OK);
        var rotated = await refresh.Content.ReadFromJsonAsync<AuthResponse>()
            ?? throw new InvalidOperationException("Missing rotated tokens.");
        if (rotated.RefreshToken == tokens.RefreshToken || rotated.ExpiresIn != 43_200 ||
            rotated.RefreshExpiresAt <= DateTimeOffset.UtcNow.AddDays(29) ||
            rotated.User.Email != email)
            throw new InvalidOperationException("Refresh token did not rotate or slide for 30 days.");
        Check(await TaskProbe(client, rotated.AccessToken), HttpStatusCode.BadRequest);
        Check(await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken)),
            HttpStatusCode.Unauthorized);
        Check(await TaskProbe(client, rotated.AccessToken), HttpStatusCode.Unauthorized);
        Check(await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(rotated.RefreshToken)),
            HttpStatusCode.Unauthorized);

        // The legacy code flow must never create an account for an unknown email.
        const string unknownEmail = "auth-code-unknown@example.test";
        Check(await Challenge(client, unknownEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) || !sender.Codes.TryGetValue(unknownEmail, out var unknownCode))
            throw new InvalidOperationException("Unknown-email code was not sent.");
        Check(await Login(client, new CodeLoginRequest(unknownEmail, unknownCode, "Test", "windows"),
            Guid.NewGuid()), HttpStatusCode.Unauthorized);
        if (await Scalar(database, "SELECT count(*) FROM users WHERE email=$1 AND deleted_at IS NULL",
                unknownEmail) != 0)
            throw new InvalidOperationException("Code login auto-registered an unknown account.");

        const string failedEmail = "auth-mail-failure@example.test";
        var failureKey = Guid.NewGuid();
        sender.FailuresRemaining = 1;
        Check(await Challenge(client, failedEmail, failureKey), HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) || sender.Codes.ContainsKey(failedEmail))
            throw new InvalidOperationException("Failed delivery was not retained.");
        await using (var pending = new NpgsqlCommand("""
            SELECT count(*) FROM auth_email_outbox AS o
            JOIN auth_login_challenges AS c ON c.id=o.challenge_id
            WHERE c.email=$1 AND o.status='pending' AND o.attempts=1 AND o.ciphertext IS NOT NULL
            """, database))
        {
            pending.Parameters.AddWithValue(failedEmail);
            if ((long)(await pending.ExecuteScalarAsync() ?? 0L) != 1)
                throw new InvalidOperationException("Failed mail lost its encrypted outbox payload.");
        }
        await Execute(database, """
            UPDATE auth_email_outbox SET next_attempt_at=now()-interval '1 second'
            WHERE challenge_id=(SELECT id FROM auth_login_challenges WHERE email=$1)
            """, failedEmail);
        Check(await Challenge(client, failedEmail, failureKey), HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) || !sender.Codes.ContainsKey(failedEmail))
            throw new InvalidOperationException("Challenge could not retry after mail failure.");

        const string crashEmail = "auth-crash-retry@example.test";
        Check(await Challenge(client, crashEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        await Execute(database, """
            UPDATE auth_email_outbox SET status='leased', lease_token=$2,
                lease_until=now()-interval '1 second'
            WHERE challenge_id=(SELECT id FROM auth_login_challenges WHERE email=$1)
            """, crashEmail, Guid.NewGuid());
        if (!await Dispatch(factory, sender) || !sender.Codes.ContainsKey(crashEmail))
            throw new InvalidOperationException("Expired lease was not reclaimed.");

        const string concurrentEmail = "auth-concurrent-dispatch@example.test";
        Check(await Challenge(client, concurrentEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        var beforeConcurrent = sender.SendCount;
        await Task.WhenAll(Dispatch(factory, sender), Dispatch(factory, sender));
        if (sender.SendCount != beforeConcurrent + 1)
            throw new InvalidOperationException("Concurrent dispatch sent the same job twice.");

        const string expiredEmail = "auth-expired-delivery@example.test";
        Check(await Challenge(client, expiredEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        await Execute(database, "UPDATE auth_login_challenges SET expires_at=now()-interval '1 second' WHERE email=$1",
            expiredEmail);
        await Dispatch(factory, sender);
        await using (var expired = new NpgsqlCommand("""
            SELECT count(*) FROM auth_email_outbox AS o
            JOIN auth_login_challenges AS c ON c.id=o.challenge_id
            WHERE c.email=$1 AND o.status='expired' AND o.ciphertext IS NULL
            """, database))
        {
            expired.Parameters.AddWithValue(expiredEmail);
            if ((long)(await expired.ExecuteScalarAsync() ?? 0L) != 1 || sender.Codes.ContainsKey(expiredEmail))
                throw new InvalidOperationException("Expired code was sent or retained.");
        }

        const string tamperedEmail = "auth-tampered-delivery@example.test";
        Check(await Challenge(client, tamperedEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        await Execute(database, """
            UPDATE auth_email_outbox SET ciphertext=set_byte(ciphertext,0,get_byte(ciphertext,0) # 1)
            WHERE challenge_id=(SELECT id FROM auth_login_challenges WHERE email=$1)
            """, tamperedEmail);
        if (!await Dispatch(factory, sender) || sender.Codes.ContainsKey(tamperedEmail))
            throw new InvalidOperationException("Tampered payload was accepted.");
        await AssertOutbox(database, tamperedEmail, "failed", 1);

        const string exhaustedEmail = "auth-retry-exhausted@example.test";
        Check(await Challenge(client, exhaustedEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        sender.FailuresRemaining = 5;
        for (var attempt = 0; attempt < 5; attempt++)
        {
            if (!await Dispatch(factory, sender))
                throw new InvalidOperationException("Retry job disappeared early.");
            await Execute(database, """
                UPDATE auth_email_outbox SET next_attempt_at=now()-interval '1 second'
                WHERE challenge_id=(SELECT id FROM auth_login_challenges WHERE email=$1)
                """, exhaustedEmail);
        }
        await AssertOutbox(database, exhaustedEmail, "failed", 5);

        const string lockedEmail = "auth-attempts@example.test";
        await Execute(database, "INSERT INTO users(id,email) VALUES($1,$2)", Guid.NewGuid(), lockedEmail);
        Check(await Challenge(client, lockedEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender)) throw new InvalidOperationException("Attempt-limit code was not sent.");
        var lockedDevice = Guid.NewGuid();
        for (var attempt = 0; attempt < 5; attempt++)
            Check(await Login(client, new CodeLoginRequest(lockedEmail, "000000", "Test", "windows"), lockedDevice),
                HttpStatusCode.Unauthorized);
        Check(await Login(client, new CodeLoginRequest(lockedEmail, sender.Codes[lockedEmail], "Test", "windows"),
            lockedDevice), HttpStatusCode.Unauthorized);

        if (await Scalar(database, "SELECT count(*) FROM users WHERE email=$1 AND deleted_at IS NULL", email) != 1 ||
            await Scalar(database, "SELECT count(*) FROM users WHERE email=$1 AND deleted_at IS NULL", unknownEmail) != 0)
            throw new InvalidOperationException("Code login account creation boundary failed.");
        await LoginFailureLimitChecks(client, database, factory, sender);
        await RateLimitChecks(client, database);
        Console.WriteLine("PASS: legacy code login, durable mail retry/crash/concurrency/expiry/tamper, sliding 30d refresh rotation and 12h access revocation");
    }

    private static async Task<bool> Dispatch(AuthFactory factory, ILoginCodeSender sender)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var dispatcher = new LoginEmailDispatcher(scope.ServiceProvider.GetRequiredService<AuthContext>(),
            sender, scope.ServiceProvider.GetRequiredService<LoginCodeCipher>(),
            scope.ServiceProvider.GetRequiredService<TimeProvider>(), NullLogger<LoginEmailDispatcher>.Instance);
        return await dispatcher.DispatchOneAsync(CancellationToken.None);
    }

    private static async Task<long> Scalar(NpgsqlConnection database, string sql, params object[] values)
    {
        await using var command = new NpgsqlCommand(sql, database);
        foreach (var value in values) command.Parameters.AddWithValue(value);
        return (long)(await command.ExecuteScalarAsync() ?? -1L);
    }

    private static async Task Execute(NpgsqlConnection database, string sql, params object[] values)
    {
        await using var command = new NpgsqlCommand(sql, database);
        foreach (var value in values) command.Parameters.AddWithValue(value);
        await command.ExecuteNonQueryAsync();
    }

    private static void AssertJwtLifetime(string token, int expectedSeconds)
    {
        var payload = token.Split('.')[1].Replace('-', '+').Replace('_', '/');
        payload = payload.PadRight(payload.Length + (4 - payload.Length % 4) % 4, '=');
        using var json = System.Text.Json.JsonDocument.Parse(Convert.FromBase64String(payload));
        if (json.RootElement.GetProperty("exp").GetInt64() -
            json.RootElement.GetProperty("iat").GetInt64() != expectedSeconds)
            throw new InvalidOperationException("Access token lifetime does not match.");
    }

    private static async Task AssertOutbox(NpgsqlConnection database, string email, string status, int attempts)
    {
        await using var command = new NpgsqlCommand("""
            SELECT count(*) FROM auth_email_outbox AS o
            JOIN auth_login_challenges AS c ON c.id=o.challenge_id
            WHERE c.email=$1 AND o.status=$2 AND o.attempts=$3 AND o.ciphertext IS NULL
            """, database);
        command.Parameters.AddWithValue(email);
        command.Parameters.AddWithValue(status);
        command.Parameters.AddWithValue(attempts);
        if ((long)(await command.ExecuteScalarAsync() ?? 0L) != 1)
            throw new InvalidOperationException("Terminal outbox job retained a code.");
    }

    private static async Task<HttpResponseMessage> TaskProbe(HttpClient client, string accessToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/tasks")
        {
            Content = JsonContent.Create(new CreateTaskRequest(Guid.NewGuid(), Guid.NewGuid(),
                "Probe", null, 0, null, null, null, false, "Asia/Shanghai", null))
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return await client.SendAsync(request);
    }

    private static async Task RateLimitChecks(HttpClient client, NpgsqlConnection database)
    {
        Check(await Challenge(client, "invalid-device@example.test", Guid.NewGuid(), Guid.Empty),
            HttpStatusCode.BadRequest);
        var device = Guid.NewGuid();
        var firstKey = Guid.NewGuid();
        for (var i = 0; i < 5; i++)
            Check(await Challenge(client, $"device-limit-{i}@example.test",
                i == 0 ? firstKey : Guid.NewGuid(), device), HttpStatusCode.Accepted);
        var deviceBlocked = await Challenge(client, "device-limit-blocked@example.test", Guid.NewGuid(), device);
        AssertLimited(deviceBlocked);
        Check(await Challenge(client, "device-limit-0@example.test", firstKey, device),
            HttpStatusCode.Accepted);

        for (var i = 0; i < 3; i++)
            Check(await Challenge(client, "email-limit@example.test", Guid.NewGuid(), Guid.NewGuid()),
                HttpStatusCode.Accepted);
        AssertLimited(await Challenge(client, "email-limit@example.test", Guid.NewGuid(), Guid.NewGuid()));

        await using var count = new NpgsqlCommand("""
            SELECT count(*) FROM auth_login_challenges
            WHERE ip_hash IS NOT NULL AND created_at > now() - interval '15 minutes'
            """, database);
        var existing = (long)(await count.ExecuteScalarAsync() ?? -1L);
        if (existing > 18) throw new InvalidOperationException("IP limit fixture exceeded its setup budget.");
        for (var i = existing; i < 18; i++)
            Check(await Challenge(client, $"ip-limit-{i}@example.test", Guid.NewGuid(),
                Guid.NewGuid(), $"203.0.113.{i}"), HttpStatusCode.Accepted);
        var concurrent = await Task.WhenAll(Enumerable.Range(0, 3).Select(i =>
            Challenge(client, $"ip-concurrent-{i}@example.test", Guid.NewGuid(),
                Guid.NewGuid(), $"203.0.113.{i + 30}")));
        if (concurrent.Count(x => x.StatusCode == HttpStatusCode.Accepted) != 2 ||
            concurrent.Count(x => x.StatusCode == HttpStatusCode.TooManyRequests) != 1)
            throw new InvalidOperationException("Concurrent IP requests exceeded the shared limit.");
        AssertLimited(concurrent.Single(x => x.StatusCode == HttpStatusCode.TooManyRequests));
        Console.WriteLine("PASS: email, device and IP challenge limits, retry header, idempotent replay and concurrent cap");
    }

    private static async Task LoginFailureLimitChecks(HttpClient client, NpgsqlConnection database,
        AuthFactory factory, CaptureCodeSender sender)
    {
        var invalid = new CodeLoginRequest("unknown-login@example.test", "000000", "Test", "windows");
        Check(await Login(client, invalid, Guid.Empty), HttpStatusCode.BadRequest);
        const string validEmail = "login-limit-valid@example.test";
        await Execute(database, "INSERT INTO users(id,email) VALUES($1,$2)", Guid.NewGuid(), validEmail);
        Check(await Challenge(client, validEmail, Guid.NewGuid()), HttpStatusCode.Accepted);
        if (!await Dispatch(factory, sender) || !sender.Codes.TryGetValue(validEmail, out var validCode))
            throw new InvalidOperationException("Login limit fixture code was not sent.");

        var device = Guid.NewGuid();
        for (var i = 0; i < 10; i++)
            Check(await Login(client, invalid with { Email = $"unknown-login-{i}@example.test" }, device),
                HttpStatusCode.Unauthorized);
        AssertLimited(await Login(client, invalid, device));
        AssertLimited(await Login(client, new CodeLoginRequest(validEmail, validCode, "Test", "windows"), device));
        Check(await Login(client, new CodeLoginRequest(validEmail, validCode, "Test", "windows"), Guid.NewGuid()),
            HttpStatusCode.OK);

        await using var count = new NpgsqlCommand("""
            SELECT count(*) FROM auth_login_failures
            WHERE created_at > now() - interval '15 minutes'
            """, database);
        var existing = (long)(await count.ExecuteScalarAsync() ?? -1L);
        if (existing > 38) throw new InvalidOperationException("Login IP limit fixture exceeded its setup budget.");
        for (var i = existing; i < 38; i++)
            Check(await Login(client, invalid with { Email = $"ip-login-{i}@example.test" }, Guid.NewGuid(),
                $"203.0.113.{i}"), HttpStatusCode.Unauthorized);
        var concurrent = await Task.WhenAll(Enumerable.Range(0, 3).Select(i =>
            Login(client, invalid with { Email = $"ip-login-concurrent-{i}@example.test" }, Guid.NewGuid(),
                $"203.0.113.{i + 50}")));
        if (concurrent.Count(x => x.StatusCode == HttpStatusCode.Unauthorized) != 2 ||
            concurrent.Count(x => x.StatusCode == HttpStatusCode.TooManyRequests) != 1)
            throw new InvalidOperationException("Concurrent login failures exceeded the IP limit.");
        AssertLimited(concurrent.Single(x => x.StatusCode == HttpStatusCode.TooManyRequests));
        Console.WriteLine("PASS: login failure device/IP limits, successful code preservation and concurrent cap");
    }

    private static void AssertLimited(HttpResponseMessage response)
    {
        Check(response, HttpStatusCode.TooManyRequests);
        if (!response.Headers.TryGetValues("Retry-After", out var values) ||
            !int.TryParse(values.SingleOrDefault(), out var seconds) || seconds is < 1 or > 900)
            throw new InvalidOperationException("Rate limit response has no valid Retry-After.");
    }

    private static async Task<HttpResponseMessage> Challenge(HttpClient client, string email, Guid key,
        Guid? deviceId = null, string? forwardedFor = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/login/code/challenges")
        {
            Content = JsonContent.Create(new EmailChallengeRequest(email))
        };
        request.Headers.Add("Idempotency-Key", key.ToString());
        request.Headers.Add("X-Device-Id", (deviceId ?? key).ToString());
        if (forwardedFor is not null) request.Headers.Add("X-Forwarded-For", forwardedFor);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> Login(HttpClient client, CodeLoginRequest body,
        Guid deviceId, string? forwardedFor = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/login/code")
        {
            Content = JsonContent.Create(body)
        };
        request.Headers.Add("X-Device-Id", deviceId.ToString());
        if (forwardedFor is not null) request.Headers.Add("X-Forwarded-For", forwardedFor);
        return await client.SendAsync(request);
    }

    private static void Check(HttpResponseMessage response, HttpStatusCode expected)
    {
        if (response.StatusCode != expected)
            throw new InvalidOperationException($"Expected HTTP {(int)expected}, got {(int)response.StatusCode}.");
    }

    private sealed class CaptureCodeSender : ILoginCodeSender
    {
        public Dictionary<string, string> Codes { get; } = [];
        public Dictionary<string, string> Purposes { get; } = [];
        public int SendCount { get; private set; }
        public int FailuresRemaining { get; set; }
        public Task SendAsync(string email, string? nickname, string code, string purpose, CancellationToken ct)
        {
            if (FailuresRemaining > 0)
            {
                FailuresRemaining--;
                throw new InvalidOperationException("Synthetic mail failure.");
            }
            Codes[email] = code;
            Purposes[email] = purpose;
            SendCount++;
            return Task.CompletedTask;
        }
    }

    private sealed class AuthFactory : WebApplicationFactory<ApiAssemblyMarker>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseContentRoot(AppContext.BaseDirectory);
        }
    }
}