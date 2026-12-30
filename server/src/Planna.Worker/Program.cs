using Microsoft.EntityFrameworkCore;
using Planna.Application.Identity;
using Planna.Infrastructure.Identity;
using Planna.Infrastructure.Persistence;
using Planna.Infrastructure.Privacy;
using Planna.Application.Notes;
using Planna.Infrastructure.Notes;
using Planna.Worker;

var builder = Host.CreateApplicationBuilder(args);
var configuration = builder.Configuration;
var connection = configuration["PLANNADB_CONNECTION"]
    ?? throw new InvalidOperationException("PLANNADB_CONNECTION is required.");
var outboxKey = configuration["AUTH_OUTBOX_KEY"]
    ?? throw new InvalidOperationException("AUTH_OUTBOX_KEY is required.");
var smtpHost = configuration["SMTP_HOST"];
var smtpUser = configuration["SMTP_USER"];
var smtpPassword = configuration["SMTP_PASSWORD"];
var smtpFrom = configuration["SMTP_FROM"];
var smtpPortValue = configuration["SMTP_PORT"];
var smtpConfigured = new[] { smtpHost, smtpUser, smtpPassword, smtpFrom, smtpPortValue }
    .Any(value => !string.IsNullOrWhiteSpace(value));
var smtpPort = 0;
var smtpUseSsl = true;
if (smtpConfigured)
{
    if (string.IsNullOrWhiteSpace(smtpHost))
        throw new InvalidOperationException("SMTP_HOST is required.");
    if (string.IsNullOrWhiteSpace(smtpUser))
        throw new InvalidOperationException("SMTP_USER is required.");
    if (string.IsNullOrWhiteSpace(smtpPassword))
        throw new InvalidOperationException("SMTP_PASSWORD is required.");
    if (string.IsNullOrWhiteSpace(smtpFrom))
        throw new InvalidOperationException("SMTP_FROM is required.");
    if (!int.TryParse(smtpPortValue, out smtpPort) || smtpPort is < 1 or > 65535)
        throw new InvalidOperationException("SMTP_PORT must be a valid port.");
    if (configuration["SMTP_SSL"] is { } smtpSslValue &&
        !bool.TryParse(smtpSslValue, out smtpUseSsl))
        throw new InvalidOperationException("SMTP_SSL must be true or false.");
}
else if (!builder.Environment.IsDevelopment())
{
    throw new InvalidOperationException("SMTP_HOST is required.");
}
var retentionDays = 30;
if (configuration["PRIVACY_DELETION_RETENTION_DAYS"] is { } configuredRetention &&
    (!int.TryParse(configuredRetention, out retentionDays) || retentionDays is < 1 or > 3650))
    throw new InvalidOperationException("PRIVACY_DELETION_RETENTION_DAYS must be between 1 and 3650.");
var cleanupIntervalMinutes = 60;
if (configuration["PRIVACY_CLEANUP_INTERVAL_MINUTES"] is { } configuredInterval &&
    (!int.TryParse(configuredInterval, out cleanupIntervalMinutes) || cleanupIntervalMinutes is < 1 or > 1440))
    throw new InvalidOperationException("PRIVACY_CLEANUP_INTERVAL_MINUTES must be between 1 and 1440.");

builder.Services.AddDbContext<AuthContext>(options => options.UseNpgsql(connection));
builder.Services.AddSingleton(new LoginCodeCipher(outboxKey));
builder.Services.AddSingleton(TimeProvider.System);
if (smtpConfigured)
{
    builder.Services.AddScoped<ILoginCodeSender>(_ => new SmtpLoginCodeSender(
        smtpHost!, smtpPort, smtpUser!, smtpPassword!, smtpFrom!, smtpUseSsl));
}
else
{
    var devMailFile = configuration["PLANNA_DEV_MAIL_FILE"];
    builder.Services.AddScoped<ILoginCodeSender>(sp => new DevLoginCodeSender(
        sp.GetRequiredService<ILogger<DevLoginCodeSender>>(), devMailFile));
    Console.WriteLine(
        "[Planna.Worker] Development email mode enabled; verification codes are written to " +
        DevLoginCodeSender.ResolveFilePath(devMailFile) + " and the Worker log. No real email is sent.");
}
builder.Services.AddScoped<LoginEmailDispatcher>();
builder.Services.AddScoped<AuthQueueMaintenance>();
builder.Services.AddScoped<StepUpEmailDispatcher>();
builder.Services.AddSingleton(sp => new AccountCleanupService(connection,
    sp.GetRequiredService<ILogger<AccountCleanupService>>()));
builder.Services.AddHostedService(sp => new PrivacyCleanupWorker(
    sp.GetRequiredService<IServiceScopeFactory>(), sp.GetRequiredService<TimeProvider>(),
    sp.GetRequiredService<ILogger<PrivacyCleanupWorker>>(),
    TimeSpan.FromDays(retentionDays), TimeSpan.FromMinutes(cleanupIntervalMinutes)));
var attachmentRetentionDays = 30;
if (configuration["NOTE_ATTACHMENT_RETENTION_DAYS"] is { } attachmentRetention &&
    (!int.TryParse(attachmentRetention, out attachmentRetentionDays) ||
     attachmentRetentionDays is < 1 or > 3650))
    throw new InvalidOperationException("NOTE_ATTACHMENT_RETENTION_DAYS must be between 1 and 3650.");
var attachmentCleanupMinutes = 60;
if (configuration["NOTE_ATTACHMENT_CLEANUP_INTERVAL_MINUTES"] is { } attachmentInterval &&
    (!int.TryParse(attachmentInterval, out attachmentCleanupMinutes) ||
     attachmentCleanupMinutes is < 1 or > 1440))
    throw new InvalidOperationException(
        "NOTE_ATTACHMENT_CLEANUP_INTERVAL_MINUTES must be between 1 and 1440.");
builder.Services.AddSingleton<INoteAttachmentCleanup>(_ =>
    new NoteAttachmentCleanup(connection, configuration));
builder.Services.AddHostedService(sp => new NoteAttachmentCleanupWorker(
    sp.GetRequiredService<INoteAttachmentCleanup>(), sp.GetRequiredService<TimeProvider>(),
    sp.GetRequiredService<ILogger<NoteAttachmentCleanupWorker>>(),
    TimeSpan.FromDays(attachmentRetentionDays), TimeSpan.FromMinutes(attachmentCleanupMinutes)));
builder.Services.AddHostedService<LoginEmailWorker>();
builder.Services.AddHostedService<StepUpEmailWorker>();
await builder.Build().RunAsync();
