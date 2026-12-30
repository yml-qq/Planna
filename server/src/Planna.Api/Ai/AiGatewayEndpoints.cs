using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Planna.Application.Ai;

namespace Planna.Api.Ai;

public static class AiGatewayEndpoints
{
    private static readonly JsonSerializerOptions SseJsonOptions = new(JsonSerializerDefaults.Web);

    public static RouteGroupBuilder MapAiGatewayEndpoints(this RouteGroupBuilder group)
    {
        group.MapGet("/capabilities", GetCapabilities).WithName("GetAiCapabilities");
        group.MapGet("/config", GetConfig).WithName("GetAiConfig");
        group.MapGet("/usage", GetUsage).WithName("GetAiGatewayUsage");
        group.MapPost("/inference", Inference).WithName("CreateAiInference");
        group.MapPost("/inference/{id}/cancel", CancelInference).WithName("CancelAiInference");
        return group;
    }

    private static Guid? Owner(HttpContext http) =>
        Guid.TryParse(http.User.FindFirstValue("sub"), out var owner) && owner != Guid.Empty ? owner : null;

    private static async Task<IResult> GetCapabilities(HttpContext http, CancellationToken ct)
    {
        if (Owner(http) is not { } owner) return Error(http, 401, "UNAUTHORIZED");
        var service = http.RequestServices.GetRequiredService<IAiGatewayService>();
        return TypedResults.Ok(await service.GetCapabilitiesAsync(owner, ct));
    }

    private static IResult GetConfig(HttpContext http)
    {
        if (Owner(http) is null) return Error(http, 401, "UNAUTHORIZED");
        var service = http.RequestServices.GetRequiredService<IAiGatewayService>();
        return TypedResults.Ok(service.GetConfig());
    }

    private static async Task<IResult> GetUsage(HttpContext http, int? limit, CancellationToken ct)
    {
        if (Owner(http) is not { } owner) return Error(http, 401, "UNAUTHORIZED");
        var take = limit ?? 20;
        if (take is < 1 or > 100) return Error(http, 400, "INVALID_REQUEST");
        var service = http.RequestServices.GetRequiredService<IAiGatewayService>();
        return TypedResults.Ok(await service.GetUsageAsync(owner, take, ct));
    }

    private static async Task<IResult> CancelInference(HttpContext http, string id, CancellationToken ct)
    {
        if (Owner(http) is not { } owner) return Error(http, 401, "UNAUTHORIZED");
        if (!Guid.TryParse(id, out var requestId) || requestId == Guid.Empty)
            return Error(http, 400, "INVALID_REQUEST");
        var service = http.RequestServices.GetRequiredService<IAiGatewayService>();
        var result = await service.CancelAsync(owner, requestId, ct);
        return result is null ? Error(http, 404, "INFERENCE_NOT_FOUND") : TypedResults.Ok(result);
    }

    private static async Task Inference(HttpContext http, AiGatewayInferenceRequest request,
        CancellationToken ct)
    {
        if (Owner(http) is not { } owner)
        {
            await WriteErrorAsync(http, 401, "UNAUTHORIZED", false, null, ct);
            return;
        }
        var service = http.RequestServices.GetRequiredService<IAiGatewayService>();
        if (request.Stream)
        {
            var started = false;
            try
            {
                await service.StreamAsync(owner, request, async (streamEvent, token) =>
                {
                    if (!started)
                    {
                        started = true;
                        http.Response.StatusCode = StatusCodes.Status200OK;
                        http.Response.ContentType = "text/event-stream; charset=utf-8";
                        http.Response.Headers.CacheControl = "no-store";
                        http.Response.Headers["X-Accel-Buffering"] = "no";
                    }
                    var payload = JsonSerializer.Serialize(
                        streamEvent.Payload, streamEvent.Payload.GetType(), SseJsonOptions);
                    var frame = "event: " + streamEvent.Name + "\ndata: " + payload + "\n\n";
                    await http.Response.Body.WriteAsync(Encoding.UTF8.GetBytes(frame), token);
                    await http.Response.Body.FlushAsync(token);
                }, ct);
            }
            catch (AiGatewayException ex) when (!started)
            {
                await WriteErrorAsync(http, ex.StatusCode, ex.Code, ex.Retryable, ex.Details, ct);
            }
            catch (OperationCanceledException) when (http.RequestAborted.IsCancellationRequested)
            {
                // Client disconnected; usage was finalized as disconnected by the gateway.
            }
            catch (IOException) when (started || http.RequestAborted.IsCancellationRequested)
            {
                // Client disconnected mid-stream.
            }
            return;
        }

        try
        {
            var result = await service.InferAsync(owner, request, ct);
            await http.Response.WriteAsJsonAsync(result, ct);
        }
        catch (AiGatewayException ex)
        {
            await WriteErrorAsync(http, ex.StatusCode, ex.Code, ex.Retryable, ex.Details, ct);
        }
    }

    private static async Task WriteErrorAsync(HttpContext http, int status, string code, bool retryable,
        IReadOnlyDictionary<string, object?>? details, CancellationToken ct)
    {
        var error = new Dictionary<string, object?>
        {
            ["code"] = code,
            ["message"] = code,
            ["retryable"] = retryable
        };
        if (details is not null) error["details"] = details;
        http.Response.StatusCode = status;
        await http.Response.WriteAsJsonAsync(new
        {
            request_id = http.TraceIdentifier,
            error
        }, cancellationToken: ct);
    }

    private static IResult Error(HttpContext http, int status, string code)
    {
        var error = new Dictionary<string, object?>
        {
            ["code"] = code,
            ["message"] = code,
            ["retryable"] = false
        };
        return TypedResults.Json(new
        {
            request_id = http.TraceIdentifier,
            error
        }, statusCode: status);
    }
}
