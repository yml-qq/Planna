using System.Globalization;
using Microsoft.Extensions.Configuration;
using Planna.Application.Ai;

namespace Planna.Infrastructure.Ai;

public readonly record struct SecretValue(string Value)
{
    public bool IsEmpty => string.IsNullOrEmpty(Value);

    public override string ToString() => IsEmpty ? "" : "[redacted]";
}

public sealed class AiGatewayOptions
{
    public const string PolicyVersion = "agt-01-v1";

    public string Provider { get; init; } = "none";
    public string BaseUrl { get; init; } = "";
    public SecretValue ApiKey { get; init; }
    public string Model { get; init; } = "planna-default";
    public bool StructuredOutput { get; init; } = true;
    public bool ToolCalling { get; init; }
    public bool Streaming { get; init; } = true;
    public bool Vision { get; init; }
    public bool UsageReporting { get; init; } = true;
    public int ContextWindow { get; init; } = 8192;
    public int MaxOutputTokens { get; init; } = 1024;
    public decimal InputCostPerMillion { get; init; } = 0.15m;
    public decimal OutputCostPerMillion { get; init; } = 0.60m;
    public string Currency { get; init; } = "USD";
    public int MaxCallsPerDay { get; init; } = 50;
    public int MaxTokensPerDay { get; init; } = 50000;
    public decimal MaxCostPerDay { get; init; } = 1.00m;
    public int TimeoutMs { get; init; } = 15000;

    public bool Enabled => Provider is "mock" or "openai_compatible";

    public AiModelDescriptor ModelDescriptor => new(
        Model,
        new AiModelCapabilities(StructuredOutput, ToolCalling, Streaming, Vision, ContextWindow, MaxOutputTokens, UsageReporting),
        InputCostPerMillion, OutputCostPerMillion, Currency);

    public IReadOnlyList<AiModelDescriptor> ModelDescriptors => Enabled ? [ModelDescriptor] : [];

    public AiModelDescriptor? FindModel(string? requested)
    {
        if (!Enabled) return null;
        if (string.IsNullOrWhiteSpace(requested) ||
            string.Equals(requested.Trim(), "default", StringComparison.OrdinalIgnoreCase))
            return ModelDescriptor;
        return string.Equals(requested.Trim(), Model, StringComparison.Ordinal) ? ModelDescriptor : null;
    }

