using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Planna.Application.Sync;
using Planna.Application.Tasks;
using Planna.Infrastructure.Persistence;
using Planna.Infrastructure.Tasks;

namespace Planna.Infrastructure.Sync;

public sealed partial class SyncPushService
{
    private async Task<SyncPushResult> UpsertListAsync(Guid ownerId, SyncMutation mutation,
        CancellationToken ct)
    {
        if (!ListPayload.TryParse(mutation.Payload, out var payload))
            return Rejected(mutation.MutationId);

        var row = await db.Lists.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == mutation.EntityId && x.OwnerId == ownerId, ct);

        if (mutation.BaseVersion == 0)
        {
            if (!payload.HasName) return Rejected(mutation.MutationId);
            if (row is not null)
                return Conflict(mutation.MutationId, row.DeletedAt is null ? ListJson(row) : null,
                    row.Version, true);
            if (!ListRules.TryNormalize(payload.Name, payload.Description, payload.Color,
                    payload.Layout, out var name, out var description, out var color, out var layout))
                return Rejected(mutation.MutationId);
            if (!ListRules.TryNormalizeIcon(payload.Icon, out var icon))
                return Rejected(mutation.MutationId);
            if (!await ValidParentAsync(ownerId, payload.ParentId, mutation.EntityId, ct))
                return Rejected(mutation.MutationId);

            var now = clock.GetUtcNow();
            var created = new TaskListRow
            {
                Id = mutation.EntityId,
                OwnerId = ownerId,
                Name = name,
                Kind = "custom",
                Description = description,
                Color = color,
                Icon = icon,
                ParentId = payload.ParentId,
                Layout = layout,
                SortOrder = payload.SortOrder ?? 0,
                Version = 1
            };
            db.Lists.Add(created);
            var revision = await BumpRevision(ownerId, ct);
            var view = ToListView(created, 1);
            var element = ListJson(view);
            db.Changes.Add(Change(ownerId, revision, "list", mutation.EntityId, "upsert", 1, element, now));
            db.Mutations.Add(new MutationRow
            {
                OwnerId = ownerId,
                MutationId = mutation.MutationId,
                RequestHash = Hash(mutation),
                Response = element.GetRawText(),
                CreatedAt = now
            });
            await db.SaveChangesAsync(ct);
            await transactionCommit(ct);
            return Accepted(mutation.MutationId, 1, element);
        }

        if (row is null) return Rejected(mutation.MutationId);
        if (row.DeletedAt is not null)
            return Conflict(mutation.MutationId, null, row.Version, false);
        if (row.Version != mutation.BaseVersion)
            return Conflict(mutation.MutationId, ListJson(row), row.Version, true);

        var mergedName = payload.HasName ? payload.Name : row.Name;
        var mergedDescription = payload.HasDescription ? payload.Description : row.Description;
        var mergedColor = payload.HasColor ? payload.Color : row.Color;
        var mergedIcon = payload.HasIcon ? payload.Icon : row.Icon;
        var mergedLayout = payload.HasLayout ? payload.Layout : row.Layout;
        var mergedParent = payload.HasParentId ? payload.ParentId : row.ParentId;
        var mergedSortOrder = payload.HasSortOrder ? payload.SortOrder!.Value : row.SortOrder;
        if (!ListRules.TryNormalize(mergedName, mergedDescription, mergedColor, mergedLayout,
                out var name2, out var description2, out var color2, out var layout2))
            return Rejected(mutation.MutationId);
        if (!ListRules.TryNormalizeIcon(mergedIcon, out var icon2))
            return Rejected(mutation.MutationId);
        if (!await ValidParentAsync(ownerId, mergedParent, mutation.EntityId, ct))
            return Rejected(mutation.MutationId);

