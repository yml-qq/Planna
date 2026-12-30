using System.Text.Json;
using System.Text.Json.Serialization;

namespace Planna.Application.Ai;

public static class AiGatewayScopes
{
    public const string InputCurrent = "input.current";
    public const string TasksRead = "tasks.read";
    public const string CalendarRead = "calendar.read";
    public const string NotesContent = "notes.content";
    public const string GoalsRead = "goals.read";

    public static readonly IReadOnlyList<string> Allowed =
        [InputCurrent, TasksRead, CalendarRead, NotesContent, GoalsRead];

    public static bool IsKnown(string scope) => Allowed.Contains(scope);
}

public static class AiGatewayPurposes
{
    public static readonly IReadOnlyList<string> Allowed =
        ["task_capture", "task_breakdown", "note_summary", "plan_preview"];

    public static bool IsKnown(string purpose) => Allowed.Contains(purpose);
}

public static class AiGatewayResponseFormats
{
    public const string JsonObject = "json_object";
    public const string Text = "text";

    public static bool IsKnown(string value) => value is JsonObject or Text;
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AiGatewayInferenceRequest(
    [property: JsonPropertyName("purpose")] string? Purpose,
    [property: JsonPropertyName("model")] string? Model,
    [property: JsonPropertyName("stream")] bool Stream,
    [property: JsonPropertyName("allowed_scopes")] IReadOnlyList<string>? AllowedScopes,
    [property: JsonPropertyName("data")] AiGatewayData? Data,
    [property: JsonPropertyName("response_format")] string? ResponseFormat,
    [property: JsonPropertyName("response_schema")] JsonElement? ResponseSchema,
    [property: JsonPropertyName("max_output_tokens")] int? MaxOutputTokens);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AiGatewayData(
    [property: JsonPropertyName("user_input")] AiGatewayUserInput? UserInput,
    [property: JsonPropertyName("task_projection")] IReadOnlyList<AiGatewayTaskProjection?>? TaskProjection,
    [property: JsonPropertyName("note_content")] IReadOnlyList<AiGatewayNoteContent?>? NoteContent,
    [property: JsonPropertyName("calendar_free_slots")] IReadOnlyList<AiGatewayCalendarSlot?>? CalendarFreeSlots);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AiGatewayUserInput(
    [property: JsonPropertyName("text")] string? Text);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AiGatewayTaskProjection(
    [property: JsonPropertyName("task_id")] string? TaskId,
    [property: JsonPropertyName("list_id")] string? ListId,
    [property: JsonPropertyName("title")] string? Title,
    [property: JsonPropertyName("status")] string? Status,
    [property: JsonPropertyName("due_at")] DateTimeOffset? DueAt,
    [property: JsonPropertyName("estimate_minutes")] int? EstimateMinutes);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AiGatewayNoteContent(
    [property: JsonPropertyName("note_id")] string? NoteId,
    [property: JsonPropertyName("title")] string? Title,
    [property: JsonPropertyName("content")] string? Content);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record AiGatewayCalendarSlot(
    [property: JsonPropertyName("start_at")] DateTimeOffset StartAt,
    [property: JsonPropertyName("end_at")] DateTimeOffset EndAt);

public sealed record AiGatewayTokenUsage(
    [property: JsonPropertyName("input_tokens")] int InputTokens,
    [property: JsonPropertyName("output_tokens")] int OutputTokens,
    [property: JsonPropertyName("total_tokens")] int TotalTokens,
    [property: JsonPropertyName("source")] string Source);

public sealed record AiGatewayInferenceResponse(
    [property: JsonPropertyName("request_id")] Guid RequestId,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("provider")] string Provider,
    [property: JsonPropertyName("model")] string Model,
    [property: JsonPropertyName("response_format")] string ResponseFormat,
    [property: JsonPropertyName("output")] JsonElement? Output,
    [property: JsonPropertyName("text")] string? Text,
    [property: JsonPropertyName("usage")] AiGatewayTokenUsage Usage,
    [property: JsonPropertyName("finish_reason")] string FinishReason);

public sealed record AiGatewayStreamStart(
    [property: JsonPropertyName("request_id")] Guid RequestId,
    [property: JsonPropertyName("provider")] string Provider,
    [property: JsonPropertyName("model")] string Model,
    [property: JsonPropertyName("response_format")] string ResponseFormat);

