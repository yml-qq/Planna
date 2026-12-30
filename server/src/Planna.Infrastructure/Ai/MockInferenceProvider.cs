using System.Runtime.CompilerServices;
using System.Text.Json;
using Planna.Application.Ai;

namespace Planna.Infrastructure.Ai;

// Deterministic in-process provider for local development and integration tests only.
// It never makes network calls and is only registered when AI_GATEWAY_PROVIDER=mock.
public sealed class MockInferenceProvider(AiGatewayOptions options) : IAiInferenceProvider
{
    public string Name => "mock";

    public IReadOnlyList<AiModelDescriptor> Models => options.ModelDescriptors;

    public Task<AiInferenceProviderResult> CompleteAsync(AiInferenceProviderRequest request, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var text = BuildText(request);
        var usage = new AiProviderUsage(EstimateTokens(request), EstimateTokens(text), false);
        return Task.FromResult(new AiInferenceProviderResult(text, "stop", usage));
    }

    public async IAsyncEnumerable<AiProviderStreamEvent> StreamAsync(AiInferenceProviderRequest request,
        [EnumeratorCancellation] CancellationToken ct)
    {
        var text = BuildText(request);
        for (var index = 0; index < text.Length; index += 16)
        {
            ct.ThrowIfCancellationRequested();
            yield return new AiProviderStreamEvent(
                AiStreamEventKind.Delta, text.Substring(index, Math.Min(16, text.Length - index)));
            await Task.Yield();
        }
        ct.ThrowIfCancellationRequested();
        var usage = new AiProviderUsage(EstimateTokens(request), EstimateTokens(text), false);
        yield return new AiProviderStreamEvent(
            AiStreamEventKind.Completed, Result: new AiInferenceProviderResult(text, "stop", usage));
    }

    private static string BuildText(AiInferenceProviderRequest request)
    {
        if (request.ResponseFormat == AiGatewayResponseFormats.Text)
            return "synthetic mock response for " + request.Purpose;
        if (request.ResponseSchemaJson is not null)
        {
            try
            {
                using var document = JsonDocument.Parse(request.ResponseSchemaJson);
                var generated = GenerateFromSchema(document.RootElement, request.Purpose, 0);
                return JsonSerializer.Serialize(generated);
            }
            catch (JsonException)
            {
                // Fall through to the generic synthetic object; gateway validation still applies.
            }
        }
        return JsonSerializer.Serialize(new
        {
            mock = true,
            purpose = request.Purpose,
            message = "synthetic mock response"
        });
    }

    private static object? GenerateFromSchema(JsonElement schema, string purpose, int depth)
    {
        if (depth > 4 || schema.ValueKind != JsonValueKind.Object) return "synthetic";
        var type = schema.TryGetProperty("type", out var typeElement) && typeElement.ValueKind == JsonValueKind.String
            ? typeElement.GetString()
            : "object";
        if (schema.TryGetProperty("enum", out var enumElement) &&
            enumElement.ValueKind == JsonValueKind.Array && enumElement.GetArrayLength() > 0)
            return JsonSerializer.Deserialize<JsonElement>(enumElement[0].GetRawText());
        return type switch
        {
            "string" => "synthetic-" + purpose,
            "integer" or "number" => 1,
            "boolean" => false,
            "array" => Array.Empty<object>(),
            "null" => null,
            _ => BuildObject(schema, purpose, depth)
        };
    }

    private static Dictionary<string, object?> BuildObject(JsonElement schema, string purpose, int depth)
    {
        var result = new Dictionary<string, object?>();
        if (schema.TryGetProperty("properties", out var properties) &&
            properties.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in properties.EnumerateObject())
                result[property.Name] = GenerateFromSchema(property.Value, purpose, depth + 1);
        }
        if (result.Count == 0) result["mock"] = true;
        return result;
    }

    private static int EstimateTokens(AiInferenceProviderRequest request) =>
        Math.Max(1, request.Messages.Sum(message => message.Content.Length) / 4);

    private static int EstimateTokens(string text) => Math.Max(1, text.Length / 4);
}
