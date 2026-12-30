using System.Text.Json;
using Dapper;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using NpgsqlTypes;
using Planna.Application.Sync;
using Planna.Application.Tasks;
using Planna.Infrastructure.Persistence;

namespace Planna.Infrastructure.Sync;

// Steps are owner-scoped child records of tasks; pushes use the same mutation ledger and sync_changes.
public sealed partial class SyncPushService
{
    private async Task<SyncPushResult> UpsertStepAsync(Guid ownerId, SyncMutation mutation,
        CancellationToken ct)
    {
        if (!StepPayload.TryParse(mutation.Payload, out var payload))
            return Rejected(mutation.MutationId);
        var row = await LoadStepAsync(ownerId, mutation.EntityId, ct);
        if (mutation.BaseVersion == 0)
        {
            if (!payload.HasTaskId || !payload.HasTitle) return Rejected(mutation.MutationId);
            if (row is not null)
                return Conflict(mutation.MutationId, StepJson(row), row.Version, true);
            var taskId = payload.TaskId!.Value;
            var title = payload.Title!.Trim();
            var position = payload.Position ?? 0m;
            var estimate = payload.EstimateMinutes;
            var isDone = payload.IsDone ?? false;
            if (!ValidStep(title, position, estimate) ||
                !await StepTaskOwnedAsync(ownerId, taskId, ct))
                return Rejected(mutation.MutationId);
            var now = clock.GetUtcNow();
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"INSERT INTO task_steps(id, owner_id, task_id, title, is_done, position, estimate_minutes, version) VALUES({mutation.EntityId}, {ownerId}, {taskId}, {title}, {isDone}, {position}, {estimate}, 1)", ct);
            var revision = await BumpRevision(ownerId, ct);
            var view = new StepView(mutation.EntityId, taskId, title, isDone, position, estimate, 1);
            var json = JsonSerializer.SerializeToElement(view);
            db.Changes.Add(Change(ownerId, revision, "step", mutation.EntityId, "upsert", 1, json, now));
            db.Mutations.Add(new MutationRow
            {
                OwnerId = ownerId,
                MutationId = mutation.MutationId,
                RequestHash = Hash(mutation),
                Response = json.GetRawText(),
                CreatedAt = now
            });
            await db.SaveChangesAsync(ct);
            await transactionCommit(ct);
            return new SyncPushResult(mutation.MutationId, "accepted", 1, json, false);
        }

