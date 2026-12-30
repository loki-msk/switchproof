using System.Text.Json;
using System.Text.RegularExpressions;

namespace SwitchProof.Notary.Core;

/// <summary>
/// The only thing the notary signs: finalisation receipt metadata.
/// There are no free-text fields for record content, customer details or notes.
/// </summary>
public sealed record NotaryStatement(
    string Kind,
    string PackId,
    string BatchId,
    int MappingVersion,
    string StagedDigest,
    string FinalisationReceipt,
    int FinalisedCount,
    int ExcludedCount,
    string ConsoleOrigin)
{
    public const string FinalisationKind = "switchproof.finalisation";
    public const int MaxMappingVersion = 1_000_000;
    public const int MaxRecordCount = 10_000_000;

    private static readonly string[] StatementFields =
    {
        "kind",
        "packId",
        "batchId",
        "mappingVersion",
        "stagedDigest",
        "finalisationReceipt",
        "finalisedCount",
        "excludedCount",
        "consoleOrigin",
    };

    private static readonly Regex PackIdPattern = new(@"\A[a-z][a-z0-9-]{1,31}\z", RegexOptions.CultureInvariant);
    private static readonly Regex BatchIdPattern = new(@"\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z", RegexOptions.CultureInvariant);
    private static readonly Regex DigestPattern = new(@"\A[0-9a-f]{64}\z", RegexOptions.CultureInvariant);

    public static NotaryStatement Parse(JsonElement element, string context = "statement")
    {
        var properties = StrictJson.ReadObject(element, context, StatementFields, StatementFields);
        var statement = new NotaryStatement(
            Kind: StrictJson.ReadString(properties, "kind", context, 64),
            PackId: StrictJson.ReadString(properties, "packId", context, 32),
            BatchId: StrictJson.ReadString(properties, "batchId", context, 64),
            MappingVersion: StrictJson.ReadInt(properties, "mappingVersion", context),
            StagedDigest: StrictJson.ReadString(properties, "stagedDigest", context, 64),
            FinalisationReceipt: StrictJson.ReadString(properties, "finalisationReceipt", context, 64),
            FinalisedCount: StrictJson.ReadInt(properties, "finalisedCount", context),
            ExcludedCount: StrictJson.ReadInt(properties, "excludedCount", context),
            ConsoleOrigin: StrictJson.ReadString(properties, "consoleOrigin", context, 128));
        statement.Validate();
        return statement;
    }

    public void Validate()
    {
        if (!string.Equals(Kind, FinalisationKind, StringComparison.Ordinal))
        {
            throw new NotaryValidationException("statement.kind is not supported.");
        }
        if (!PackIdPattern.IsMatch(PackId))
        {
            throw new NotaryValidationException("statement.packId must be a lowercase pack identifier.");
        }
        if (!BatchIdPattern.IsMatch(BatchId))
        {
            throw new NotaryValidationException("statement.batchId has an invalid format.");
        }
        if (MappingVersion < 1 || MappingVersion > MaxMappingVersion)
        {
            throw new NotaryValidationException("statement.mappingVersion is out of range.");
        }
        if (!DigestPattern.IsMatch(StagedDigest))
        {
            throw new NotaryValidationException("statement.stagedDigest must be a lowercase SHA-256 hex digest.");
        }
        if (!DigestPattern.IsMatch(FinalisationReceipt))
        {
            throw new NotaryValidationException("statement.finalisationReceipt must be a lowercase SHA-256 hex digest.");
        }
        if (FinalisedCount < 0 || FinalisedCount > MaxRecordCount)
        {
            throw new NotaryValidationException("statement.finalisedCount is out of range.");
        }
        if (ExcludedCount < 0 || ExcludedCount > MaxRecordCount)
        {
            throw new NotaryValidationException("statement.excludedCount is out of range.");
        }
        if (!NotaryOrigins.IsValidOrigin(ConsoleOrigin))
        {
            throw new NotaryValidationException("statement.consoleOrigin must be an HTTPS origin or an HTTP loopback origin.");
        }
    }

    public Dictionary<string, object?> ToMap()
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["kind"] = Kind,
            ["packId"] = PackId,
            ["batchId"] = BatchId,
            ["mappingVersion"] = MappingVersion,
            ["stagedDigest"] = StagedDigest,
            ["finalisationReceipt"] = FinalisationReceipt,
            ["finalisedCount"] = FinalisedCount,
            ["excludedCount"] = ExcludedCount,
            ["consoleOrigin"] = ConsoleOrigin,
        };
    }
}
