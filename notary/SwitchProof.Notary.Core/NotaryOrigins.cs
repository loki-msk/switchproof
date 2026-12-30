namespace SwitchProof.Notary.Core;

/// <summary>
/// Browser origins allowed to talk to the notary. Public origins must use HTTPS;
/// HTTP is accepted only for loopback development origins. Wildcards are never allowed.
/// </summary>
public static class NotaryOrigins
{
    private static readonly string[] DefaultOriginValues =
    {
        "https://loki-msk.github.io",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
        "http://127.0.0.1:8080",
        "http://localhost:8080",
    };

    public static IReadOnlyList<string> Defaults { get; } = Array.AsReadOnly(DefaultOriginValues);

    /// <summary>
    /// Parse the comma-separated SWITCHPROOF_ALLOWED_ORIGINS setting. Blank means the
    /// built-in defaults (the GitHub Pages console plus local Vite ports).
    /// </summary>
    public static IReadOnlyList<string> Parse(string? configured)
    {
        if (string.IsNullOrWhiteSpace(configured))
        {
            return Defaults;
        }

        var seen = new HashSet<string>(StringComparer.Ordinal);
        var origins = new List<string>();
        foreach (var part in configured.Split(','))
        {
            var origin = part.Trim();
            if (origin.Length == 0)
            {
                throw new InvalidOperationException("SWITCHPROOF_ALLOWED_ORIGINS contains an empty entry.");
            }
            if (!IsValidOrigin(origin))
            {
                throw new InvalidOperationException(
                    "SWITCHPROOF_ALLOWED_ORIGINS must list HTTPS origins or HTTP loopback origins, without paths or wildcards.");
            }
            if (seen.Add(origin))
            {
                origins.Add(origin);
            }
        }

        if (origins.Count == 0)
        {
            throw new InvalidOperationException("SWITCHPROOF_ALLOWED_ORIGINS must contain at least one origin.");
        }
        return origins.AsReadOnly();
    }

    /// <summary>
    /// A browser origin is scheme + host + optional port, with no path, query, fragment
    /// or user info. HTTPS is required except for loopback HTTP development origins.
    /// </summary>
    public static bool IsValidOrigin(string? value)
    {
        if (string.IsNullOrEmpty(value) || value.Length > 128)
        {
            return false;
        }
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri))
        {
            return false;
        }
        if (uri.UserInfo.Length > 0 || uri.AbsolutePath != "/" || uri.Query.Length > 0 || uri.Fragment.Length > 0)
        {
            return false;
        }
        if (!string.Equals(value, uri.GetLeftPart(UriPartial.Authority), StringComparison.Ordinal))
        {
            return false;
        }
        if (uri.Scheme == Uri.UriSchemeHttps)
        {
            return uri.HostNameType is UriHostNameType.Dns or UriHostNameType.IPv4 or UriHostNameType.IPv6;
        }
        if (uri.Scheme == Uri.UriSchemeHttp)
        {
            return uri.IsLoopback && uri.HostNameType is UriHostNameType.Dns or UriHostNameType.IPv4 or UriHostNameType.IPv6;
        }
        return false;
    }
}
