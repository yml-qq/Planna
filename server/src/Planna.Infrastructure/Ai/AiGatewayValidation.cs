using System.Text;
using System.Text.Json;
using Planna.Application.Ai;

namespace Planna.Infrastructure.Ai;

internal sealed record ValidatedGatewayRequest(
    string Purpose,
    AiModelDescriptor Model,
    bool Stream,
    string ResponseFormat,
    JsonElement? ResponseSchema,
    string? ResponseSchemaJson,
    int MaxOutputTokens,
    IReadOnlyList<string> RequiredScopes,
    string PayloadJson);

internal static class AiGatewayRequestValidator
{
    private const int MaxSchemaChars = 8192;
    private const int MaxSchemaDepth = 8;
    private const int MaxSchemaNodes = 200;
    private const int MaxOutputChars = 256_000;

    private static readonly HashSet<string> SchemaKeywords =
    [
        "type", "required", "properties", "additionalProperties", "items", "enum",
        "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems",
        "title", "description"
    ];

    private static readonly HashSet<string> SchemaTypes =
        ["object", "array", "string", "number", "integer", "boolean", "null"];

    public static ValidatedGatewayRequest Validate(AiGatewayInferenceRequest request, AiGatewayOptions options)
    {
        if (request.Purpose is null || !AiGatewayPurposes.IsKnown(request.Purpose))
            throw InvalidRequest("purpose");
        if (request.AllowedScopes is null || request.AllowedScopes.Count == 0)
            throw ScopeDenied("allowed_scopes_missing");
        var requestedScopes = new List<string>();
        foreach (var scope in request.AllowedScopes)
        {
            if (string.IsNullOrWhiteSpace(scope) || !AiGatewayScopes.IsKnown(scope))
                throw ScopeDenied("scope_unknown");
            if (requestedScopes.Contains(scope))
                throw ScopeDenied("scope_duplicate");
            requestedScopes.Add(scope);
        }

        if (request.Data is null) throw InvalidRequest("data");
        var requiredScopes = new List<string>();
        var payload = new Dictionary<string, object?>();
        if (request.Data.UserInput is { } userInput)
        {
            var text = userInput.Text;
            if (string.IsNullOrWhiteSpace(text) || text.Length > 10000)
                throw InvalidRequest("data.user_input");
            requiredScopes.Add(AiGatewayScopes.InputCurrent);
            payload["user_input"] = new { text };
        }

        if (request.Data.TaskProjection is { } tasks)
        {
            if (tasks.Count is < 1 or > 50) throw InvalidRequest("data.task_projection");
            var normalized = new List<object>();
            foreach (var task in tasks)
            {
                if (task is null || string.IsNullOrWhiteSpace(task.Title) || task.Title.Length > 500 ||
                    (task.TaskId is not null && !IsUuid(task.TaskId)) ||
                    (task.ListId is not null && !IsUuid(task.ListId)) ||
                    (task.Status is not null && task.Status.Length > 32) ||
                    task.EstimateMinutes is < 1 or > 1440)
                    throw InvalidRequest("data.task_projection");
                normalized.Add(new
                {
                    task_id = task.TaskId,
                    list_id = task.ListId,
                    title = task.Title,
                    status = task.Status,
                    due_at = task.DueAt,
                    estimate_minutes = task.EstimateMinutes
                });
            }
            requiredScopes.Add(AiGatewayScopes.TasksRead);
            payload["task_projection"] = normalized;
        }

        if (request.Data.NoteContent is { } notes)
        {
            if (notes.Count is < 1 or > 10) throw InvalidRequest("data.note_content");
            var normalized = new List<object>();
            foreach (var note in notes)
            {
                if (note is null || string.IsNullOrWhiteSpace(note.Content) ||
                    note.Content.Length > 20000 ||
                    (note.Title is not null && note.Title.Length > 200) ||
                    (note.NoteId is not null && !IsUuid(note.NoteId)))
                    throw InvalidRequest("data.note_content");
                normalized.Add(new { note_id = note.NoteId, title = note.Title, content = note.Content });
            }
            requiredScopes.Add(AiGatewayScopes.NotesContent);
            payload["note_content"] = normalized;
        }

        if (request.Data.CalendarFreeSlots is { } slots)
        {
            if (slots.Count is < 1 or > 100) throw InvalidRequest("data.calendar_free_slots");
            var normalized = new List<object>();
            foreach (var slot in slots)
            {
                if (slot is null || slot.EndAt <= slot.StartAt)
                    throw InvalidRequest("data.calendar_free_slots");
                normalized.Add(new { start_at = slot.StartAt, end_at = slot.EndAt });
            }
            requiredScopes.Add(AiGatewayScopes.CalendarRead);
            payload["calendar_free_slots"] = normalized;
        }

        if (requiredScopes.Count == 0) throw InvalidRequest("data");
        // Exact match: a payload category without its permission is rejected, and an undeclared
        // permission that does not match the classified data categories is also rejected.
        if (requiredScopes.Count != requestedScopes.Count ||
            !requiredScopes.OrderBy(x => x).SequenceEqual(requestedScopes.OrderBy(x => x)))
            throw ScopeDenied("scope_payload_mismatch");

        var model = options.FindModel(request.Model)
            ?? throw new AiGatewayException(422, "MODEL_NOT_ALLOWED", false);
        if (request.Stream && !model.Capabilities.Streaming)
            throw new AiGatewayException(422, "MODEL_CAPABILITY_UNSUPPORTED", false,
                new Dictionary<string, object?> { ["capability"] = "streaming" });

        var format = string.IsNullOrWhiteSpace(request.ResponseFormat)
            ? AiGatewayResponseFormats.JsonObject
            : request.ResponseFormat.Trim();
        if (!AiGatewayResponseFormats.IsKnown(format)) throw InvalidRequest("response_format");
        if (format == AiGatewayResponseFormats.JsonObject && !model.Capabilities.StructuredOutput)
            throw new AiGatewayException(422, "MODEL_CAPABILITY_UNSUPPORTED", false,
                new Dictionary<string, object?> { ["capability"] = "structured_output" });

        JsonElement? schema = null;
        string? schemaJson = null;
        if (request.ResponseSchema is { } provided)
        {
            if (format != AiGatewayResponseFormats.JsonObject) throw InvalidRequest("response_schema");
            schemaJson = provided.GetRawText();
            if (schemaJson.Length > MaxSchemaChars) throw InvalidRequest("response_schema");
            ValidateSchemaDefinition(provided, 0, new SchemaNodeCounter());
            schema = provided.Clone();
        }

        var maxOutput = request.MaxOutputTokens ?? model.Capabilities.MaxOutputTokens;
        if (maxOutput is < 1 || maxOutput > model.Capabilities.MaxOutputTokens)
            throw InvalidRequest("max_output_tokens");

        payload["purpose"] = request.Purpose;
        payload["allowed_scopes"] = requiredScopes.OrderBy(x => x).ToList();
        var payloadJson = JsonSerializer.Serialize(payload);
        return new ValidatedGatewayRequest(
            request.Purpose, model, request.Stream, format, schema, schemaJson, maxOutput,
            requiredScopes, payloadJson);
    }