        if (row is null || row.DeletedAt is not null) return Rejected(mutation.MutationId);
        if (row.Version != mutation.BaseVersion)
            return Conflict(mutation.MutationId, StepJson(row), row.Version, true);
        var mergedTaskId = payload.HasTaskId ? payload.TaskId!.Value : row.TaskId;
        if (mergedTaskId != row.TaskId || !await StepTaskOwnedAsync(ownerId, mergedTaskId, ct))
            return Rejected(mutation.MutationId);
        var mergedTitle = payload.HasTitle ? payload.Title!.Trim() : row.Title;
        var mergedDone = payload.HasIsDone ? payload.IsDone!.Value : row.IsDone;
        var mergedPosition = payload.HasPosition ? payload.Position!.Value : row.Position;
        var mergedEstimate = payload.HasEstimateMinutes ? payload.EstimateMinutes : row.EstimateMinutes;
        if (!ValidStep(mergedTitle, mergedPosition, mergedEstimate))
            return Rejected(mutation.MutationId);
        var newVersion = row.Version + 1;
        var updatedAt = clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE task_steps SET title={mergedTitle}, is_done={mergedDone}, position={mergedPosition}, estimate_minutes={mergedEstimate}, version={newVersion} WHERE id={mutation.EntityId}", ct);
        var revision2 = await BumpRevision(ownerId, ct);
        var updatedView = new StepView(mutation.EntityId, row.TaskId, mergedTitle, mergedDone,
            mergedPosition, mergedEstimate, newVersion);
        var updatedJson = JsonSerializer.SerializeToElement(updatedView);
        db.Changes.Add(Change(ownerId, revision2, "step", mutation.EntityId, "upsert", newVersion,
            updatedJson, updatedAt));
        db.Mutations.Add(new MutationRow
        {
            OwnerId = ownerId,
            MutationId = mutation.MutationId,
            RequestHash = Hash(mutation),
            Response = updatedJson.GetRawText(),
            CreatedAt = updatedAt
        });
        await db.SaveChangesAsync(ct);
        await transactionCommit(ct);
        return new SyncPushResult(mutation.MutationId, "accepted", newVersion, updatedJson, false);
    }

    private async Task<SyncPushResult> DeleteStepAsync(Guid ownerId, SyncMutation mutation,
        CancellationToken ct)
    {
        if (mutation.BaseVersion < 1) return Rejected(mutation.MutationId);
        var row = await LoadStepAsync(ownerId, mutation.EntityId, ct);
        if (row is null) return Rejected(mutation.MutationId);
        if (row.DeletedAt is not null)
            return new SyncPushResult(mutation.MutationId, "duplicate", row.Version, null, false);
        if (row.Version != mutation.BaseVersion)
            return Conflict(mutation.MutationId, StepJson(row), row.Version, true);
        var newVersion = row.Version + 1;
        var now = clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE task_steps SET deleted_at={now}, version={newVersion} WHERE id={mutation.EntityId}", ct);
        var revision = await BumpRevision(ownerId, ct);
        var tombstone = JsonSerializer.SerializeToElement(new
        {
            id = mutation.EntityId,
            version = newVersion,
            deleted_at = now
        });
        db.Changes.Add(Change(ownerId, revision, "step", mutation.EntityId, "delete", newVersion,
            tombstone, now));
        db.Mutations.Add(new MutationRow
        {
            OwnerId = ownerId,
            MutationId = mutation.MutationId,
            RequestHash = Hash(mutation),
            Response = tombstone.GetRawText(),
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await transactionCommit(ct);
        return new SyncPushResult(mutation.MutationId, "accepted", newVersion, tombstone, false);
    }

    private async Task<StepRow?> LoadStepAsync(Guid ownerId, Guid stepId, CancellationToken ct) =>
        await db.Database.GetDbConnection().QuerySingleOrDefaultAsync<StepRow>(new CommandDefinition("""
            SELECT id AS "Id", owner_id AS "OwnerId", task_id AS "TaskId", title AS "Title",
                is_done AS "IsDone", position AS "Position", estimate_minutes AS "EstimateMinutes",
                version AS "Version", deleted_at AS "DeletedAt"
            FROM task_steps WHERE id=@Id AND owner_id=@Owner
            """, new { Id = stepId, Owner = ownerId },
            db.Database.CurrentTransaction?.GetDbTransaction(), cancellationToken: ct));

    private async Task<bool> StepTaskOwnedAsync(Guid ownerId, Guid taskId, CancellationToken ct) =>
        await db.Tasks.AsNoTracking()
            .AnyAsync(x => x.Id == taskId && x.OwnerId == ownerId && x.DeletedAt == null, ct);

    private static bool ValidStep(string title, decimal position, short? estimate) =>
        title.Length is >= 1 and <= 500 && position >= 0 && estimate is not (< 1 or > 1440);

    private static JsonElement StepJson(StepRow row) => JsonSerializer.SerializeToElement(new
    {
        id = row.Id,
        task_id = row.TaskId,
        title = row.Title,
        is_done = row.IsDone,
        position = row.Position,
        estimate_minutes = row.EstimateMinutes,
        version = row.Version
    });

    private sealed class StepPayload
    {
        public Guid? TaskId { get; set; }
        public bool HasTaskId { get; set; }
        public string? Title { get; set; }
        public bool HasTitle { get; set; }
        public bool? IsDone { get; set; }
        public bool HasIsDone { get; set; }
        public decimal? Position { get; set; }
        public bool HasPosition { get; set; }
        public short? EstimateMinutes { get; set; }
        public bool HasEstimateMinutes { get; set; }

        public static bool TryParse(JsonElement element, out StepPayload payload)
        {
            payload = new StepPayload();
            if (element.ValueKind != JsonValueKind.Object) return false;
            foreach (var property in element.EnumerateObject())
            {
                var value = property.Value;
                switch (property.Name)
                {
                    case "id":
                        if (value.ValueKind != JsonValueKind.String || !value.TryGetGuid(out var id) ||
                            id == Guid.Empty) return false;
                        break;
                    case "task_id":
                        if (value.ValueKind != JsonValueKind.String || !value.TryGetGuid(out var taskId) ||
                            taskId == Guid.Empty) return false;
                        payload.TaskId = taskId;
                        payload.HasTaskId = true;
                        break;
                    case "title":
                        if (value.ValueKind != JsonValueKind.String) return false;
                        payload.Title = value.GetString();
                        payload.HasTitle = true;
                        break;
                    case "is_done":
                        if (value.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return false;
                        payload.IsDone = value.GetBoolean();
                        payload.HasIsDone = true;
                        break;
                    case "position":
                        if (value.ValueKind != JsonValueKind.Number || !value.TryGetDecimal(out var position))
                            return false;
                        payload.Position = position;
                        payload.HasPosition = true;
                        break;
                    case "estimate_minutes":
                        if (value.ValueKind == JsonValueKind.Null) payload.EstimateMinutes = null;
                        else if (value.ValueKind == JsonValueKind.Number && value.TryGetInt16(out var estimate))
                            payload.EstimateMinutes = estimate;
                        else return false;
                        payload.HasEstimateMinutes = true;
                        break;
                    case "version":
                        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt64(out _)) return false;
                        break;
                    case "updated_at":
                        if (value.ValueKind != JsonValueKind.String) return false;
                        break;
                    case "deleted_at":
                        if (value.ValueKind is not (JsonValueKind.String or JsonValueKind.Null)) return false;
                        break;
                    default:
                        return false;
                }
            }
            return true;
        }
    }
}