    public static AiGatewayOptions FromConfiguration(IConfiguration configuration)
    {
        var provider = (configuration["AI_GATEWAY_PROVIDER"] ?? "none").Trim().ToLowerInvariant();
        if (provider is not ("none" or "mock" or "openai_compatible"))
            throw new InvalidOperationException(
                "AI_GATEWAY_PROVIDER must be none, mock or openai_compatible.");

        var model = configuration["AI_GATEWAY_MODEL"]?.Trim();
        if (string.IsNullOrEmpty(model))
        {
            if (provider == "openai_compatible")
                throw new InvalidOperationException("AI_GATEWAY_MODEL is required for openai_compatible gateway.");
            model = provider == "mock" ? "mock-default" : "none";
        }

        var baseUrl = configuration["AI_GATEWAY_BASE_URL"]?.Trim() ?? "";
        if (provider == "openai_compatible")
        {
            if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                throw new InvalidOperationException(
                    "AI_GATEWAY_BASE_URL must be an absolute http(s) URL for openai_compatible gateway.");
        }

        var contextWindow = ReadInt(configuration, "AI_GATEWAY_MODEL_CONTEXT_WINDOW", 8192, 256, 2_000_000);
        var maxOutput = ReadInt(configuration, "AI_GATEWAY_MODEL_MAX_OUTPUT_TOKENS", 1024, 1, 1_000_000);
        if (maxOutput > contextWindow)
            throw new InvalidOperationException(
                "AI_GATEWAY_MODEL_MAX_OUTPUT_TOKENS cannot exceed AI_GATEWAY_MODEL_CONTEXT_WINDOW.");
        var currency = (configuration["AI_GATEWAY_CURRENCY"] ?? "USD").Trim().ToUpperInvariant();
        if (currency.Length != 3 || currency.Any(c => c is < 'A' or > 'Z'))
            throw new InvalidOperationException("AI_GATEWAY_CURRENCY must be a 3-letter ISO code.");

        return new AiGatewayOptions
        {
            Provider = provider,
            BaseUrl = baseUrl,
            ApiKey = new SecretValue(configuration["AI_GATEWAY_API_KEY"] ?? ""),
            Model = model,
            StructuredOutput = ReadBool(configuration, "AI_GATEWAY_MODEL_STRUCTURED_OUTPUT", true),
            ToolCalling = ReadBool(configuration, "AI_GATEWAY_MODEL_TOOL_CALLING", false),
            Streaming = ReadBool(configuration, "AI_GATEWAY_MODEL_STREAMING", true),
            Vision = ReadBool(configuration, "AI_GATEWAY_MODEL_VISION", false),
            UsageReporting = ReadBool(configuration, "AI_GATEWAY_MODEL_USAGE_REPORTING", true),
            ContextWindow = contextWindow,
            MaxOutputTokens = maxOutput,
            InputCostPerMillion = ReadDecimal(
                configuration, "AI_GATEWAY_MODEL_INPUT_COST_PER_MILLION", 0.15m),
            OutputCostPerMillion = ReadDecimal(
                configuration, "AI_GATEWAY_MODEL_OUTPUT_COST_PER_MILLION", 0.60m),
            Currency = currency,
            MaxCallsPerDay = ReadInt(configuration, "AI_GATEWAY_MAX_CALLS_PER_DAY", 50, 1, 1_000_000),
            MaxTokensPerDay = ReadInt(configuration, "AI_GATEWAY_MAX_TOKENS_PER_DAY", 50_000, 1, 100_000_000),
            MaxCostPerDay = ReadDecimal(configuration, "AI_GATEWAY_MAX_COST_PER_DAY", 1.00m),
            TimeoutMs = ReadInt(configuration, "AI_GATEWAY_TIMEOUT_MS", 15000, 100, 120_000)
        };
    }

    public AiGatewayModelView ToModelView(AiModelDescriptor model) => new(
        model.Id,
        new AiGatewayModelCapabilitiesView(
            model.Capabilities.StructuredOutput,
            model.Capabilities.ToolCalling,
            model.Capabilities.Streaming,
            model.Capabilities.Vision,
            model.Capabilities.ContextWindow,
            model.Capabilities.MaxOutputTokens,
            model.Capabilities.UsageReporting),
        model.InputCostPerMillion,
        model.OutputCostPerMillion,
        model.Currency);

    public AiGatewayLimitsView ToLimitsView() => new(
        "admission", MaxCallsPerDay, MaxTokensPerDay, MaxCostPerDay, Currency, TimeoutMs);

    public IReadOnlyList<AiGatewayModelView> ToModelViews() =>
        ModelDescriptors.Select(ToModelView).ToList();

    public static IReadOnlyList<AiGatewayDataCategoryView> DataCategories { get; } =
    [
        new("user_input", AiGatewayScopes.InputCurrent, 1, 10000),
        new("task_projection", AiGatewayScopes.TasksRead, 50, 500),
        new("note_content", AiGatewayScopes.NotesContent, 10, 20000),
        new("calendar_free_slots", AiGatewayScopes.CalendarRead, 100, 0)
    ];

    private static int ReadInt(IConfiguration configuration, string key, int fallback, int min, int max)
    {
        var raw = configuration[key];
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        if (!int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) ||
            value < min || value > max)
            throw new InvalidOperationException($"{key} must be an integer between {min} and {max}.");
        return value;
    }

    private static decimal ReadDecimal(IConfiguration configuration, string key, decimal fallback)
    {
        var raw = configuration[key];
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        if (!decimal.TryParse(raw, NumberStyles.Number, CultureInfo.InvariantCulture, out var value) ||
            value < 0 || value > 1_000_000m)
            throw new InvalidOperationException($"{key} must be a non-negative decimal.");
        return value;
    }

    private static bool ReadBool(IConfiguration configuration, string key, bool fallback)
    {
        var raw = configuration[key];
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        if (bool.TryParse(raw, out var value)) return value;
        if (raw is "1" or "0") return raw == "1";
        throw new InvalidOperationException($"{key} must be true or false.");
    }
}
