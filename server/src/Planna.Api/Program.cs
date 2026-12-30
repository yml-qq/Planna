using System.Net;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Planna.Application.Tasks;
using Planna.Application.Identity;
using Planna.Application.Tags;
using Planna.Application.Sync;
using Planna.Application.Ai;
using Planna.Application.Export;
using Planna.Application.Focus;
using Planna.Application.Goals;
using Planna.Application.Notes;
using Planna.Application.Reminders;
using Planna.Application.Habits;
using Planna.Application.Privacy;
using Planna.Api.Identity;
using Planna.Api.Lists;
using Planna.Api.Me;
using Planna.Api.Sync;
using Planna.Api.Tags;
using Planna.Api.Tasks;
using Planna.Api.Ai;
using Planna.Api.Focus;
using Planna.Api.Goals;
using Planna.Api.Notes;
using Planna.Infrastructure.Calendar;
using Planna.Application.Calendar;
using Planna.Api.Calendar;
using Planna.Api.Reminders;
using Planna.Api.Habits;
using Planna.Api.Http;
using Planna.Infrastructure.Identity;
using Planna.Infrastructure.Persistence;
using Planna.Infrastructure.Sync;
using Planna.Infrastructure.Tasks;
using Planna.Infrastructure.Tags;
using Planna.Infrastructure.Ai;
using Planna.Infrastructure.Export;
using Planna.Infrastructure.Focus;
using Planna.Infrastructure.Goals;
using Planna.Infrastructure.Notes;
using Planna.Infrastructure.Reminders;
using Planna.Infrastructure.Habits;
using Planna.Infrastructure.Privacy;

var builder = WebApplication.CreateBuilder(args);
var connection = builder.Configuration["PLANNADB_CONNECTION"]
    ?? throw new InvalidOperationException("PLANNADB_CONNECTION is required.");
var issuer = builder.Configuration["JWT_ISSUER"]
    ?? throw new InvalidOperationException("JWT_ISSUER is required.");
var audience = builder.Configuration["JWT_AUDIENCE"]
    ?? throw new InvalidOperationException("JWT_AUDIENCE is required.");
var signingKey = builder.Configuration["JWT_SIGNING_KEY"]
    ?? throw new InvalidOperationException("JWT_SIGNING_KEY is required.");
if (Encoding.UTF8.GetByteCount(signingKey) < 32)
    throw new InvalidOperationException("JWT_SIGNING_KEY must contain at least 32 bytes.");
var codePepper = builder.Configuration["AUTH_CODE_PEPPER"]
    ?? throw new InvalidOperationException("AUTH_CODE_PEPPER is required.");
if (Encoding.UTF8.GetByteCount(codePepper) < 32)
    throw new InvalidOperationException("AUTH_CODE_PEPPER must contain at least 32 bytes.");
var outboxKey = builder.Configuration["AUTH_OUTBOX_KEY"]
    ?? throw new InvalidOperationException("AUTH_OUTBOX_KEY is required.");
var trustedProxies = (builder.Configuration["AUTH_TRUSTED_PROXIES"] ?? "")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .Select(value => IPAddress.TryParse(value, out var address) ? address :
        throw new InvalidOperationException("AUTH_TRUSTED_PROXIES must contain IP addresses."))
    .ToArray();
if (trustedProxies.Length > 0)
{
    builder.Services.Configure<ForwardedHeadersOptions>(options =>
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor;
        options.ForwardLimit = 1;
        options.KnownProxies.Clear();
        options.KnownIPNetworks.Clear();
        foreach (var proxy in trustedProxies)
            options.KnownProxies.Add(proxy);
    });
}

