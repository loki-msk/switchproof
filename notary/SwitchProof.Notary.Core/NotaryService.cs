using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace SwitchProof.Notary.Core;

/// <summary>A signed finalisation statement. The signature is over the canonical JSON of <see cref="ToSigningMap"/>.</summary>
public sealed record Attestation(
    int Version,
    string Algorithm,
    string KeyId,
    string IssuedAt,
    NotaryStatement Statement,
    string StatementDigest,
    string Signature)
{
    public Dictionary<string, object?> ToMap()
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["version"] = Version,
            ["algorithm"] = Algorithm,
            ["keyId"] = KeyId,
            ["issuedAt"] = IssuedAt,
            ["statement"] = Statement.ToMap(),
            ["statementDigest"] = StatementDigest,
            ["signature"] = Signature,
        };
    }

    /// <summary>The signed body: every field except the signature itself.</summary>
    public Dictionary<string, object?> ToSigningMap()
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["version"] = Version,
            ["algorithm"] = Algorithm,
            ["keyId"] = KeyId,
            ["issuedAt"] = IssuedAt,
            ["statement"] = Statement.ToMap(),
            ["statementDigest"] = StatementDigest,
        };
    }
}

public sealed record VerificationOutcome(bool Valid, string? Reason, string StatementDigest);

/// <summary>
/// Signs finalisation metadata and verifies attestations. Stateless: no database,
/// no request log and no record content. The only inputs are the fixed statement
/// fields, so a caller cannot attach ticket text or customer data to a signature.
/// </summary>
public sealed class NotaryService
{
    public const int AttestationVersion = 1;
    public const string IssuedAtFormat = "yyyy-MM-dd'T'HH:mm:ss'Z'";

    private static readonly string[] AttestationFields =
    {
        "version",
        "algorithm",
        "keyId",
        "issuedAt",
        "statement",
        "statementDigest",
        "signature",
    };

    private readonly NotaryKey _key;
    private readonly HashSet<string> _allowedOrigins;
    private readonly Func<DateTimeOffset> _clock;

    public NotaryService(NotaryKey key, IEnumerable<string> allowedOrigins, Func<DateTimeOffset>? clock = null)
    {
        _key = key ?? throw new ArgumentNullException(nameof(key));
        ArgumentNullException.ThrowIfNull(allowedOrigins);
        _allowedOrigins = new HashSet<string>(allowedOrigins, StringComparer.Ordinal);
        if (_allowedOrigins.Count == 0)
        {
            throw new ArgumentException("At least one allowed console origin is required.", nameof(allowedOrigins));
        }
        _clock = clock ?? (() => DateTimeOffset.UtcNow);
    }

    public string KeyId => _key.KeyId;

    public string Algorithm => NotaryKey.AlgorithmName;

    public IReadOnlyDictionary<string, object?> PublicJwk => _key.PublicJwk;

    public string PublicKeyPem => _key.PublicKeyPem;

    public IReadOnlySet<string> AllowedOrigins => _allowedOrigins;

    /// <summary>Issue a timestamped attestation for validated finalisation metadata.</summary>
    public Attestation Issue(NotaryStatement statement)
    {
        ArgumentNullException.ThrowIfNull(statement);
        statement.Validate();
        if (!_allowedOrigins.Contains(statement.ConsoleOrigin))
        {
            throw new NotaryValidationException("statement.consoleOrigin is not an allowed console origin.");
        }

        var issuedAt = _clock().ToUniversalTime().ToString(IssuedAtFormat, CultureInfo.InvariantCulture);
        var statementDigest = ComputeStatementDigest(statement);
        var draft = new Attestation(
            AttestationVersion,
            NotaryKey.AlgorithmName,
            _key.KeyId,
            issuedAt,
            statement,
            statementDigest,
            Signature: string.Empty);
        var signedBytes = Encoding.UTF8.GetBytes(CanonicalJson.Serialize(draft.ToSigningMap()));
        var signature = Base64Url.Encode(_key.Sign(signedBytes));
        return draft with { Signature = signature };
    }

    /// <summary>
    /// Verify an attestation's structure, digest and signature. Structural problems throw
    /// <see cref="NotaryValidationException"/>; well-formed but invalid attestations return
    /// Valid=false with a stable reason code.
    /// </summary>
    public VerificationOutcome Verify(JsonElement element)
    {
        var properties = StrictJson.ReadObject(element, "attestation", AttestationFields, AttestationFields);
        var version = StrictJson.ReadInt(properties, "version", "attestation");
        var algorithm = StrictJson.ReadString(properties, "algorithm", "attestation", 16);
        var keyId = StrictJson.ReadString(properties, "keyId", "attestation", 128);
        var issuedAt = StrictJson.ReadString(properties, "issuedAt", "attestation", 32);
        var statement = NotaryStatement.Parse(properties["statement"], "attestation.statement");
        var statementDigest = StrictJson.ReadString(properties, "statementDigest", "attestation", 64);
        var signatureText = StrictJson.ReadString(properties, "signature", "attestation", 128);

        var computedDigest = ComputeStatementDigest(statement);
        if (version != AttestationVersion)
        {
            return new VerificationOutcome(false, "unsupported_version", computedDigest);
        }
        if (!string.Equals(algorithm, NotaryKey.AlgorithmName, StringComparison.Ordinal))
        {
            return new VerificationOutcome(false, "unsupported_algorithm", computedDigest);
        }
        if (!string.Equals(keyId, _key.KeyId, StringComparison.Ordinal))
        {
            return new VerificationOutcome(false, "unknown_key", computedDigest);
        }
        if (!IsValidIssuedAt(issuedAt))
        {
            return new VerificationOutcome(false, "invalid_issued_at", computedDigest);
        }
        if (!string.Equals(statementDigest, computedDigest, StringComparison.Ordinal))
        {
            return new VerificationOutcome(false, "statement_digest_mismatch", computedDigest);
        }

        byte[] signature;
        try
        {
            signature = Base64Url.Decode(signatureText, 128);
        }
        catch (FormatException)
        {
            return new VerificationOutcome(false, "invalid_signature_encoding", computedDigest);
        }
        if (signature.Length != NotaryKey.SignatureBytes)
        {
            return new VerificationOutcome(false, "invalid_signature_encoding", computedDigest);
        }

        var parsed = new Attestation(version, algorithm, keyId, issuedAt, statement, computedDigest, signatureText);
        var signedBytes = Encoding.UTF8.GetBytes(CanonicalJson.Serialize(parsed.ToSigningMap()));
        var valid = _key.Verify(signedBytes, signature);
        return new VerificationOutcome(valid, valid ? null : "invalid_signature", computedDigest);
    }

    public static string ComputeStatementDigest(NotaryStatement statement)
    {
        ArgumentNullException.ThrowIfNull(statement);
        var canonical = CanonicalJson.Serialize(statement.ToMap());
        var digest = SHA256.HashData(Encoding.UTF8.GetBytes(canonical));
        return Convert.ToHexString(digest).ToLowerInvariant();
    }

    private static bool IsValidIssuedAt(string value)
    {
        return DateTimeOffset.TryParseExact(
            value,
            IssuedAtFormat,
            CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
            out var parsed) &&
            string.Equals(parsed.ToUniversalTime().ToString(IssuedAtFormat, CultureInfo.InvariantCulture), value, StringComparison.Ordinal);
    }
}
