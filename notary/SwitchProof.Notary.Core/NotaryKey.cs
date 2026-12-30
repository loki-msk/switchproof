using System.Collections.ObjectModel;
using System.Security.Cryptography;
using System.Text;

namespace SwitchProof.Notary.Core;

/// <summary>
/// An ECDSA P-256 signing key. The key ID is the RFC 7638 JWK thumbprint of the
/// public key, prefixed with "sp-", so it stays the same when the same key is loaded
/// again. Only public material is ever exposed through the public properties.
/// </summary>
public sealed class NotaryKey : IDisposable
{
    public const string AlgorithmName = "ES256";
    public const int CoordinateBytes = 32;
    public const int SignatureBytes = 64;

    private readonly ECDsa _key;

    private NotaryKey(ECDsa key)
    {
        _key = key;
        var parameters = key.ExportParameters(includePrivateParameters: false);
        if (key.KeySize != 256 ||
            parameters.Curve.Oid?.Value != ECCurve.NamedCurves.nistP256.Oid.Value ||
            parameters.Q.X is null ||
            parameters.Q.Y is null)
        {
            throw new ArgumentException("The notary key must be an ECDSA P-256 key.");
        }

        var x = PadCoordinate(parameters.Q.X, "X");
        var y = PadCoordinate(parameters.Q.Y, "Y");
        var jwk = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["kty"] = "EC",
            ["crv"] = "P-256",
            ["x"] = Base64Url.Encode(x),
            ["y"] = Base64Url.Encode(y),
        };
        PublicJwk = new ReadOnlyDictionary<string, object?>(jwk);

        var thumbprintInput = Encoding.UTF8.GetBytes(CanonicalJson.Serialize(jwk));
        KeyId = "sp-" + Base64Url.Encode(SHA256.HashData(thumbprintInput));
        PublicKeyPem = key.ExportSubjectPublicKeyInfoPem();
    }

    public string KeyId { get; }

    public IReadOnlyDictionary<string, object?> PublicJwk { get; }

    public string PublicKeyPem { get; }

    /// <summary>Create a fresh P-256 key. Used for local development when no key is configured.</summary>
    public static NotaryKey GenerateEphemeral()
    {
        var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        try
        {
            return new NotaryKey(key);
        }
        catch
        {
            key.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Load a P-256 private key from a PEM string or base64 PKCS#8 DER. Literal "\n"
    /// sequences are accepted so the PEM can be stored as a single environment variable.
    /// </summary>
    public static NotaryKey FromPrivateKey(string configured)
    {
        if (string.IsNullOrWhiteSpace(configured))
        {
            throw new ArgumentException("The notary private key is empty.", nameof(configured));
        }

        var text = configured.Trim().Replace("\\n", "\n", StringComparison.Ordinal);
        var key = ECDsa.Create();
        try
        {
            if (text.StartsWith("-----BEGIN", StringComparison.Ordinal))
            {
                key.ImportFromPem(text);
            }
            else
            {
                key.ImportPkcs8PrivateKey(Convert.FromBase64String(text), out _);
            }
            return new NotaryKey(key);
        }
        catch (Exception exception) when (exception is ArgumentException or CryptographicException or FormatException)
        {
            key.Dispose();
            throw new ArgumentException(
                "The notary private key must be an ECDSA P-256 key in PEM or base64 PKCS#8 DER form.",
                nameof(configured),
                exception);
        }
    }

    /// <summary>Sign bytes with SHA-256 and return the raw 64-byte IEEE P1363 signature (r || s).</summary>
    public byte[] Sign(byte[] data)
    {
        return _key.SignData(data, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
    }

    /// <summary>Verify a raw 64-byte IEEE P1363 signature made with this key.</summary>
    public bool Verify(byte[] data, byte[] signature)
    {
        if (signature.Length != SignatureBytes)
        {
            return false;
        }
        return _key.VerifyData(data, signature, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
    }

    public void Dispose() => _key.Dispose();

    private static byte[] PadCoordinate(byte[] value, string name)
    {
        if (value.Length > CoordinateBytes)
        {
            throw new ArgumentException($"The P-256 {name} coordinate is too long.");
        }
        var padded = new byte[CoordinateBytes];
        value.CopyTo(padded, CoordinateBytes - value.Length);
        return padded;
    }
}
