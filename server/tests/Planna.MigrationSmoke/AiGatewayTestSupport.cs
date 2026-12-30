using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Npgsql;
using Planna.Api;
using Planna.Application.Ai;
using Planna.Application.Identity;
using Planna.Infrastructure.Ai;

internal sealed record SseEvent(string Event, string Data);

internal sealed class ScriptedInferenceProvider : IAiInferenceProvider
{
    public string Name { get; init; } = "mock";

    public IReadOnlyList<AiModelDescriptor> Models { get; init; } = [];

    public Func<AiInferenceProviderRequest, CancellationToken, Task<AiInferenceProviderResult>>? CompleteHandler { get; set; }

    public Func<AiInferenceProviderRequest, CancellationToken, IAsyncEnumerable<AiProviderStreamEvent>>? StreamHandler { get; set; }

    public ConcurrentQueue<AiInferenceProviderRequest> Requests { get; } = new();

    public int CompleteCalls;

    public int StreamCalls;

    public Task<AiInferenceProviderResult> CompleteAsync(AiInferenceProviderRequest request, CancellationToken ct)
    {
        Interlocked.Increment(ref CompleteCalls);
        Requests.Enqueue(request);
        return CompleteHandler!(request, ct);
    }

    public IAsyncEnumerable<AiProviderStreamEvent> StreamAsync(AiInferenceProviderRequest request,
        CancellationToken ct)
    {
        Interlocked.Increment(ref StreamCalls);
        Requests.Enqueue(request);
        return StreamHandler!(request, ct);
    }

    public static ScriptedInferenceProvider WithModel(string model = "mock-model") => new()
    {
        Models =
        [
            new AiModelDescriptor(model,
                new AiModelCapabilities(true, false, true, false, 4096, 256, true),
                0.15m, 0.60m, "USD")
        ]
    };
}

internal sealed class CapturingLoggerProvider : ILoggerProvider
{
    public ConcurrentQueue<string> Lines { get; } = new();

    public ILogger CreateLogger(string categoryName) => new CaptureLogger(this, categoryName);

    public void Dispose()
    {
    }

    private sealed class CaptureLogger(CapturingLoggerProvider owner, string category) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            owner.Lines.Enqueue(category + " " + logLevel + " " + formatter(state, exception) +
                                (exception is null ? "" : " " + exception.GetType().Name));
        }
    }
}

internal static class GatewayHttp
{
    public static WebApplicationFactory<ApiAssemblyMarker> CreateFactory(NpgsqlConnection db,
        IReadOnlyDictionary<string, string>? settings = null,
        Action<IServiceCollection>? configureServices = null,
        ILoggerProvider? loggerProvider = null)
    {
        return new WebApplicationFactory<ApiAssemblyMarker>().WithWebHostBuilder(builder =>
        {
            builder.UseContentRoot(AppContext.BaseDirectory);
            builder.UseSetting("PLANNADB_CONNECTION",
                Environment.GetEnvironmentVariable("PLANNADB_CONNECTION") ?? db.ConnectionString);
            builder.UseSetting("JWT_ISSUER", "planna-agt01-test");
            builder.UseSetting("JWT_AUDIENCE", "planna-agt01-test-client");
            builder.UseSetting("JWT_SIGNING_KEY", "local-test-signing-key-32-bytes-minimum-2026");
            builder.UseSetting("AUTH_CODE_PEPPER", "local-test-code-pepper-32-bytes-minimum-2026");
            builder.UseSetting("AUTH_OUTBOX_KEY", Convert.ToBase64String(new byte[32]));
            builder.UseSetting("AI_PROVIDER", "rule_based");
            if (settings is not null)
            {
                foreach (var (key, value) in settings) builder.UseSetting(key, value);
            }
            if (configureServices is not null) builder.ConfigureServices(configureServices);
            if (loggerProvider is not null)
            {
                builder.ConfigureLogging(logging =>
                {
                    logging.ClearProviders();
                    logging.AddProvider(loggerProvider);
                });
            }
        });
    }

    public static IReadOnlyDictionary<string, string> MockSettings(string model = "mock-model") =>
        new Dictionary<string, string>
        {
            ["AI_GATEWAY_PROVIDER"] = "mock",
            ["AI_GATEWAY_MODEL"] = model,
            ["AI_GATEWAY_MODEL_MAX_OUTPUT_TOKENS"] = "512",
            ["AI_GATEWAY_MODEL_CONTEXT_WINDOW"] = "8192",
            ["AI_GATEWAY_MAX_CALLS_PER_DAY"] = "100",
            ["AI_GATEWAY_MAX_TOKENS_PER_DAY"] = "200000",
            ["AI_GATEWAY_MAX_COST_PER_DAY"] = "10",
            ["AI_GATEWAY_TIMEOUT_MS"] = "5000"
        };

    public static string IssueToken(WebApplicationFactory<ApiAssemblyMarker> factory, Guid owner, Guid session)
    {
        var issuer = factory.Services.GetRequiredService<IAccessTokenIssuer>();
        return issuer.Issue(owner, session);
    }

