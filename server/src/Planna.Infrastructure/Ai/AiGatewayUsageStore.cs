using System.Collections.Concurrent;
using Dapper;
using Npgsql;
using Planna.Application.Ai;

namespace Planna.Infrastructure.Ai;

public sealed class AiGatewayActiveRegistry
{
    private readonly ConcurrentDictionary<(Guid Owner, Guid Request), CancellationTokenSource> _active = new();

    public void Register(Guid ownerId, Guid requestId, CancellationTokenSource cancellation)
    {
        if (!_active.TryAdd((ownerId, requestId), cancellation))
            cancellation.Dispose();
    }

    public bool TryCancel(Guid ownerId, Guid requestId)
    {
        if (!_active.TryGetValue((ownerId, requestId), out var cancellation)) return false;
        try
        {
            cancellation.Cancel();
            return true;
        }
        catch (ObjectDisposedException)
        {
            return false;
        }
    }

    public void Remove(Guid ownerId, Guid requestId) => _active.TryRemove((ownerId, requestId), out _);
}

public sealed record AiGatewayReservation(Guid RequestId, DateTimeOffset CreatedAt);

public sealed record AiGatewayBudgetSnapshot(int Calls, long Tokens, decimal Cost, DateTimeOffset ResetsAt);

public sealed record AiGatewayUsageCompletion(
    string Status,
    string? ErrorCode,
    int InputTokens,
    int OutputTokens,
    int TotalTokens,
    decimal CostAmount,
    string CostSource,
    int LatencyMs);

