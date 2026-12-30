using System.Text.Json;
using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Tests;

internal static class TestData
{
    public const string AllowedOrigin = "https://console.example.test";
    public const string StagedDigest = "d66d9e2693b0c5c9713878c3b7112683efad54e0c58cbd1db5f03a8569970b6b";
    public const string FinalisationReceipt = "f627a1aa3af4255effda5a479c78463379f3a51b582b17cbd56035a5c234f5fc";

    public static readonly string[] AllowedOrigins = { AllowedOrigin, "http://127.0.0.1:5173" };

    public static NotaryKey NewKey() => NotaryKey.GenerateEphemeral();

    public static NotaryStatement Statement(string consoleOrigin = AllowedOrigin)
    {
        return new NotaryStatement(
            NotaryStatement.FinalisationKind,
            "support",
            "SUP-001",
            MappingVersion: 2,
            StagedDigest,
            FinalisationReceipt,
            FinalisedCount: 6,
            ExcludedCount: 1,
            consoleOrigin);
    }

    public static Dictionary<string, object?> StatementMap(string consoleOrigin = AllowedOrigin)
    {
        return Statement(consoleOrigin).ToMap();
    }

    public static Dictionary<string, object?> NotariseRequest(Dictionary<string, object?>? statement = null)
    {
        return new Dictionary<string, object?> { ["statement"] = statement ?? StatementMap() };
    }

    public static JsonElement Parse(string json)
    {
        using var document = JsonDocument.Parse(json);
        return document.RootElement.Clone();
    }

    public static JsonElement Parse(object value)
    {
        return Parse(JsonSerializer.Serialize(value));
    }

    public static Dictionary<string, object?> AttestationMap(Attestation attestation)
    {
        return attestation.ToMap();
    }
}
