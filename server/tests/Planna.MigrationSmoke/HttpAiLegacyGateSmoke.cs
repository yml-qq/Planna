using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using Planna.Application.Ai;
using static GatewayHttp;

internal static class HttpAiLegacyGateSmoke
{
    public static async Task RunAsync(NpgsqlConnection db)
    {
        var owner = Guid.NewGuid();
        var session = Guid.NewGuid();
        var list = Guid.NewGuid();
        var task = Guid.NewGuid();
        var goal = Guid.NewGuid();
        await ExecAsync(db, "INSERT INTO users(id,email) VALUES($1,$2)", owner, "agt01-legacy-" + owner.ToString("N")[..8] + "@example.test");
        await ExecAsync(db, "INSERT INTO owner_sync_clocks(owner_id) VALUES($1)", owner);
        await AddSessionAsync(db, owner, session);
        await ExecAsync(db, "INSERT INTO task_lists(id,owner_id,name,kind) VALUES($1,$2,'Synthetic list','custom')", list, owner);
        await ExecAsync(db, "INSERT INTO tasks(id,owner_id,list_id,title,version) VALUES($1,$2,$3,'Synthetic task',1)", task, owner, list);
        await ExecAsync(db, "INSERT INTO goals(id,owner_id,title,description) VALUES($1,$2,'Synthetic goal','synthetic goal body')", goal, owner);

        var externalParse = new ExternalParseProvider();
        var externalBreakdown = new ExternalBreakdownProvider();
        var externalPlanner = new ExternalPlanner();
        var settings = new Dictionary<string, string>
        {
            ["AI_PROVIDER"] = "rule_based",
            ["AI_GATEWAY_PROVIDER"] = "none"
        };
        await using var factory = CreateFactory(db, settings, services =>
        {
            services.RemoveAll<IAiParseProvider>();
            services.RemoveAll<IAiBreakdownProvider>();
            services.RemoveAll<IPlanScheduler>();
            services.AddSingleton<IAiParseProvider>(externalParse);
            services.AddSingleton<IAiBreakdownProvider>(externalBreakdown);
            services.AddSingleton<IPlanScheduler>(externalPlanner);
        });
        using var client = factory.CreateClient();
        var token = IssueToken(factory, owner, session);

        // Parse: legacy consent is required; an external provider also needs gateway input.current.
        await AssertErrorAsync(await ParseAsync(client, token, "modify"), HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");
        await PutConsentAsync(client, token, ["task_drafts"], []);
        await AssertErrorAsync(await ParseAsync(client, token, "modify"), HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");
        if (externalParse.Calls != 0)
            throw new InvalidOperationException("External parse provider was called without gateway input consent.");

        // Breakdown: external provider requires tasks.read (and input.current when guidance is present).
        await AssertErrorAsync(await BreakdownAsync(client, token, task, Guid.NewGuid(),
            "{\"expected_version\":1}"), HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");
        if (externalBreakdown.Calls != 0 ||
            await ScalarAsync(db, "SELECT count(*) FROM ai_breakdown_drafts WHERE owner_id=$1", owner) != 0)
            throw new InvalidOperationException("External breakdown provider or draft was created without consent.");
        await PutConsentAsync(client, token, ["task_drafts"], ["tasks.read"]);
        Check(await BreakdownAsync(client, token, task, Guid.NewGuid(),
            "{\"expected_version\":1}"), HttpStatusCode.Created);
        if (externalBreakdown.Calls != 1)
            throw new InvalidOperationException("Authorized external breakdown provider was not called.");
        await AssertErrorAsync(await BreakdownAsync(client, token, task, Guid.NewGuid(),
            "{\"expected_version\":1,\"guidance\":\"synthetic guidance\"}"),
            HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");
        if (externalBreakdown.Calls != 1)
            throw new InvalidOperationException("External breakdown with guidance skipped input consent.");

        // Parse still blocked until input.current is granted; then succeeds.
        await AssertErrorAsync(await ParseAsync(client, token, "modify"), HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");
        await PutConsentAsync(client, token, ["task_drafts"], ["tasks.read", "input.current"]);
        Check(await ParseAsync(client, token, "modify"), HttpStatusCode.OK);
        if (externalParse.Calls != 1)
            throw new InvalidOperationException("Authorized external parse provider was not called.");
        Check(await BreakdownAsync(client, token, task, Guid.NewGuid(),
            "{\"expected_version\":1,\"guidance\":\"synthetic guidance\"}"), HttpStatusCode.Created);

        // Plan: external scheduler needs tasks.read + calendar.read.
        Check(await ParseAsync(client, token, "modify"), HttpStatusCode.OK);
        await AssertErrorAsync(await PlanAsync(client, token, task), HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");
        if (externalPlanner.Calls != 0)
            throw new InvalidOperationException("External plan scheduler was called without calendar consent.");

        // Goal preview: external provider needs goals.read (and input.current when guidance is present).
        await AssertErrorAsync(await GoalPreviewAsync(client, token, goal, "{}"), HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");
        await AssertErrorAsync(await GoalPreviewAsync(client, token, goal, "{\"guidance\":\"synthetic\"}"),
            HttpStatusCode.Forbidden, "AI_SCOPE_DENIED");

        await PutConsentAsync(client, token, ["task_drafts"],
            ["tasks.read", "input.current", "calendar.read", "goals.read"]);
        Check(await PlanAsync(client, token, task), HttpStatusCode.OK);
        if (externalPlanner.Calls != 1)
            throw new InvalidOperationException("Authorized external plan scheduler was not called.");
        Check(await GoalPreviewAsync(client, token, goal, "{}"), HttpStatusCode.OK);
        Check(await GoalPreviewAsync(client, token, goal, "{\"guidance\":\"synthetic\"}"), HttpStatusCode.OK);
        if (externalBreakdown.Calls < 4)
            throw new InvalidOperationException("Authorized external goal preview provider was not called.");
        Console.WriteLine("PASS: legacy AI routes gate external providers behind persisted gateway scopes (parse/breakdown/plan/goal)");
    }

    private static async Task PutConsentAsync(HttpClient client, string token, string[] legacyScopes,
        string[] gatewayScopes)
    {
        var body = JsonSerializer.Serialize(new { allowed_scopes = legacyScopes, gateway_scopes = gatewayScopes });
        var response = await SendJsonAsync(client, HttpMethod.Put, "/ai/consent", token, body, Guid.NewGuid());
        Check(response, HttpStatusCode.OK);
    }

    private static async Task<HttpResponseMessage> ParseAsync(HttpClient client, string token, string input)
    {
        var body = "{\"input\":" + JsonSerializer.Serialize(input) +
                   ",\"context\":{\"time_zone\":\"Asia/Shanghai\",\"now\":\"2026-12-30T00:00:00Z\"}," +
                   "\"allowed_scopes\":[\"task_drafts\"]}";
        return await SendJsonAsync(client, HttpMethod.Post, "/ai/parse", token, body);
    }

    private static Task<HttpResponseMessage> BreakdownAsync(HttpClient client, string token, Guid taskId,
        Guid key, string body) =>
        SendJsonAsync(client, HttpMethod.Post, "/ai/tasks/" + taskId + "/breakdowns", token, body, key);

    private static Task<HttpResponseMessage> PlanAsync(HttpClient client, string token, Guid taskId) =>
        SendJsonAsync(client, HttpMethod.Post, "/ai/plans", token,
            "{\"task_ids\":[\"" + taskId + "\"],\"range_start\":\"2026-12-30T01:00:00Z\"," +
            "\"range_end\":\"2026-12-30T02:00:00Z\"}");

    private static Task<HttpResponseMessage> GoalPreviewAsync(HttpClient client, string token, Guid goalId,
        string body) =>
        SendJsonAsync(client, HttpMethod.Post, "/ai/goals/" + goalId + "/breakdowns/preview", token, body);

    private sealed class ExternalParseProvider : IAiParseProvider
    {
        public bool UsesExternalModel => true;
        public int Calls;
        public Task<AiParseResponse> ParseAsync(AiParseInput input, CancellationToken ct)
        {
            Interlocked.Increment(ref Calls);
            return Task.FromResult(new AiParseResponse("create_task",
                [new AiParseDraft("synthetic", null, input.TimeZone, [])], [], []));
        }
    }

    private sealed class ExternalBreakdownProvider : IAiBreakdownProvider
    {
        public bool UsesExternalModel => true;
        public int Calls;
        public IReadOnlyList<BreakdownStepView> Generate(string title, string? guidance)
        {
            Interlocked.Increment(ref Calls);
            return [new BreakdownStepView(Guid.NewGuid(), "Synthetic step", null, 0)];
        }
    }

    private sealed class ExternalPlanner : IPlanScheduler
    {
        public bool UsesExternalModel => true;
        public int Calls;
        public PlanSchedule Build(IReadOnlyList<SchedulableTask> tasks, DateTimeOffset rangeStart,
            DateTimeOffset rangeEnd, IReadOnlyList<ExistingBlock> existing)
        {
            Interlocked.Increment(ref Calls);
            return new PlanSchedule([], [], [], "synthetic external plan");
        }
    }
}
