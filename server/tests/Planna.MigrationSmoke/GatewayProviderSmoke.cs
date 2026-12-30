using System.Net;
using System.Text;
using System.Text.Json;
using Planna.Application.Ai;
using Planna.Infrastructure.Ai;

internal static class GatewayProviderSmoke
{
    public static async Task RunAsync()
    {
        await TestOpenAiCompatibleCompleteAsync();
        await TestOpenAiCompatibleStreamAsync();
        await TestOpenAiCompatibleFailuresAsync();
        await TestMockProviderAsync();
        Console.WriteLine("PASS: gateway provider adapters (OpenAI-compatible + mock), streaming, failures, cancellation, secret redaction");
    }

    private static AiGatewayOptions Options(string apiKey = "sk-synthetic-provider-agt01") => new()
    {
        Provider = "openai_compatible",
        BaseUrl = "http://127.0.0.1:9999/v1",
        ApiKey = new SecretValue(apiKey),
        Model = "synthetic-model",
        MaxOutputTokens = 256,
        ContextWindow = 4096,
        TimeoutMs = 5000
    };

    private static AiInferenceProviderRequest Request(string format = AiGatewayResponseFormats.JsonObject,
        bool stream = false) => new(
        Guid.NewGuid(), "task_capture", "synthetic-model",
        [
            new AiProviderMessage("system", "Return only JSON."),
            new AiProviderMessage("user", "{\"user_input\":{\"text\":\"synthetic\"}}")
        ],
        format, null, 128, stream);

    private static async Task TestOpenAiCompatibleCompleteAsync()
    {
        const string key = "sk-synthetic-provider-agt01";
        HttpRequestMessage? captured = null;
        string? capturedBody = null;
        var handler = new StubHandler(async (request, _) =>
        {
            captured = request;
            capturedBody = request.Content is null ? null : await request.Content.ReadAsStringAsync();
            return JsonResponse(HttpStatusCode.OK, """
                {"choices":[{"message":{"role":"assistant","content":"{\"title\":\"synthetic task\"}"},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":5}}
                """);
        });
        using var provider = new OpenAiCompatibleInferenceProvider(Options(key), handler);
        var result = await provider.CompleteAsync(Request(), CancellationToken.None);
        if (result.Text != "{\"title\":\"synthetic task\"}" || result.FinishReason != "stop" ||
            result.Usage is null || !result.Usage.ReportedByProvider ||
            result.Usage.InputTokens != 12 || result.Usage.OutputTokens != 5)
            throw new InvalidOperationException("OpenAI-compatible complete response mismatch.");
        if (captured is null || captured.RequestUri?.AbsoluteUri != "http://127.0.0.1:9999/v1/chat/completions" ||
            captured.Headers.Authorization?.Scheme != "Bearer" ||
            captured.Headers.Authorization?.Parameter != key)
            throw new InvalidOperationException("OpenAI-compatible request URL or credential header mismatch.");
        if (capturedBody is null || !capturedBody.Contains("\"model\":\"synthetic-model\"") ||
            !capturedBody.Contains("\"response_format\":{\"type\":\"json_object\"}") ||
            capturedBody.Contains(key))
            throw new InvalidOperationException("OpenAI-compatible request body mismatch or key leak.");
        if (provider.Models.Count != 1 || provider.Models[0].Id != "synthetic-model")
            throw new InvalidOperationException("Provider model capability descriptor missing.");
    }

