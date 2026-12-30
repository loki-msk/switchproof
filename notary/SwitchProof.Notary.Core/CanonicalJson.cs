using System.Globalization;
using System.Text;
using System.Text.Json;

namespace SwitchProof.Notary.Core;

/// <summary>
/// The deterministic JSON form the notary signs and verifies.
///
/// Rules: object keys sorted by Unicode code point (ordinal), no whitespace, strings
/// escaped only where JSON requires it, integers only. Both signing and verification
/// go through this one writer, so an attestation verifies exactly as it was signed.
/// The supported value model is: null, bool, int, long, string, lists of those and
/// string-keyed dictionaries of those.
/// </summary>
public static class CanonicalJson
{
    /// <summary>Serialise a supported value graph to its canonical JSON text.</summary>
    public static string Serialize(object? value)
    {
        var builder = new StringBuilder(256);
        Write(builder, value);
        return builder.ToString();
    }

    /// <summary>
    /// Convert a parsed JSON value into the supported value model. Objects become
    /// ordinal-keyed dictionaries and arrays become lists. Duplicate object keys and
    /// non-integer numbers are rejected so there is one canonical reading of the input.
    /// </summary>
    public static object? FromElement(JsonElement element) => element.ValueKind switch
    {
        JsonValueKind.Object => ObjectFromElement(element),
        JsonValueKind.Array => element.EnumerateArray().Select(FromElement).ToList(),
        JsonValueKind.String => element.GetString(),
        JsonValueKind.Number when element.TryGetInt64(out var number) => number,
        JsonValueKind.Number => throw new FormatException("Only integer numbers have a canonical form."),
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        JsonValueKind.Null => null,
        _ => throw new FormatException("Unsupported JSON value."),
    };

    private static Dictionary<string, object?> ObjectFromElement(JsonElement element)
    {
        var result = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var property in element.EnumerateObject())
        {
            if (!result.TryAdd(property.Name, FromElement(property.Value)))
            {
                throw new FormatException($"Duplicate property \"{property.Name}\".");
            }
        }
        return result;
    }

    private static void Write(StringBuilder builder, object? value)
    {
        switch (value)
        {
            case null:
                builder.Append("null");
                break;
            case bool flag:
                builder.Append(flag ? "true" : "false");
                break;
            case int number:
                builder.Append(number.ToString(CultureInfo.InvariantCulture));
                break;
            case long number:
                builder.Append(number.ToString(CultureInfo.InvariantCulture));
                break;
            case string text:
                WriteString(builder, text);
                break;
            case IReadOnlyDictionary<string, object?> map:
                WriteObject(builder, map);
                break;
            case IEnumerable<object?> list:
                WriteArray(builder, list);
                break;
            default:
                throw new FormatException($"Unsupported canonical JSON value: {value.GetType().Name}.");
        }
    }

    private static void WriteObject(StringBuilder builder, IReadOnlyDictionary<string, object?> map)
    {
        builder.Append('{');
        var first = true;
        foreach (var key in map.Keys.OrderBy(key => key, StringComparer.Ordinal))
        {
            if (!first) builder.Append(',');
            first = false;
            WriteString(builder, key);
            builder.Append(':');
            Write(builder, map[key]);
        }
        builder.Append('}');
    }

    private static void WriteArray(StringBuilder builder, IEnumerable<object?> list)
    {
        builder.Append('[');
        var first = true;
        foreach (var item in list)
        {
            if (!first) builder.Append(',');
            first = false;
            Write(builder, item);
        }
        builder.Append(']');
    }

    private static void WriteString(StringBuilder builder, string text)
    {
        builder.Append('"');
        foreach (var character in text)
        {
            switch (character)
            {
                case '"': builder.Append("\\\""); break;
                case '\\': builder.Append("\\\\"); break;
                case '\b': builder.Append("\\b"); break;
                case '\f': builder.Append("\\f"); break;
                case '\n': builder.Append("\\n"); break;
                case '\r': builder.Append("\\r"); break;
                case '\t': builder.Append("\\t"); break;
                default:
                    if (character < 0x20)
                    {
                        builder.Append("\\u").Append(((int)character).ToString("x4", CultureInfo.InvariantCulture));
                    }
                    else
                    {
                        builder.Append(character);
                    }
                    break;
            }
        }
        builder.Append('"');
    }
}