builder.Services.AddDbContext<TaskWriteContext>(options => options.UseNpgsql(connection));
builder.Services.AddDbContext<AuthContext>(options => options.UseNpgsql(connection));
builder.Services.AddSingleton(new LoginCodeCipher(outboxKey));
builder.Services.AddScoped<ICreateTask, CreateTaskService>();
builder.Services.AddScoped<ITaskReadQuery>(_ => new TaskReadQuery(connection));
builder.Services.AddScoped<IUpdateTask, TaskUpdateService>();
builder.Services.AddScoped<IDeleteTask, TaskDeleteService>();
builder.Services.AddScoped<ICompleteTask, TaskCompleteService>();
builder.Services.AddScoped<IReopenTask, TaskReopenService>();
builder.Services.AddScoped<ITaskListReadQuery>(_ => new TaskListQuery(connection));
builder.Services.AddScoped<ICreateTaskList, ListCreateService>();
builder.Services.AddScoped<IUpdateTaskList, ListUpdateService>();
builder.Services.AddScoped<IDeleteTaskList, ListDeleteService>();
builder.Services.AddScoped<ITagReadQuery>(_ => new TagQuery(connection));
builder.Services.AddScoped<ICreateTag, TagCreateService>();
builder.Services.AddScoped<IUpdateTag, TagUpdateService>();
builder.Services.AddScoped<IDeleteTag, TagDeleteService>();
builder.Services.AddScoped<ITaskTagQuery>(_ => new TaskTagQuery(connection));
builder.Services.AddScoped<ISetTaskTags, SetTaskTagsService>();
builder.Services.AddScoped<IStepReadQuery>(_ => new StepQuery(connection));
builder.Services.AddScoped<ICreateStep, StepCreateService>();
builder.Services.AddScoped<IUpdateStep, StepUpdateService>();
builder.Services.AddScoped<IDeleteStep, StepDeleteService>();
builder.Services.AddScoped<ISyncPullQuery>(sp => new SyncPullQuery(connection, sp.GetRequiredService<TimeProvider>()));
builder.Services.AddScoped<ISyncPushCommand, SyncPushService>();
builder.Services.AddScoped<ISyncBootstrapQuery>(_ => new SyncBootstrapQuery(connection));
builder.Services.AddScoped<IPutRecurrence, RecurrenceService>();
builder.Services.AddScoped<IDeleteRecurrence, RecurrenceService>();
builder.Services.AddScoped<IRecurrenceQuery>(_ => new RecurrenceQuery(connection));
builder.Services.AddScoped<IPatchOccurrence, OccurrencePatchService>();
if (!string.Equals(builder.Configuration["AI_PROVIDER"], "none", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddSingleton<IAiParseProvider, RuleBasedParseProvider>();
    builder.Services.AddSingleton<IAiBreakdownProvider, RuleBasedBreakdownProvider>();
    builder.Services.AddScoped<ICreateBreakdown, BreakdownService>();
    builder.Services.AddScoped<IEditBreakdown, BreakdownService>();
    builder.Services.AddScoped<IApplyBreakdown, BreakdownService>();
    builder.Services.AddSingleton<IPlanScheduler, RuleBasedPlanScheduler>();
    builder.Services.AddScoped<IProposePlan, PlanService>();
    builder.Services.AddScoped<IApplyPlan, PlanService>();
}
builder.Services.AddScoped<IAccountExportService>(sp =>
    new AccountExportService(connection, sp.GetRequiredService<TimeProvider>()));
builder.Services.AddScoped<IAiConsent, AiConsentService>();
var aiGatewayOptions = AiGatewayOptions.FromConfiguration(builder.Configuration);
builder.Services.AddSingleton(aiGatewayOptions);
builder.Services.AddSingleton<AiGatewayActiveRegistry>();
builder.Services.AddSingleton(sp =>
    new AiGatewayUsageStore(connection, sp.GetRequiredService<TimeProvider>()));
if (aiGatewayOptions.Provider == "mock")
{
    builder.Services.AddSingleton<IAiInferenceProvider, MockInferenceProvider>();
}
else if (aiGatewayOptions.Provider == "openai_compatible")
{
    builder.Services.AddSingleton<IAiInferenceProvider>(_ =>
        new OpenAiCompatibleInferenceProvider(aiGatewayOptions));
}
builder.Services.AddScoped<IAiGatewayService, AiGatewayService>();
builder.Services.AddScoped<IHabitCreate, HabitService>();
builder.Services.AddScoped<IHabitUpdate, HabitService>();
builder.Services.AddScoped<IHabitDelete, HabitService>();
builder.Services.AddScoped<IHabitQuery, HabitService>();
builder.Services.AddScoped<IHabitLogUpsert, HabitLogService>();
builder.Services.AddScoped<IFocusSessionService, FocusSessionService>();
builder.Services.AddScoped<IGoalService, GoalService>();
builder.Services.AddScoped<IReminderService, ReminderService>();
builder.Services.AddScoped<INoteService, NoteService>();
builder.Services.AddScoped<INoteAttachmentService, NoteAttachmentService>();
builder.Services.AddSingleton<INoteAttachmentCleanup>(_ =>
    new NoteAttachmentCleanup(connection, builder.Configuration));
builder.Services.AddScoped<IWorkdayOverrideService, WorkdayOverrideService>();
builder.Services.AddScoped<IHabitLogQuery, HabitLogService>();
builder.Services.AddScoped<IHabitStreakQuery, HabitLogService>();
builder.Services.AddScoped<IAccountDeletionService>(sp => new AccountDeletionService(
    sp.GetRequiredService<TaskWriteContext>(), sp.GetRequiredService<IStepUpService>(),
    sp.GetRequiredService<TimeProvider>()));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<IAccessTokenIssuer>(sp => new AccessTokenIssuer(
    issuer, audience, signingKey, sp.GetRequiredService<TimeProvider>()));
builder.Services.AddSingleton<IPasswordHasher, Argon2idPasswordHasher>();
builder.Services.AddScoped<IAuthService>(sp => new AuthService(
    sp.GetRequiredService<AuthContext>(), sp.GetRequiredService<LoginCodeCipher>(),
    sp.GetRequiredService<IAccessTokenIssuer>(), sp.GetRequiredService<IPasswordHasher>(),
    sp.GetRequiredService<TimeProvider>(), codePepper));
builder.Services.AddScoped<IStepUpService>(sp => new StepUpService(
    sp.GetRequiredService<AuthContext>(), sp.GetRequiredService<LoginCodeCipher>(),
    sp.GetRequiredService<TimeProvider>(), codePepper));
builder.Services.AddScoped<IDeviceSessionQuery>(_ => new DeviceSessionQuery(connection));
builder.Services.AddScoped<IRevokeDeviceSession, RevokeDeviceSession>();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                if (!Guid.TryParse(context.Principal?.FindFirst("sub")?.Value, out var owner) ||
                    !Guid.TryParse(context.Principal?.FindFirst("sid")?.Value, out var session))
                {
                    context.Fail("Missing session claims.");
                    return;
                }
                var auth = context.HttpContext.RequestServices.GetRequiredService<AuthContext>();
                var user = await auth.Users.AsNoTracking().FirstOrDefaultAsync(x => x.Id == owner);
                if (user?.DeletedAt is not null)
                {
                    context.HttpContext.Items["AuthError"] = "ACCOUNT_DELETED";
                    context.Fail("Account deleted.");
                    return;
                }
                if (user is null || !await auth.Sessions.AsNoTracking().AnyAsync(x =>
                    x.Id == session && x.UserId == owner && x.RevokedAt == null))
                    context.Fail("Session revoked or missing.");
            },
            OnChallenge = context =>
            {
                context.HandleResponse();
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return context.Response.WriteAsJsonAsync(new
                {
                    request_id = context.HttpContext.TraceIdentifier,
                    error = new
                    {
                        code = context.HttpContext.Items["AuthError"] as string ?? "UNAUTHORIZED",
                        message = context.HttpContext.Items["AuthError"] as string ?? "UNAUTHORIZED",
                        retryable = false
                    }
                });
            }
        };
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = issuer,
            ValidateAudience = true,
            ValidAudience = audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
            ValidateLifetime = true,
            ClockSkew = TimeSpan.Zero
        };
    });