    private static async Task TestOpenAiCompatibleStreamAsync()
    {
        const string sse = """
            data: {"choices":[{"delta":{"content":"{\"title\":"}}]}

            data: {"choices":[{"delta":{"content":"\"streamed\"}"},"finish_reason":"stop"}]}

            data: {"usage":{"prompt_tokens":9,"completion_tokens":4},"choices":[]}

            data: [DONE]
            """;
        var handler = new StubHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(sse, Encoding.UTF8, "text/event-stream")
        }));
        using var provider = new OpenAiCompatibleInferenceProvider(Options(), handler);
        var text = new StringBuilder();
        AiInferenceProviderResult? result = null;
        await foreach (var item in provider.StreamAsync(Request(stream: true), CancellationToken.None))
        {
            if (item.Kind == AiStreamEventKind.Delta) text.Append(item.Delta);
            else if (item.Kind == AiStreamEventKind.Completed) result = item.Result;
        }
        if (text.ToString() != "{\"title\":\"streamed\"}" || result is null ||
            result.Text != "{\"title\":\"streamed\"}" || result.FinishReason != "stop" ||
            result.Usage is null || result.Usage.InputTokens != 9 || result.Usage.OutputTokens != 4)
            throw new InvalidOperationException("OpenAI-compatible stream response mismatch.");
    }

    private static async Task TestOpenAiCompatibleFailuresAsync()
    {
        const string key = "sk-synthetic-secret-agt01";
        // Provider 503 with a body that must not leak into exception text.
        {
            var handler = new StubHandler((_, _) => Task.FromResult(new HttpResponseMessage(
                HttpStatusCode.ServiceUnavailable)
            {
                Content = new StringContent("provider body with " + key, Encoding.UTF8, "text/plain")
            }));
            using var provider = new OpenAiCompatibleInferenceProvider(Options(key), handler);
            try
            {
                await provider.CompleteAsync(Request(), CancellationToken.None);
                throw new InvalidOperationException("Provider 503 was not mapped.");
            }
            catch (AiInferenceProviderException ex)
            {
                if (ex.Kind != AiProviderErrorKind.Unavailable || !ex.Retryable ||
                    ex.ProviderStatusCode != 503 || ex.Message.Contains(key))
                    throw new InvalidOperationException("Provider 503 mapping or redaction mismatch.");
            }
            await using var enumerator = provider.StreamAsync(Request(stream: true), CancellationToken.None)
                .GetAsyncEnumerator();
            try
            {
                await enumerator.MoveNextAsync();
                throw new InvalidOperationException("Streaming provider 503 was not mapped.");
            }
            catch (AiInferenceProviderException ex)
            {
                if (ex.Kind != AiProviderErrorKind.Unavailable || ex.ProviderStatusCode != 503)
                    throw new InvalidOperationException("Streaming provider 503 mapping mismatch.");
            }
        }
        // Malformed provider envelope / stream data.
        {
            var handler = new StubHandler((_, _) => Task.FromResult(JsonResponse(
                HttpStatusCode.OK, "{not-json")));
            using var provider = new OpenAiCompatibleInferenceProvider(Options(key), handler);
            try
            {
                await provider.CompleteAsync(Request(), CancellationToken.None);
                throw new InvalidOperationException("Malformed provider JSON was accepted.");
            }
            catch (AiInferenceProviderException ex) when (ex.Kind == AiProviderErrorKind.InvalidResponse)
            {
            }
        }
        {
            var handler = new StubHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("data: {not-json}\n\ndata: [DONE]\n\n", Encoding.UTF8, "text/event-stream")
            }));
            using var provider = new OpenAiCompatibleInferenceProvider(Options(key), handler);
            try
            {
                await foreach (var _ in provider.StreamAsync(Request(stream: true), CancellationToken.None))
                {
                }
                throw new InvalidOperationException("Malformed stream JSON was accepted.");
            }
            catch (AiInferenceProviderException ex) when (ex.Kind == AiProviderErrorKind.InvalidResponse)
            {
            }
        }
        // Cancellation propagates as OperationCanceledException.
        {
            var handler = new StubHandler(async (_, ct) =>
            {
                await Task.Delay(Timeout.Infinite, ct);
                return JsonResponse(HttpStatusCode.OK, "{}");
            });
            using var provider = new OpenAiCompatibleInferenceProvider(Options(key), handler);
            using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(50));
            try
            {
                await provider.CompleteAsync(Request(), cts.Token);
                throw new InvalidOperationException("Provider cancellation was swallowed.");
            }
            catch (OperationCanceledException)
            {
            }
        }
        var secret = new SecretValue("sk-synthetic-secret-agt01");
        if ((secret.ToString() ?? "").Contains("sk-synthetic", StringComparison.Ordinal) ||
            (Options(key).ToString() ?? "").Contains(key, StringComparison.Ordinal))
            throw new InvalidOperationException("Secret value string representation was not redacted.");
    }

    private static async Task TestMockProviderAsync()
    {
        var options = new AiGatewayOptions
        {
            Provider = "mock",
            Model = "mock-model",
            MaxOutputTokens = 128,
            ContextWindow = 2048,
            TimeoutMs = 2000
        };
        var provider = new MockInferenceProvider(options);
        var schema = "{\"type\":\"object\",\"additionalProperties\":false,\"required\":[\"title\"]," +
                     "\"properties\":{\"title\":{\"type\":\"string\",\"maxLength\":50}}}";
        var request = new AiInferenceProviderRequest(
            Guid.NewGuid(), "task_capture", "mock-model",
            [new AiProviderMessage("system", "Return JSON."), new AiProviderMessage("user", "{\"user_input\":{\"text\":\"synthetic\"}}")],
            AiGatewayResponseFormats.JsonObject, schema, 128, false);
        var result = await provider.CompleteAsync(request, CancellationToken.None);
        using (var doc = JsonDocument.Parse(result.Text))
        {
            if (doc.RootElement.GetProperty("title").GetString() != "synthetic-task_capture")
                throw new InvalidOperationException("Mock provider schema-shaped output mismatch.");
        }
        if (result.Usage is null || result.Usage.ReportedByProvider)
            throw new InvalidOperationException("Mock provider usage metadata mismatch.");
        var text = new StringBuilder();
        AiInferenceProviderResult? streamed = null;
        await foreach (var item in provider.StreamAsync(request with { Stream = true }, CancellationToken.None))
        {
            if (item.Kind == AiStreamEventKind.Delta) text.Append(item.Delta);
            else if (item.Kind == AiStreamEventKind.Completed) streamed = item.Result;
        }
        if (text.ToString() != result.Text || streamed?.Text != result.Text)
            throw new InvalidOperationException("Mock provider streaming mismatch.");
        var textResult = await provider.CompleteAsync(
            request with { ResponseFormat = AiGatewayResponseFormats.Text, ResponseSchemaJson = null },
            CancellationToken.None);
        if (!textResult.Text.StartsWith("synthetic mock response", StringComparison.Ordinal))
            throw new InvalidOperationException("Mock provider text response mismatch.");
    }

    private static HttpResponseMessage JsonResponse(HttpStatusCode status, string body) => new(status)
    {
        Content = new StringContent(body, Encoding.UTF8, "application/json")
    };

    private sealed class StubHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken) => handler(request, cancellationToken);
    }
}
