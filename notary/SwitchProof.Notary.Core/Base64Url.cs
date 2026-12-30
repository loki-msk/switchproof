namespace SwitchProof.Notary.Core;

/// <summary>
/// Unpadded base64url (RFC 4648 section 5), the encoding used for JWK coordinates
/// and ECDSA signatures. Decoding rejects padding, whitespace and non-canonical
/// trailing bits so one byte sequence has one accepted spelling.
/// </summary>
public static class Base64Url
{
    public static string Encode(ReadOnlySpan<byte> bytes)
    {
        return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    public static byte[] Decode(string? text, int maxLength = 1024)
    {
        if (string.IsNullOrEmpty(text) || text.Length > maxLength || text.Length % 4 == 1)
        {
            throw new FormatException("Not a base64url value.");
        }

        var buffer = new char[text.Length + ((4 - (text.Length % 4)) % 4)];
        for (var index = 0; index < text.Length; index++)
        {
            var character = text[index];
            var decoded = character switch
            {
                >= 'A' and <= 'Z' => character,
                >= 'a' and <= 'z' => character,
                >= '0' and <= '9' => character,
                '-' => '+',
                '_' => '/',
                _ => throw new FormatException("Not a base64url value."),
            };
            buffer[index] = decoded;
        }
        for (var index = text.Length; index < buffer.Length; index++)
        {
            buffer[index] = '=';
        }

        byte[] bytes;
        try
        {
            bytes = Convert.FromBase64String(new string(buffer));
        }
        catch (FormatException exception)
        {
            throw new FormatException("Not a base64url value.", exception);
        }

        // Reject alternate encodings that differ only in unused trailing bits.
        if (!string.Equals(Encode(bytes), text, StringComparison.Ordinal))
        {
            throw new FormatException("Not a canonical base64url value.");
        }
        return bytes;
    }
}