public sealed class AiGatewayUsageStore(string connectionString, TimeProvider clock)
{
    public async Task<AiGatewayReservation> ReserveAsync(Guid ownerId, string purpose, string provider,
        string model, bool stream, int estimatedInputTokens, int reservedOutputTokens, decimal reservedCost,
        AiGatewayOptions options, CancellationToken ct)
    {
        var now = TruncateToMicroseconds(clock.GetUtcNow());
        var dayStart = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero);
        var dayEnd = dayStart.AddDays(1);
        var reservedTokens = checked(estimatedInputTokens + reservedOutputTokens);
        var roundedReservedCost = RoundCost(reservedCost);
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await connection.ExecuteAsync(new CommandDefinition(
            "SELECT pg_advisory_xact_lock(hashtextextended(@Key, 0))",
            new { Key = "ai-budget:" + ownerId.ToString("N") }, transaction, cancellationToken: ct));
        var active = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT count(*)::int FROM users WHERE id=@Owner AND deleted_at IS NULL",
            new { Owner = ownerId }, transaction, cancellationToken: ct));
        if (active != 1) throw new AiGatewayException(401, "ACCOUNT_DELETED", false);

        // Admission quota: serialize reservations per owner and count actual usage after completion.
        // Provider-reported usage can exceed a reservation, so this is not a hard spend cap.
        var aggregate = await connection.QuerySingleAsync<UsageAggregateRow>(new CommandDefinition("""
            SELECT count(*)::int AS "Calls",
                COALESCE(SUM(CASE WHEN status IN ('completed','invalid_output') THEN total_tokens
                    ELSE GREATEST(total_tokens, reserved_tokens) END), 0)::bigint AS "Tokens",
                COALESCE(SUM(CASE WHEN status IN ('completed','invalid_output') THEN cost_amount
                    ELSE GREATEST(cost_amount, reserved_cost_amount) END), 0)::numeric AS "Cost"
            FROM ai_gateway_usage
            WHERE owner_id=@Owner AND created_at >= @Start AND created_at < @End
            """, new { Owner = ownerId, Start = dayStart.UtcDateTime, End = dayEnd.UtcDateTime },
            transaction, cancellationToken: ct));
        if (aggregate.Calls >= options.MaxCallsPerDay)
            throw BudgetExceeded("calls", aggregate.Calls, options.MaxCallsPerDay, dayEnd);
        if (aggregate.Tokens + reservedTokens > options.MaxTokensPerDay)
            throw BudgetExceeded("tokens", aggregate.Tokens, options.MaxTokensPerDay, dayEnd);
        if (aggregate.Cost + roundedReservedCost > options.MaxCostPerDay)
            throw BudgetExceeded("cost", aggregate.Cost, options.MaxCostPerDay, dayEnd);

        var requestId = Guid.NewGuid();
        await connection.ExecuteAsync(new CommandDefinition("""
            INSERT INTO ai_gateway_usage(
                id, owner_id, request_id, purpose, provider, model, stream, status,
                estimated_input_tokens, reserved_output_tokens, reserved_tokens, reserved_cost_amount,
                currency, cost_source, created_at, updated_at)
            VALUES(@Id, @Owner, @Request, @Purpose, @Provider, @Model, @Stream, 'pending',
                @EstimatedInput, @ReservedOutput, @ReservedTokens, @ReservedCost,
                @Currency, 'unknown', @Now, @Now)
            """, new
        {
            Id = Guid.NewGuid(),
            Owner = ownerId,
            Request = requestId,
            Purpose = purpose,
            Provider = provider,
            Model = model,
            Stream = stream,
            EstimatedInput = estimatedInputTokens,
            ReservedOutput = reservedOutputTokens,
            ReservedTokens = reservedTokens,
            ReservedCost = roundedReservedCost,
            Currency = options.Currency,
            Now = now.UtcDateTime
        }, transaction, cancellationToken: ct));
        await transaction.CommitAsync(ct);
        return new AiGatewayReservation(requestId, now);
    }

    public async Task CompleteAsync(Guid ownerId, Guid requestId, AiGatewayUsageCompletion completion,
        CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await connection.ExecuteAsync(new CommandDefinition(
            "SELECT pg_advisory_xact_lock(hashtextextended(@Key, 0))",
            new { Key = "ai-budget:" + ownerId.ToString("N") }, transaction, cancellationToken: ct));
        await connection.ExecuteAsync(new CommandDefinition("""
            UPDATE ai_gateway_usage
            SET status=@Status, error_code=@ErrorCode, input_tokens=@InputTokens,
                output_tokens=@OutputTokens, total_tokens=@TotalTokens, cost_amount=@CostAmount,
                cost_source=@CostSource, latency_ms=@LatencyMs, updated_at=@Now
            WHERE owner_id=@Owner AND request_id=@Request AND status='pending'
            """, new
        {
            Owner = ownerId,
            Request = requestId,
            Status = completion.Status,
            ErrorCode = completion.ErrorCode,
            completion.InputTokens,
            completion.OutputTokens,
            completion.TotalTokens,
            CostAmount = RoundCost(completion.CostAmount),
            completion.CostSource,
            completion.LatencyMs,
            Now = now.UtcDateTime
        }, transaction, cancellationToken: ct));
        await transaction.CommitAsync(ct);
    }

    public async Task<AiGatewayBudgetSnapshot> GetBudgetAsync(Guid ownerId, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var dayStart = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero);
        var dayEnd = dayStart.AddDays(1);
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        var aggregate = await connection.QuerySingleAsync<UsageAggregateRow>(new CommandDefinition("""
            SELECT count(*)::int AS "Calls",
                COALESCE(SUM(CASE WHEN status IN ('completed','invalid_output') THEN total_tokens
                    ELSE GREATEST(total_tokens, reserved_tokens) END), 0)::bigint AS "Tokens",
                COALESCE(SUM(CASE WHEN status IN ('completed','invalid_output') THEN cost_amount
                    ELSE GREATEST(cost_amount, reserved_cost_amount) END), 0)::numeric AS "Cost"
            FROM ai_gateway_usage
            WHERE owner_id=@Owner AND created_at >= @Start AND created_at < @End
            """, new { Owner = ownerId, Start = dayStart.UtcDateTime, End = dayEnd.UtcDateTime },
            cancellationToken: ct));
        return new AiGatewayBudgetSnapshot(aggregate.Calls, aggregate.Tokens, aggregate.Cost, dayEnd);
    }

    public async Task<IReadOnlyList<AiGatewayUsageRecordView>> ListAsync(Guid ownerId, int limit,
        CancellationToken ct)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        var rows = await connection.QueryAsync<UsageRecordRow>(new CommandDefinition("""
            SELECT request_id AS "RequestId", purpose AS "Purpose", provider AS "Provider",
                model AS "Model", stream AS "Stream", status AS "Status", error_code AS "ErrorCode",
                input_tokens AS "InputTokens", output_tokens AS "OutputTokens",
                total_tokens AS "TotalTokens", cost_amount AS "CostAmount", currency AS "Currency",
                cost_source AS "CostSource", latency_ms AS "LatencyMs", created_at AS "CreatedAt"
            FROM ai_gateway_usage
            WHERE owner_id=@Owner
            ORDER BY created_at DESC, id DESC
            LIMIT @Limit
            """, new { Owner = ownerId, Limit = limit }, cancellationToken: ct));
        return rows.Select(row => new AiGatewayUsageRecordView(
            row.RequestId, row.Purpose, row.Provider, row.Model, row.Stream, row.Status, row.ErrorCode,
            row.InputTokens, row.OutputTokens, row.TotalTokens, row.CostAmount, row.Currency,
            row.CostSource, row.LatencyMs,
            new DateTimeOffset(DateTime.SpecifyKind(row.CreatedAt, DateTimeKind.Utc)))).ToList();
    }

    private static AiGatewayException BudgetExceeded(string budget, decimal used, decimal limit,
        DateTimeOffset resetsAt) => new(429, "BUDGET_EXCEEDED", true, new Dictionary<string, object?>
        {
            ["budget"] = budget,
            ["used"] = used,
            ["limit"] = limit,
            ["resets_at"] = resetsAt
        });

    private static decimal RoundCost(decimal value) =>
        Math.Round(value, 6, MidpointRounding.AwayFromZero);

    private static DateTimeOffset TruncateToMicroseconds(DateTimeOffset value) =>
        new(value.Ticks - value.Ticks % 10, TimeSpan.Zero);

    private sealed class UsageAggregateRow
    {
        public int Calls { get; set; }
        public long Tokens { get; set; }
        public decimal Cost { get; set; }
    }

    private sealed class UsageRecordRow
    {
        public Guid RequestId { get; set; }
        public string Purpose { get; set; } = "";
        public string Provider { get; set; } = "";
        public string Model { get; set; } = "";
        public bool Stream { get; set; }
        public string Status { get; set; } = "";
        public string? ErrorCode { get; set; }
        public int InputTokens { get; set; }
        public int OutputTokens { get; set; }
        public int TotalTokens { get; set; }
        public decimal CostAmount { get; set; }
        public string Currency { get; set; } = "";
        public string CostSource { get; set; } = "";
        public int? LatencyMs { get; set; }
        public DateTime CreatedAt { get; set; }
    }
}
