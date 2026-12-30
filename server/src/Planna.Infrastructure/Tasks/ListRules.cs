using System.Text.RegularExpressions;

namespace Planna.Infrastructure.Tasks;

/// <summary>Shared validation for REST list creation and offline list mutations.</summary>
internal static partial class ListRules
{
    public static readonly string[] Layouts = ["list", "table", "card", "calendar"];

    public static bool TryNormalize(string? rawName, string? rawDescription, string? rawColor,
        string? rawLayout, out string name, out string description, out string? color, out string layout)
    {
        name = (rawName ?? "").Trim();
        description = (rawDescription ?? "").Trim();
        color = (rawColor ?? "").Trim() is { Length: > 0 } value ? value : null;
        layout = (rawLayout ?? "list").Trim();
        if (name.Length is < 1 or > 120 || description.Length > 2000 ||
            !Layouts.Contains(layout) || color is not null && !ColorPattern().IsMatch(color))
            return false;
        return true;
    }

    /// <summary>Icons are lowercase kebab-case names from the desktop icon registry.</summary>
    public static bool TryNormalizeIcon(string? rawIcon, out string? icon)
    {
        icon = (rawIcon ?? "").Trim() is { Length: > 0 } value ? value : null;
        return icon is null || icon.Length <= 40 && IconPattern().IsMatch(icon);
    }

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$", RegexOptions.CultureInvariant)]
    private static partial Regex ColorPattern();

    [GeneratedRegex("^[a-z0-9-]{1,40}$", RegexOptions.CultureInvariant)]
    private static partial Regex IconPattern();
}