public sealed record AiGatewayStreamDelta(
    [property: JsonPropertyName("request_id")] Guid RequestId,
    [property: JsonPropertyName("seq")] int Seq,
    [property: JsonPropertyName("delta")] string Delta);

public sealed record AiGatewayStreamUsage(
    [property: JsonPropertyName("request_id")] Guid RequestId,
    [property: JsonPropertyName("usage")] AiGatewayTokenUsage Usage);

public sealed record AiGatewayErrorView(
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("message")] string Message,
    [property: JsonPropertyName("retryable")] bool Retryable);

public sealed record AiGatewayStreamError(
    [property: JsonPropertyName("request_id")] Guid RequestId,
    [property: JsonPropertyName("error")] AiGatewayErrorView Error);

public sealed record AiGatewayModelCapabilitiesView(
    [property: JsonPropertyName("structured_output")] bool StructuredOutput,
    [property: JsonPropertyName("tool_calling")] bool ToolCalling,
    [property: JsonPropertyName("streaming")] bool Streaming,
    [property: JsonPropertyName("vision")] bool Vision,
    [property: JsonPropertyName("context_window")] int ContextWindow,
    [property: JsonPropertyName("max_output_tokens")] int MaxOutputTokens,
    [property: JsonPropertyName("usage_reporting")] bool UsageReporting);

public sealed record AiGatewayModelView(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("capabilities")] AiGatewayModelCapabilitiesView Capabilities,
    [property: JsonPropertyName("input_cost_per_million")] decimal InputCostPerMillion,
    [property: JsonPropertyName("output_cost_per_million")] decimal OutputCostPerMillion,
    [property: JsonPropertyName("currency")] string Currency);

public sealed record AiGatewayLimitsView(
    [property: JsonPropertyName("budget_policy")] string BudgetPolicy,
    [property: JsonPropertyName("max_calls_per_day")] int MaxCallsPerDay,
    [property: JsonPropertyName("max_tokens_per_day")] int MaxTokensPerDay,
    [property: JsonPropertyName("max_cost_per_day")] decimal MaxCostPerDay,
    [property: JsonPropertyName("currency")] string Currency,
    [property: JsonPropertyName("timeout_ms")] int TimeoutMs);

public sealed record AiGatewayDataCategoryView(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("scope")] string Scope,
    [property: JsonPropertyName("max_items")] int MaxItems,
    [property: JsonPropertyName("max_chars")] int MaxChars);

public sealed record AiGatewayUserBudgetView(
    [property: JsonPropertyName("calls_used")] int CallsUsed,
    [property: JsonPropertyName("tokens_used")] int TokensUsed,
    [property: JsonPropertyName("cost_used")] decimal CostUsed,
    [property: JsonPropertyName("currency")] string Currency,
    [property: JsonPropertyName("resets_at")] DateTimeOffset ResetsAt);

public sealed record AiGatewayCapabilitiesView(
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("provider")] string Provider,
    [property: JsonPropertyName("models")] IReadOnlyList<AiGatewayModelView> Models,
    [property: JsonPropertyName("data_categories")] IReadOnlyList<AiGatewayDataCategoryView> DataCategories,
    [property: JsonPropertyName("scopes")] IReadOnlyList<string> Scopes,
    [property: JsonPropertyName("purposes")] IReadOnlyList<string> Purposes,
    [property: JsonPropertyName("limits")] AiGatewayLimitsView Limits,
    [property: JsonPropertyName("user_budget")] AiGatewayUserBudgetView UserBudget);

public sealed record AiGatewayConfigView(
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("provider")] string Provider,
    [property: JsonPropertyName("policy_version")] string PolicyVersion,
    [property: JsonPropertyName("models")] IReadOnlyList<AiGatewayModelView> Models,
    [property: JsonPropertyName("limits")] AiGatewayLimitsView Limits,
    [property: JsonPropertyName("data_categories")] IReadOnlyList<AiGatewayDataCategoryView> DataCategories,
    [property: JsonPropertyName("scopes")] IReadOnlyList<string> Scopes,
    [property: JsonPropertyName("purposes")] IReadOnlyList<string> Purposes,
    [property: JsonPropertyName("retention")] string Retention);