    public static bool TryValidateOutput(string text, string format, JsonElement? schema,
        out JsonElement? output)
    {
        output = null;
        if (text.Length > MaxOutputChars) return false;
        if (format == AiGatewayResponseFormats.Text) return true;
        var trimmed = text.Trim();
        if (trimmed.Length == 0 || trimmed[0] != '{') return false;
        try
        {
            using var document = JsonDocument.Parse(trimmed, new JsonDocumentOptions
            {
                MaxDepth = 32,
                AllowTrailingCommas = false,
                CommentHandling = JsonCommentHandling.Disallow
            });
            if (document.RootElement.ValueKind != JsonValueKind.Object) return false;
            if (schema is { } schemaElement &&
                !MatchesSchema(schemaElement, document.RootElement, 0, new ValueNodeCounter()))
                return false;
            output = document.RootElement.Clone();
            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static AiGatewayException InvalidRequest(string field) =>
        new(400, "INVALID_REQUEST", false, new Dictionary<string, object?> { ["field"] = field });

    private static AiGatewayException ScopeDenied(string reason) =>
        new(403, "AI_SCOPE_DENIED", false, new Dictionary<string, object?> { ["reason"] = reason });

    private static bool IsUuid(string value) => Guid.TryParse(value, out var parsed) && parsed != Guid.Empty;

    private sealed class SchemaNodeCounter
    {
        public int Count { get; set; }
    }

    private sealed class ValueNodeCounter
    {
        public int Count { get; set; }
    }

    private static void ValidateSchemaDefinition(JsonElement schema, int depth, SchemaNodeCounter counter)
    {
        if (depth > MaxSchemaDepth || ++counter.Count > MaxSchemaNodes ||
            schema.ValueKind != JsonValueKind.Object)
            throw InvalidRequest("response_schema");
        foreach (var property in schema.EnumerateObject())
        {
            if (!SchemaKeywords.Contains(property.Name)) throw InvalidRequest("response_schema");
            switch (property.Name)
            {
                case "type":
                    ValidateSchemaType(property.Value);
                    break;
                case "required":
                    if (property.Value.ValueKind != JsonValueKind.Array ||
                        property.Value.GetArrayLength() > 100 ||
                        property.Value.EnumerateArray().Any(x => x.ValueKind != JsonValueKind.String))
                        throw InvalidRequest("response_schema");
                    break;
                case "properties":
                    if (property.Value.ValueKind != JsonValueKind.Object ||
                        property.Value.EnumerateObject().Count() > 100)
                        throw InvalidRequest("response_schema");
                    foreach (var child in property.Value.EnumerateObject())
                        ValidateSchemaDefinition(child.Value, depth + 1, counter);
                    break;
                case "additionalProperties":
                    if (property.Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                        throw InvalidRequest("response_schema");
                    break;
                case "items":
                    ValidateSchemaDefinition(property.Value, depth + 1, counter);
                    break;
                case "enum":
                    if (property.Value.ValueKind != JsonValueKind.Array ||
                        property.Value.GetArrayLength() is < 1 or > 50 ||
                        property.Value.EnumerateArray().Any(x => x.ValueKind is JsonValueKind.Object or JsonValueKind.Array))
                        throw InvalidRequest("response_schema");
                    break;
                case "minLength" or "maxLength" or "minItems" or "maxItems":
                    if (!TryReadNonNegativeInt(property.Value, out _))
                        throw InvalidRequest("response_schema");
                    break;
                case "minimum" or "maximum":
                    if (property.Value.ValueKind != JsonValueKind.Number)
                        throw InvalidRequest("response_schema");
                    break;
                case "title" or "description":
                    if (property.Value.ValueKind != JsonValueKind.String)
                        throw InvalidRequest("response_schema");
                    break;
            }
        }
        if (schema.TryGetProperty("minLength", out var minLength) &&
            schema.TryGetProperty("maxLength", out var maxLength) &&
            TryReadNonNegativeInt(minLength, out var minL) && TryReadNonNegativeInt(maxLength, out var maxL) &&
            minL > maxL)
            throw InvalidRequest("response_schema");
        if (schema.TryGetProperty("minItems", out var minItems) &&
            schema.TryGetProperty("maxItems", out var maxItems) &&
            TryReadNonNegativeInt(minItems, out var minI) && TryReadNonNegativeInt(maxItems, out var maxI) &&
            minI > maxI)
            throw InvalidRequest("response_schema");
        if (schema.TryGetProperty("minimum", out var minimum) &&
            schema.TryGetProperty("maximum", out var maximum) &&
            minimum.GetDecimal() > maximum.GetDecimal())
            throw InvalidRequest("response_schema");
    }

    private static void ValidateSchemaType(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.String)
        {
            if (!SchemaTypes.Contains(value.GetString() ?? "")) throw InvalidRequest("response_schema");
            return;
        }
        if (value.ValueKind != JsonValueKind.Array || value.GetArrayLength() == 0)
            throw InvalidRequest("response_schema");
        var seen = new HashSet<string>();
        foreach (var item in value.EnumerateArray())
        {
            var name = item.ValueKind == JsonValueKind.String ? item.GetString() : null;
            if (name is null || !SchemaTypes.Contains(name) || !seen.Add(name))
                throw InvalidRequest("response_schema");
        }
    }

    private static bool TryReadNonNegativeInt(JsonElement value, out int result)
    {
        result = 0;
        return value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out result) && result >= 0;
    }

    private static bool MatchesSchema(JsonElement schema, JsonElement value, int depth, ValueNodeCounter counter)
    {
        if (depth > 16 || ++counter.Count > 10_000) return false;
        if (schema.ValueKind != JsonValueKind.Object) return false;
        if (schema.TryGetProperty("type", out var typeElement) && !MatchesType(typeElement, value))
            return false;
        if (schema.TryGetProperty("enum", out var enumElement))
        {
            var matched = false;
            foreach (var candidate in enumElement.EnumerateArray())
            {
                if (JsonElement.DeepEquals(candidate, value))
                {
                    matched = true;
                    break;
                }
            }
            if (!matched) return false;
        }
        if (value.ValueKind == JsonValueKind.String)
        {
            var text = value.GetString() ?? "";
            if (schema.TryGetProperty("minLength", out var minLength) &&
                TryReadNonNegativeInt(minLength, out var minL) && text.Length < minL) return false;
            if (schema.TryGetProperty("maxLength", out var maxLength) &&
                TryReadNonNegativeInt(maxLength, out var maxL) && text.Length > maxL) return false;
        }
        if (value.ValueKind == JsonValueKind.Number && value.TryGetDecimal(out var number))
        {
            if (schema.TryGetProperty("minimum", out var minimum) && number < minimum.GetDecimal()) return false;
            if (schema.TryGetProperty("maximum", out var maximum) && number > maximum.GetDecimal()) return false;
        }
        if (value.ValueKind == JsonValueKind.Array)
        {
            var length = value.GetArrayLength();
            if (schema.TryGetProperty("minItems", out var minItems) &&
                TryReadNonNegativeInt(minItems, out var minI) && length < minI) return false;
            if (schema.TryGetProperty("maxItems", out var maxItems) &&
                TryReadNonNegativeInt(maxItems, out var maxI) && length > maxI) return false;
            if (schema.TryGetProperty("items", out var items))
            {
                foreach (var item in value.EnumerateArray())
                    if (!MatchesSchema(items, item, depth + 1, counter)) return false;
            }
        }
        if (value.ValueKind == JsonValueKind.Object)
        {
            if (schema.TryGetProperty("required", out var required) &&
                required.EnumerateArray().Any(name =>
                    !value.TryGetProperty(name.GetString() ?? "", out _)))
                return false;
            var properties = schema.TryGetProperty("properties", out var props) ? props : default;
            var disallowAdditional = schema.TryGetProperty("additionalProperties", out var additional) &&
                                     additional.ValueKind == JsonValueKind.False;
            foreach (var property in value.EnumerateObject())
            {
                if (properties.ValueKind == JsonValueKind.Object &&
                    properties.TryGetProperty(property.Name, out var propertySchema))
                {
                    if (!MatchesSchema(propertySchema, property.Value, depth + 1, counter)) return false;
                }
                else if (disallowAdditional)
                {
                    return false;
                }
            }
        }
        return true;
    }

    private static bool MatchesType(JsonElement typeElement, JsonElement value)
    {
        if (typeElement.ValueKind == JsonValueKind.String)
            return MatchesSingleType(typeElement.GetString() ?? "", value);
        foreach (var item in typeElement.EnumerateArray())
            if (item.ValueKind == JsonValueKind.String && MatchesSingleType(item.GetString() ?? "", value))
                return true;
        return false;
    }

    private static bool MatchesSingleType(string type, JsonElement value) => type switch
    {
        "object" => value.ValueKind == JsonValueKind.Object,
        "array" => value.ValueKind == JsonValueKind.Array,
        "string" => value.ValueKind == JsonValueKind.String,
        "number" => value.ValueKind == JsonValueKind.Number,
        "integer" => value.ValueKind == JsonValueKind.Number &&
                     value.TryGetDecimal(out var number) && number == decimal.Truncate(number),
        "boolean" => value.ValueKind is JsonValueKind.True or JsonValueKind.False,
        "null" => value.ValueKind == JsonValueKind.Null,
        _ => false
    };
}
