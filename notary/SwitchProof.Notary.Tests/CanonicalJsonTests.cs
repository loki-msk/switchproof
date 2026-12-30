using System.Text.Json;
using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Tests;

public sealed class CanonicalJsonTests
{
    [Fact]
    public void Serialize_SortsKeysRecursively_AndMatchesJavaScriptVector()
    {
        var statement = TestData.Statement();
        var canonical = CanonicalJson.Serialize(statement.ToMap());

        Assert.Equal(
            "{\"batchId\":\"SUP-001\",\"consoleOrigin\":\"https://console.example.test\",\"excludedCount\":1," +
            "\"finalisationReceipt\":\"f627a1aa3af4255effda5a479c78463379f3a51b582b17cbd56035a5c234f5fc\"," +
            "\"finalisedCount\":6,\"kind\":\"switchproof.finalisation\",\"mappingVersion\":2," +
            "\"packId\":\"support\",\"stagedDigest\":\"d66d9e2693b0c5c9713878c3b7112683efad54e0c58cbd1db5f03a8569970b6b\"}",
            canonical);
        Assert.Equal(
            "c3eeedd6ce7a2ea0fd2db2a873a8b9b77ec2f3edad469fb47094007b0868fe55",
            NotaryService.ComputeStatementDigest(statement));
    }

    [Fact]
    public void Serialize_EscapesLikeJson_AndKeepsUnicodeCharacters()
    {
        var value = new Dictionary<string, object?>
        {
            ["z"] = "line\nquote\"slash\\tab\tcontrol\u0001",
            ["a"] = new object?[] { 1L, true, null, "caf\u00e9 \ud83d\udd10" },
            ["m"] = new Dictionary<string, object?> { ["b"] = 2, ["a"] = -7 },
        };

        Assert.Equal(
            "{\"a\":[1,true,null,\"caf\u00e9 \ud83d\udd10\"],\"m\":{\"a\":-7,\"b\":2}," +
            "\"z\":\"line\\nquote\\\"slash\\\\tab\\tcontrol\\u0001\"}",
            CanonicalJson.Serialize(value));
    }

    [Fact]
    public void FromElement_ConvertsObjectsArraysAndIntegers()
    {
        var element = TestData.Parse("{\"b\":[1,true,null,\"x\"],\"a\":{\"c\":-12}}");
        var converted = CanonicalJson.FromElement(element);

        Assert.Equal("{\"a\":{\"c\":-12},\"b\":[1,true,null,\"x\"]}", CanonicalJson.Serialize(converted));
    }

    [Fact]
    public void FromElement_RejectsFractionsAndDuplicateKeys()
    {
        Assert.Throws<FormatException>(() => CanonicalJson.FromElement(TestData.Parse("{\"n\":1.5}")));
        Assert.Throws<FormatException>(() => CanonicalJson.FromElement(TestData.Parse("{\"a\":1,\"a\":2}")));
    }

    [Fact]
    public void Serialize_RejectsUnsupportedValues()
    {
        Assert.Throws<FormatException>(() => CanonicalJson.Serialize(new object()));
        Assert.Throws<FormatException>(() => CanonicalJson.Serialize(1.5));
    }
}