        var newVersion = row.Version + 1;
        var updatedAt = clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE task_lists SET name={name2}, description={description2}, color={color2}, icon={icon2}, parent_id={mergedParent}, layout={layout2}, sort_order={mergedSortOrder}, version={newVersion}, updated_at={updatedAt} WHERE id={mutation.EntityId}", ct);
        var revision2 = await BumpRevision(ownerId, ct);
        var updated = new TaskListRow
        {
            Id = row.Id,
            OwnerId = row.OwnerId,
            Name = name2,
            Kind = row.Kind,
            Description = description2,
            Color = color2,
            Icon = icon2,
            ParentId = mergedParent,
            Layout = layout2,
            SortOrder = mergedSortOrder,
            Version = newVersion,
            ArchivedAt = row.ArchivedAt,
            DeletedAt = row.DeletedAt
        };
        var view2 = ToListView(updated, newVersion);
        var element2 = ListJson(view2);
        db.Changes.Add(Change(ownerId, revision2, "list", mutation.EntityId, "upsert", newVersion, element2, updatedAt));
        db.Mutations.Add(new MutationRow
        {
            OwnerId = ownerId,
            MutationId = mutation.MutationId,
            RequestHash = Hash(mutation),
            Response = element2.GetRawText(),
            CreatedAt = updatedAt
        });
        await db.SaveChangesAsync(ct);
        await transactionCommit(ct);
        return Accepted(mutation.MutationId, newVersion, element2);
    }

    private async Task<SyncPushResult> DeleteListAsync(Guid ownerId, SyncMutation mutation,
        CancellationToken ct)
    {
        if (mutation.BaseVersion < 1) return Rejected(mutation.MutationId);
        var row = await db.Lists.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == mutation.EntityId && x.OwnerId == ownerId, ct);
        if (row is null) return Rejected(mutation.MutationId);
        if (row.DeletedAt is not null)
            return new SyncPushResult(mutation.MutationId, "duplicate", row.Version, null, false);
        if (row.Version != mutation.BaseVersion)
            return Conflict(mutation.MutationId, ListJson(row), row.Version, true);
        if (row.Kind == "inbox") return Rejected(mutation.MutationId);
        if (await db.Tasks.AsNoTracking().AnyAsync(x => x.OwnerId == ownerId && x.ListId == row.Id && x.DeletedAt == null, ct))
            return Rejected(mutation.MutationId);
        if (await db.Lists.AsNoTracking().AnyAsync(x => x.OwnerId == ownerId && x.ParentId == row.Id && x.DeletedAt == null, ct))
            return Rejected(mutation.MutationId);

        var newVersion = row.Version + 1;
        var now = clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE task_lists SET deleted_at={now}, version={newVersion}, updated_at={now} WHERE id={mutation.EntityId}", ct);
        var revision = await BumpRevision(ownerId, ct);
        var tombstone = JsonSerializer.SerializeToElement(new
        {
            id = mutation.EntityId,
            version = newVersion,
            deleted_at = now
        });
        db.Changes.Add(Change(ownerId, revision, "list", mutation.EntityId, "delete", newVersion, tombstone, now));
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

    private async Task<bool> ValidParentAsync(Guid ownerId, Guid? parentId, Guid listId,
        CancellationToken ct)
    {
        if (parentId is null) return true;
        if (parentId == listId) return false;
        var parent = await db.Lists.AsNoTracking().SingleOrDefaultAsync(
            x => x.Id == parentId && x.OwnerId == ownerId && x.DeletedAt == null, ct);
        return parent is { Kind: "custom", ParentId: null };
    }

    private static TaskListView ToListView(TaskListRow row, long version) =>
        new(row.Id, row.Name, row.Kind, version, row.Description, row.Color, row.ParentId, row.Layout,
            row.SortOrder, row.Icon);

    private static JsonElement ListJson(TaskListRow row) => ListJson(ToListView(row, row.Version));

    private static JsonElement ListJson(TaskListView view) => JsonSerializer.SerializeToElement(view);

    private static SyncPushResult Accepted(Guid mutationId, long version, JsonElement view) =>
        new(mutationId, "accepted", version, view, false);

    private sealed class ListPayload
    {
        public string? Name { get; set; }
        public bool HasName { get; set; }
        public string? Description { get; set; }
        public bool HasDescription { get; set; }
        public string? Color { get; set; }
        public bool HasColor { get; set; }
        public string? Icon { get; set; }
        public bool HasIcon { get; set; }
        public Guid? ParentId { get; set; }
        public bool HasParentId { get; set; }
        public string? Layout { get; set; }
        public bool HasLayout { get; set; }
        public decimal? SortOrder { get; set; }
        public bool HasSortOrder { get; set; }

        public static bool TryParse(JsonElement element, out ListPayload payload)
        {
            payload = new ListPayload();
            if (element.ValueKind != JsonValueKind.Object) return false;
            foreach (var property in element.EnumerateObject())
            {
                var value = property.Value;
                switch (property.Name)
                {
                    case "name":
                        if (value.ValueKind != JsonValueKind.String) return false;
                        payload.Name = value.GetString();
                        payload.HasName = true;
                        break;
                    case "description":
                        if (value.ValueKind is not (JsonValueKind.String or JsonValueKind.Null)) return false;
                        payload.Description = value.ValueKind == JsonValueKind.Null ? null : value.GetString();
                        payload.HasDescription = true;
                        break;
                    case "color":
                        if (value.ValueKind is not (JsonValueKind.String or JsonValueKind.Null)) return false;
                        payload.Color = value.ValueKind == JsonValueKind.Null ? null : value.GetString();
                        payload.HasColor = true;
                        break;
                    case "icon":
                        if (value.ValueKind is not (JsonValueKind.String or JsonValueKind.Null)) return false;
                        payload.Icon = value.ValueKind == JsonValueKind.Null ? null : value.GetString();
                        payload.HasIcon = true;
                        break;
                    case "parent_id":
                        if (value.ValueKind == JsonValueKind.Null) payload.ParentId = null;
                        else if (value.ValueKind == JsonValueKind.String &&
                                 value.TryGetGuid(out var parentId) && parentId != Guid.Empty)
                            payload.ParentId = parentId;
                        else return false;
                        payload.HasParentId = true;
                        break;
                    case "layout":
                        if (value.ValueKind != JsonValueKind.String) return false;
                        payload.Layout = value.GetString();
                        payload.HasLayout = true;
                        break;
                    case "sort_order":
                        if (value.ValueKind != JsonValueKind.Number ||
                            !value.TryGetDecimal(out var sortOrder)) return false;
                        payload.SortOrder = sortOrder;
                        payload.HasSortOrder = true;
                        break;
                    default:
                        return false;
                }
            }
            return true;
        }
    }
}