public sealed record AiGatewayUsageRecordView(
    [property: JsonPropertyName("request_id")] Guid RequestId,
    [property: JsonPropertyName("purpose")] string Purpose,
    [property: JsonPropertyName("provider")] string Provider,
    [property: JsonPropertyName("model")] string Model,
    [property: JsonPropertyName("stream")] bool Stream,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("error_code")] string? ErrorCode,
    [property: JsonPropertyName("input_tokens")] int InputTokens,
    [property: JsonPropertyName("output_tokens")] int OutputTokens,
    [property: JsonPropertyName("total_tokens")] int TotalTokens,
    [property: JsonPropertyName("cost_amount")] decimal CostAmount,
    [property: JsonPropertyName("currency")] string Currency,
    [property: JsonPropertyName("cost_source")] string CostSource,
    [property: JsonPropertyName("latency_ms")] int? LatencyMs,
    [property: JsonPropertyName("created_at")] DateTimeOffset CreatedAt);

public sealed record AiGatewayUsageView(
    [property: JsonPropertyName("today")] AiGatewayUserBudgetView Today,
    [property: JsonPropertyName("records")] IReadOnlyList<AiGatewayUsageRecordView> Records);

public sealed record AiGatewayCancelResponse(
    [property: JsonPropertyName("request_id")] Guid RequestId,
    [property: JsonPropertyName("status")] string Status);

public sealed record AiGatewayStreamEvent(string Name, object Payload);

public sealed class AiGatewayException(
    int statusCode, string code, bool retryable, IReadOnlyDictionary<string, object?>? details = null)
    : Exception(code)
{
    public int StatusCode { get; } = statusCode;
    public string Code { get; } = code;
    public bool Retryable { get; } = retryable;
    public IReadOnlyDictionary<string, object?>? Details { get; } = details;
}

public sealed record AiModelCapabilities(
    bool StructuredOutput,
    bool ToolCalling,
    bool Streaming,
    bool Vision,
    int ContextWindow,
    int MaxOutputTokens,
    bool UsageReporting);

public sealed record AiModelDescriptor(
    string Id,
    AiModelCapabilities Capabilities,
    decimal InputCostPerMillion,
    decimal OutputCostPerMillion,
    string Currency);

public sealed record AiProviderMessage(string Role, string Content);

public sealed record AiInferenceProviderRequest(
    Guid RequestId,
    string Purpose,
    string Model,
    IReadOnlyList<AiProviderMessage> Messages,
    string ResponseFormat,
    string? ResponseSchemaJson,
    int MaxOutputTokens,
    bool Stream);

public sealed record AiProviderUsage(int InputTokens, int OutputTokens, bool ReportedByProvider);

public sealed record AiInferenceProviderResult(string Text, string FinishReason, AiProviderUsage? Usage);

public enum AiStreamEventKind
{
    Delta,
    Completed
}

public sealed record AiProviderStreamEvent(
    AiStreamEventKind Kind,
    string? Delta = null,
    AiInferenceProviderResult? Result = null);

public enum AiProviderErrorKind
{
    Unavailable,
    InvalidResponse,
    Protocol
}

public sealed class AiInferenceProviderException(
    AiProviderErrorKind kind, string message, bool retryable = false, int? providerStatusCode = null)
    : Exception(message)
{
    public AiProviderErrorKind Kind { get; } = kind;
    public bool Retryable { get; } = retryable;
    public int? ProviderStatusCode { get; } = providerStatusCode;
}

public interface IAiInferenceProvider
{
    string Name { get; }

    IReadOnlyList<AiModelDescriptor> Models { get; }

    Task<AiInferenceProviderResult> CompleteAsync(AiInferenceProviderRequest request, CancellationToken ct);

    IAsyncEnumerable<AiProviderStreamEvent> StreamAsync(AiInferenceProviderRequest request, CancellationToken ct);
}

public interface IAiGatewayService
{
    Task<AiGatewayInferenceResponse> InferAsync(Guid ownerId, AiGatewayInferenceRequest request, CancellationToken ct);

    Task StreamAsync(Guid ownerId, AiGatewayInferenceRequest request,
        Func<AiGatewayStreamEvent, CancellationToken, ValueTask> emit, CancellationToken ct);

    Task<AiGatewayCapabilitiesView> GetCapabilitiesAsync(Guid ownerId, CancellationToken ct);

    AiGatewayConfigView GetConfig();

    Task<AiGatewayUsageView> GetUsageAsync(Guid ownerId, int limit, CancellationToken ct);

    Task<AiGatewayCancelResponse?> CancelAsync(Guid ownerId, Guid requestId, CancellationToken ct);
}