    public static async Task<HttpResponseMessage> SendJsonAsync(HttpClient client, HttpMethod method,
        string path, string? token, string? json, Guid? idempotencyKey = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (json is not null)
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (idempotencyKey is not null) request.Headers.Add("Idempotency-Key", idempotencyKey.Value.ToString());
        return await client.SendAsync(request);
    }

    public static async Task GrantConsentAsync(HttpClient client, string token,
        params string[] gatewayScopes)
    {
        var body = JsonSerializer.Serialize(new
        {
            allowed_scopes = new[] { "task_drafts" },
            gateway_scopes = gatewayScopes
        });
        var response = await SendJsonAsync(client, HttpMethod.Put, "/ai/consent", token, body,
            Guid.NewGuid());
        Check(response, HttpStatusCode.OK);
    }

    public static string InferenceRequest(string purpose, string[] scopes, string dataJson,
        bool stream = false, string? model = "mock-model", string? responseFormat = null,
        string? responseSchema = null, int? maxOutputTokens = null)
    {
        var parts = new List<string>
        {
            "\"purpose\":" + JsonSerializer.Serialize(purpose),
            "\"model\":" + (model is null ? "null" : JsonSerializer.Serialize(model)),
            "\"stream\":" + (stream ? "true" : "false"),
            "\"allowed_scopes\":[" + string.Join(",", scopes.Select(scope => JsonSerializer.Serialize(scope))) + "]",
            "\"data\":" + dataJson
        };
        if (responseFormat is not null)
            parts.Add("\"response_format\":" + JsonSerializer.Serialize(responseFormat));
        if (responseSchema is not null)
            parts.Add("\"response_schema\":" + responseSchema);
        if (maxOutputTokens is not null)
            parts.Add("\"max_output_tokens\":" + maxOutputTokens.Value);
        return "{" + string.Join(",", parts) + "}";
    }

    public static async Task<SseEvent?> ReadSseEventAsync(StreamReader reader, CancellationToken ct)
    {
        string? eventName = null;
        var data = new StringBuilder();
        while (true)
        {
            var line = await reader.ReadLineAsync(ct);
            if (line is null)
                return eventName is null && data.Length == 0 ? null : new SseEvent(eventName ?? "message", data.ToString());
            if (line.Length == 0)
            {
                if (eventName is null && data.Length == 0) continue;
                return new SseEvent(eventName ?? "message", data.ToString());
            }
            if (line.StartsWith("event:", StringComparison.Ordinal)) eventName = line[6..].Trim();
            else if (line.StartsWith("data:", StringComparison.Ordinal)) data.Append(line[5..].TrimStart());
        }
    }

    public static async Task<List<SseEvent>> ReadAllSseAsync(StreamReader reader, CancellationToken ct)
    {
        var events = new List<SseEvent>();
        while (true)
        {
            var item = await ReadSseEventAsync(reader, ct);
            if (item is null) return events;
            events.Add(item);
        }
    }

    public static async Task AssertErrorAsync(HttpResponseMessage response, HttpStatusCode expected, string code)
    {
        Check(response, expected);
        var text = await response.Content.ReadAsStringAsync();
        using var document = JsonDocument.Parse(text);
        var root = document.RootElement;
        if (root.GetProperty("error").GetProperty("code").GetString() != code ||
            !root.TryGetProperty("request_id", out _))
            throw new InvalidOperationException("Expected error " + code + " but got: " + text);
    }

    public static void Check(HttpResponseMessage response, HttpStatusCode expected)
    {
        if (response.StatusCode != expected)
            throw new InvalidOperationException(
                "Expected HTTP " + (int)expected + ", got " + (int)response.StatusCode + ".");
    }

    public static async Task AddSessionAsync(NpgsqlConnection db, Guid owner, Guid id)
    {
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(
            Convert.ToHexString(RandomNumberGenerator.GetBytes(32)))));
        await ExecAsync(db,
            "INSERT INTO device_sessions(id,user_id,device_name,platform,refresh_token_hash) VALUES($1,$2,'Test','windows',$3)",
            id, owner, hash);
    }

    public static async Task ExecAsync(NpgsqlConnection db, string sql, params object[] values)
    {
        await using var command = new NpgsqlCommand(sql, db);
        foreach (var value in values) command.Parameters.AddWithValue(value);
        await command.ExecuteNonQueryAsync();
    }

    public static async Task<long> ScalarAsync(NpgsqlConnection db, string sql, params object[] values)
    {
        await using var command = new NpgsqlCommand(sql, db);
        foreach (var value in values) command.Parameters.AddWithValue(value);
        return (long)(await command.ExecuteScalarAsync() ?? -1L);
    }

    public static Task<long> CountUsageRowsAsync(NpgsqlConnection db, Guid owner) =>
        ScalarAsync(db, "SELECT count(*) FROM ai_gateway_usage WHERE owner_id=$1", owner);

    public static Task<long> CountTasksAsync(NpgsqlConnection db, Guid owner) =>
        ScalarAsync(db, "SELECT count(*) FROM tasks WHERE owner_id=$1 AND deleted_at IS NULL", owner);
}