builder.Services.AddAuthorization();
var aiRateLimitPerMinute = 60;
if (builder.Configuration["AI_RATE_LIMIT_PER_MINUTE"] is { } configuredAiLimit &&
    (!int.TryParse(configuredAiLimit, out aiRateLimitPerMinute) || aiRateLimitPerMinute is < 1 or > 10000))
    throw new InvalidOperationException("AI_RATE_LIMIT_PER_MINUTE must be between 1 and 10000.");
builder.Services.AddApiSecurity(aiRateLimitPerMinute);

var app = builder.Build();
if (trustedProxies.Length > 0) app.UseForwardedHeaders();
app.UseApiSecurity();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.MapGet("/health/live", () => TypedResults.Ok(new { status = "ok" }));
app.MapTaskEndpoints();
app.MapAuthEndpoints();
app.MapStepUpEndpoints();
app.MapDeviceEndpoints();
app.MapListEndpoints();
app.MapTagEndpoints();
app.MapStepEndpoints();
app.MapSyncEndpoints();
app.MapRecurrenceEndpoints();
app.MapAiEndpoints();
app.MapHabitEndpoints();
app.MapFocusEndpoints();
app.MapGoalEndpoints();
app.MapReminderEndpoints();
app.MapNoteEndpoints();
app.MapCalendarEndpoints();
app.MapMeEndpoints();
app.Run();

public partial class Program;
