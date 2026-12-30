using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Tests;

public sealed class NotaryServiceTests
{
    private static readonly DateTimeOffset FixedTime = new(2026, 12, 30, 5, 4, 3, TimeSpan.Zero);

    private static NotaryService NewService(NotaryKey key)
    {
        return new NotaryService(key, TestData.AllowedOrigins, () => FixedTime);
    }

    [Fact]
    public void Issue_UsesInjectedClock_AndProducesVerifiableAttestation()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);

        var attestation = service.Issue(TestData.Statement());

        Assert.Equal(1, attestation.Version);
        Assert.Equal("ES256", attestation.Algorithm);
        Assert.Equal(key.KeyId, attestation.KeyId);
        Assert.Equal("2026-12-30T05:04:03Z", attestation.IssuedAt);
        Assert.Equal(NotaryService.ComputeStatementDigest(TestData.Statement()), attestation.StatementDigest);
        Assert.Equal(64, Base64Url.Decode(attestation.Signature).Length);

        var outcome = service.Verify(TestData.Parse(attestation.ToMap()));
        Assert.True(outcome.Valid);
        Assert.Null(outcome.Reason);
        Assert.Equal(attestation.StatementDigest, outcome.StatementDigest);
    }

    [Fact]
    public void Signature_IsOverCanonicalSigningBody_InJavaScriptCompatibleForm()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);
        var attestation = service.Issue(TestData.Statement());

        // Recompute the signed bytes independently from the published description:
        // canonical JSON of the attestation without "signature".
        var signingMap = attestation.ToMap();
        signingMap.Remove("signature");
        var signedBytes = System.Text.Encoding.UTF8.GetBytes(CanonicalJson.Serialize(signingMap));
        var signature = Base64Url.Decode(attestation.Signature);

        Assert.True(key.Verify(signedBytes, signature));
    }

    [Fact]
    public void Verify_AcceptsAttestationAfterNonCanonicalJsonRoundTrip()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);
        var attestation = service.Issue(TestData.Statement());

        // Reverse field order and add whitespace: canonicalisation must make it equivalent.
        var statement = attestation.Statement.ToMap();
        var reordered = statement.Reverse().ToDictionary(pair => pair.Key, pair => pair.Value);
        var json = "{\n  \"signature\": \"" + attestation.Signature + "\",\n" +
                   "  \"statementDigest\": \"" + attestation.StatementDigest + "\",\n" +
                   "  \"statement\": " + System.Text.Json.JsonSerializer.Serialize(reordered) + ",\n" +
                   "  \"issuedAt\": \"" + attestation.IssuedAt + "\",\n" +
                   "  \"keyId\": \"" + attestation.KeyId + "\",\n" +
                   "  \"algorithm\": \"ES256\",\n" +
                   "  \"version\": 1\n}";

        var outcome = service.Verify(TestData.Parse(json));
        Assert.True(outcome.Valid);
    }

    [Fact]
    public void Verify_DetectsStatementTampering_WithAndWithoutDigestUpdate()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);
        var attestation = service.Issue(TestData.Statement());

        var changedCount = attestation.ToMap();
        ((Dictionary<string, object?>)changedCount["statement"]!)["finalisedCount"] = 7;
        var first = service.Verify(TestData.Parse(changedCount));
        Assert.False(first.Valid);
        Assert.Equal("statement_digest_mismatch", first.Reason);

        var changedBoth = attestation.ToMap();
        var changedStatement = (Dictionary<string, object?>)changedBoth["statement"]!;
        changedStatement["finalisedCount"] = 7;
        changedBoth["statementDigest"] = NotaryService.ComputeStatementDigest(NotaryStatement.Parse(TestData.Parse(changedStatement)));
        var second = service.Verify(TestData.Parse(changedBoth));
        Assert.False(second.Valid);
        Assert.Equal("invalid_signature", second.Reason);
    }

    [Fact]
    public void Verify_DetectsSignatureAndHeaderTampering()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);
        var attestation = service.Issue(TestData.Statement());

        var flipped = Base64Url.Decode(attestation.Signature);
        flipped[0] ^= 0x01;
        var tamperedSignature = attestation.ToMap();
        tamperedSignature["signature"] = Base64Url.Encode(flipped);
        var signatureOutcome = service.Verify(TestData.Parse(tamperedSignature));
        Assert.False(signatureOutcome.Valid);
        Assert.Equal("invalid_signature", signatureOutcome.Reason);

        var later = attestation.ToMap();
        later["issuedAt"] = "2026-12-30T05:04:04Z";
        var issuedAtOutcome = service.Verify(TestData.Parse(later));
        Assert.False(issuedAtOutcome.Valid);
        Assert.Equal("invalid_signature", issuedAtOutcome.Reason);

        var wrongAlgorithm = attestation.ToMap();
        wrongAlgorithm["algorithm"] = "ES384";
        Assert.Equal("unsupported_algorithm", service.Verify(TestData.Parse(wrongAlgorithm)).Reason);

        var wrongKey = attestation.ToMap();
        wrongKey["keyId"] = "sp-not-this-key";
        Assert.Equal("unknown_key", service.Verify(TestData.Parse(wrongKey)).Reason);

        var wrongVersion = attestation.ToMap();
        wrongVersion["version"] = 2;
        Assert.Equal("unsupported_version", service.Verify(TestData.Parse(wrongVersion)).Reason);

        var badTime = attestation.ToMap();
        badTime["issuedAt"] = "2026-12-30 05:04:03";
        Assert.Equal("invalid_issued_at", service.Verify(TestData.Parse(badTime)).Reason);

        var badSignature = attestation.ToMap();
        badSignature["signature"] = attestation.Signature + "=";
        Assert.Equal("invalid_signature_encoding", service.Verify(TestData.Parse(badSignature)).Reason);

        var shortSignature = attestation.ToMap();
        shortSignature["signature"] = Base64Url.Encode(new byte[32]);
        Assert.Equal("invalid_signature_encoding", service.Verify(TestData.Parse(shortSignature)).Reason);
    }

    [Fact]
    public void Verify_RejectsUnknownAttestationFields_AsValidationErrors()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);
        var attestation = service.Issue(TestData.Statement());
        var withExtra = attestation.ToMap();
        withExtra["note"] = "customer email";

        var error = Assert.Throws<NotaryValidationException>(() => service.Verify(TestData.Parse(withExtra)));
        Assert.DoesNotContain("customer email", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Issue_RejectsOriginsThatAreNotAllowed()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);

        var exception = Assert.Throws<NotaryValidationException>(
            () => service.Issue(TestData.Statement("https://attacker.example.test")));

        Assert.Contains("allowed console origin", exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Parse_RejectsExtraFieldsTypesRangesAndFormats()
    {
        var cases = new List<Action<Dictionary<string, object?>>>
        {
            map => map["customerEmail"] = "someone@example.test",
            map => map["kind"] = "switchproof.other",
            map => map["packId"] = "Support",
            map => map["packId"] = "support\n",
            map => map["batchId"] = "SUP 001",
            map => map["batchId"] = new string('A', 65),
            map => map["mappingVersion"] = 0,
            map => map["mappingVersion"] = 1_000_001,
            map => map["mappingVersion"] = "2",
            map => map["stagedDigest"] = TestData.StagedDigest.ToUpperInvariant(),
            map => map["stagedDigest"] = TestData.StagedDigest + "\n",
            map => map["finalisationReceipt"] = "abc",
            map => map["finalisedCount"] = -1,
            map => map["finalisedCount"] = 10_000_001,
            map => map["finalisedCount"] = 1.5,
            map => map["excludedCount"] = -1,
            map => map["consoleOrigin"] = "http://console.example.test",
            map => map["consoleOrigin"] = "https://console.example.test/",
            map => { map.Remove("kind"); },
        };

        foreach (var mutate in cases)
        {
            var map = TestData.StatementMap();
            mutate(map);
            Assert.Throws<NotaryValidationException>(
                () => NotaryStatement.Parse(TestData.Parse(map), "statement"));
        }
    }

    [Fact]
    public void Parse_RejectsDuplicateFieldsInRawJson()
    {
        var json =
            "{\"kind\":\"switchproof.finalisation\",\"kind\":\"switchproof.finalisation\"," +
            "\"packId\":\"support\",\"batchId\":\"SUP-001\",\"mappingVersion\":2," +
            "\"stagedDigest\":\"" + TestData.StagedDigest + "\",\"finalisationReceipt\":\"" + TestData.FinalisationReceipt + "\"," +
            "\"finalisedCount\":6,\"excludedCount\":1,\"consoleOrigin\":\"https://console.example.test\"}";

        Assert.Throws<NotaryValidationException>(() => NotaryStatement.Parse(TestData.Parse(json)));
    }

    [Fact]
    public void Issue_ValidatesProgrammaticallyConstructedStatements()
    {
        using var key = TestData.NewKey();
        var service = NewService(key);
        var invalid = TestData.Statement() with { StagedDigest = "not-a-digest" };

        Assert.Throws<NotaryValidationException>(() => service.Issue(invalid));
    }
}
