using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Planna.Application.Ai;

namespace Planna.Infrastructure.Ai;

// OpenAI-compatible chat completions adapter (DeepSeek/Qwen/OpenAI/local compatible endpoints).
// The API key is only sent as an Authorization header and is never logged or returned.
public sealed class OpenAiCompatibleInferenceProvider : IAiInferenceProvider, IDisposable
{
    private readonly AiGatewayOptions _options;
    private readonly HttpClient _http;
    private readonly Uri _completionsUri;

    public OpenAiCompatibleInferenceProvider(AiGatewayOptions options, HttpMessageHandler? handler = null)
    {
        _options = options;
        _http = handler is null
            ? new HttpClient { Timeout = Timeout.InfiniteTimeSpan }
            : new HttpClient(handler, disposeHandler: false) { Timeout = Timeout.InfiniteTimeSpan };
        var baseUri = new Uri(options.BaseUrl.TrimEnd('/') + "/", UriKind.Absolute);
        _completionsUri = new Uri(baseUri, "chat/completions");
    }

    public string Name => "openai_compatible";

    public IReadOnlyList<AiModelDescriptor> Models => _options.ModelDescriptors;

    public async Task<AiInferenceProviderResult> CompleteAsync(AiInferenceProviderRequest request,
        CancellationToken ct)
    {
        try
        {
            using var httpRequest = BuildRequest(request, stream: false);
            using var response = await _http.SendAsync(
                httpRequest, HttpCompletionOption.ResponseHeadersRead, ct);
            EnsureSuccess(response);
            var body = await response.Content.ReadAsStringAsync(ct);
            return ParseCompleteResponse(body);
        }
        catch (AiInferenceProviderException)
        {
            throw;
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (HttpRequestException)
        {
            throw new AiInferenceProviderException(
                AiProviderErrorKind.Unavailable, "Provider transport failure.", retryable: true);
        }
        catch (JsonException)
        {
            throw new AiInferenceProviderException(
                AiProviderErrorKind.InvalidResponse, "Provider returned malformed JSON.");
        }
    }

    public async IAsyncEnumerable<AiProviderStreamEvent> StreamAsync(AiInferenceProviderRequest request,
        [EnumeratorCancellation] CancellationToken ct)
    {
        HttpResponseMessage? response = null;
        Stream? stream = null;
        StreamReader? reader = null;
        try
        {
            try
            {
                using var httpRequest = BuildRequest(request, stream: true);
                response = await _http.SendAsync(httpRequest, HttpCompletionOption.ResponseHeadersRead, ct);
                EnsureSuccess(response);
                stream = await response.Content.ReadAsStreamAsync(ct);
                reader = new StreamReader(stream, Encoding.UTF8);
            }
            catch (AiInferenceProviderException)
            {
                throw;
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (HttpRequestException)
            {
                throw new AiInferenceProviderException(
                    AiProviderErrorKind.Unavailable, "Provider transport failure.", retryable: true);
            }

            var text = new StringBuilder();
            var finishReason = "stop";
            AiProviderUsage? usage = null;
            while (true)
            {
                string? line;
                try
                {
                    line = await reader.ReadLineAsync(ct);
                }
                catch (OperationCanceledException)
                {
                    throw;
                }
                catch (Exception ex) when (ex is HttpRequestException or IOException)
                {
                    throw new AiInferenceProviderException(
                        AiProviderErrorKind.Unavailable, "Provider stream interrupted.", retryable: true);
                }
                if (line is null) break;
                if (line.Length == 0 || line.StartsWith(':')) continue;
                if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
                var payload = line[5..].Trim();
                if (payload.Length == 0) continue;
                if (payload == "[DONE]") break;
                string? delta = null;
                try
                {
                    using var document = JsonDocument.Parse(payload);
                    var root = document.RootElement;
                    if (root.TryGetProperty("usage", out var usageElement))
                        usage = ParseUsage(usageElement) ?? usage;
                    if (!root.TryGetProperty("choices", out var choices) ||
                        choices.ValueKind != JsonValueKind.Array || choices.GetArrayLength() == 0)
                        continue;
                    var choice = choices[0];
                    if (choice.TryGetProperty("finish_reason", out var finish) &&
                        finish.ValueKind == JsonValueKind.String)
                        finishReason = finish.GetString() ?? finishReason;
                    if (choice.TryGetProperty("delta", out var deltaElement) &&
                        deltaElement.TryGetProperty("content", out var content) &&
                        content.ValueKind == JsonValueKind.String)
                        delta = content.GetString();
                }
                catch (JsonException)
                {
                    throw new AiInferenceProviderException(
                        AiProviderErrorKind.InvalidResponse, "Provider returned malformed stream data.");
                }
                if (!string.IsNullOrEmpty(delta))
                {
                    text.Append(delta);
                    yield return new AiProviderStreamEvent(AiStreamEventKind.Delta, delta);
                }
            }
            yield return new AiProviderStreamEvent(
                AiStreamEventKind.Completed,
                Result: new AiInferenceProviderResult(text.ToString(), finishReason, usage));
        }
        finally
        {
            reader?.Dispose();
            if (stream is not null) await stream.DisposeAsync();
            response?.Dispose();
        }
    }

    public void Dispose() => _http.Dispose();

    private HttpRequestMessage BuildRequest(AiInferenceProviderRequest request, bool stream)
    {
        var body = new Dictionary<string, object?>
        {
            ["model"] = request.Model,
            ["messages"] = request.Messages.Select(message => new { role = message.Role, content = message.Content }).ToList(),
            ["stream"] = stream,
            ["max_tokens"] = request.MaxOutputTokens,
            ["temperature"] = 0
        };
        if (request.ResponseFormat == AiGatewayResponseFormats.JsonObject)
            body["response_format"] = new { type = "json_object" };
        if (stream && _options.UsageReporting)
            body["stream_options"] = new { include_usage = true };
        var httpRequest = new HttpRequestMessage(HttpMethod.Post, _completionsUri)
        {
            Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json")
        };
        if (!_options.ApiKey.IsEmpty)
            httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey.Value);
        if (stream) httpRequest.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
        return httpRequest;
    }

    private static void EnsureSuccess(HttpResponseMessage response)
    {
        if (response.IsSuccessStatusCode) return;
        var status = (int)response.StatusCode;
        throw new AiInferenceProviderException(
            AiProviderErrorKind.Unavailable,
            "Provider returned HTTP " + status + ".",
            retryable: status == 429 || status >= 500,
            providerStatusCode: status);
    }

    private static AiInferenceProviderResult ParseCompleteResponse(string body)
    {
        using var document = JsonDocument.Parse(body);
        var root = document.RootElement;
        if (!root.TryGetProperty("choices", out var choices) ||
            choices.ValueKind != JsonValueKind.Array || choices.GetArrayLength() == 0)
            throw new AiInferenceProviderException(
                AiProviderErrorKind.InvalidResponse, "Provider response has no choices.");
        var choice = choices[0];
        if (!choice.TryGetProperty("message", out var message) ||
            !message.TryGetProperty("content", out var content) ||
            content.ValueKind != JsonValueKind.String)
            throw new AiInferenceProviderException(
                AiProviderErrorKind.InvalidResponse, "Provider response has no message content.");
        var finishReason = choice.TryGetProperty("finish_reason", out var finish) &&
                           finish.ValueKind == JsonValueKind.String
            ? finish.GetString() ?? "stop"
            : "stop";
        AiProviderUsage? usage = null;
        if (root.TryGetProperty("usage", out var usageElement)) usage = ParseUsage(usageElement);
        return new AiInferenceProviderResult(content.GetString() ?? "", finishReason, usage);
    }

    private static AiProviderUsage? ParseUsage(JsonElement usageElement)
    {
        if (usageElement.ValueKind != JsonValueKind.Object) return null;
        var hasInput = usageElement.TryGetProperty("prompt_tokens", out var prompt) &&
                       prompt.TryGetInt32(out _);
        var hasOutput = usageElement.TryGetProperty("completion_tokens", out var completion) &&
                        completion.TryGetInt32(out _);
        if (!hasInput && !hasOutput) return null;
        var inputTokens = hasInput ? prompt.GetInt32() : 0;
        var outputTokens = hasOutput ? completion.GetInt32() : 0;
        return new AiProviderUsage(Math.Max(0, inputTokens), Math.Max(0, outputTokens), true);
    }
}
