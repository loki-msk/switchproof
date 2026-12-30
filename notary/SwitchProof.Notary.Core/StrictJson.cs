using System.Text.Json;

namespace SwitchProof.Notary.Core;

/// <summary>
/// Strict readers for the small, fixed JSON documents the notary accepts.
/// Unknown, missing and duplicate fields are errors, so record content has nowhere
/// to hide in a notarisation request.
/// </summary>
public static class StrictJson
{
    public static Dictionary<string, JsonElement> ReadObject(
        JsonElement element,
        string context,
        IReadOnlyList<string> requiredFields,
        IReadOnlyList<string> allowedFields)
    {
        if (element.ValueKind != JsonValueKind.Object)
        {
            throw new NotaryValidationException($"{context} must be a JSON object.");
        }

        var allowed = new HashSet<string>(allowedFields, StringComparer.Ordinal);
        var result = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var property in element.EnumerateObject())
        {
            if (!allowed.Contains(property.Name))
            {
                throw new NotaryValidationException($"{context} contains an unsupported field.");
            }
            if (!result.TryAdd(property.Name, property.Value))
            {
                throw new NotaryValidationException($"{context} contains a duplicate field.");
            }
        }

        foreach (var name in requiredFields)
        {
            if (!result.ContainsKey(name))
            {
                throw new NotaryValidationException($"{context}.{name} is required.");
            }
        }
        return result;
    }

    public static string ReadString(
        IReadOnlyDictionary<string, JsonElement> properties,
        string name,
        string context,
        int maxLength)
    {
        var element = properties[name];
        if (element.ValueKind != JsonValueKind.String)
        {
            throw new NotaryValidationException($"{context}.{name} must be a string.");
        }

        var value = element.GetString();
        if (value is null || value.Length == 0 || value.Length > maxLength)
        {
            throw new NotaryValidationException($"{context}.{name} has an invalid length.");
        }
        return value;
    }

    public static int ReadInt(IReadOnlyDictionary<string, JsonElement> properties, string name, string context)
    {
        var element = properties[name];
        if (element.ValueKind != JsonValueKind.Number || !element.TryGetInt32(out var value))
        {
            throw new NotaryValidationException($"{context}.{name} must be a 32-bit integer.");
        }
        return value;
    }
}
