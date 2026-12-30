using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Tests;

public sealed class NotaryOriginsTests
{
    [Fact]
    public void Parse_Blank_ReturnsDefaultsIncludingPagesConsoleAndLocalVite()
    {
        var origins = NotaryOrigins.Parse(null);

        Assert.Contains("https://loki-msk.github.io", origins);
        Assert.Contains("http://127.0.0.1:5173", origins);
        Assert.Contains("http://localhost:4173", origins);
        Assert.DoesNotContain("*", origins);
    }

    [Fact]
    public void Parse_TrimsDeduplicatesAndPreservesOrder()
    {
        var origins = NotaryOrigins.Parse(" https://a.example.test , http://127.0.0.1:5173 , https://a.example.test ");

        Assert.Equal(new[] { "https://a.example.test", "http://127.0.0.1:5173" }, origins);
    }

    [Theory]
    [InlineData("https://a.example.test,http://example.test")]
    [InlineData("https://a.example.test,*")]
    [InlineData("https://a.example.test,https://b.example.test/path")]
    [InlineData("https://a.example.test,")]
    [InlineData("http://10.0.0.5:5173")]
    public void Parse_RejectsInvalidEntries(string configured)
    {
        Assert.Throws<InvalidOperationException>(() => NotaryOrigins.Parse(configured));
    }

    [Theory]
    [InlineData("https://loki-msk.github.io")]
    [InlineData("https://console.example.test:8443")]
    [InlineData("http://127.0.0.1:5173")]
    [InlineData("http://localhost:4173")]
    [InlineData("http://[::1]:5173")]
    public void IsValidOrigin_AcceptsHttpsAndLoopbackHttp(string origin)
    {
        Assert.True(NotaryOrigins.IsValidOrigin(origin));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("*")]
    [InlineData("null")]
    [InlineData("http://example.test")]
    [InlineData("http://localhost.example.test")]
    [InlineData("https://example.test/")]
    [InlineData("https://example.test/switchproof")]
    [InlineData("https://user@example.test")]
    [InlineData("https://example.test?x=1")]
    [InlineData("https://example.test#fragment")]
    [InlineData("ftp://example.test")]
    [InlineData("javascript:alert(1)")]
    public void IsValidOrigin_RejectsNonOriginsWildcardsAndPublicHttp(string? origin)
    {
        Assert.False(NotaryOrigins.IsValidOrigin(origin));
    }
}
