using System.Security.Cryptography;
using System.Text;
using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Tests;

public sealed class NotaryKeyTests
{
    [Fact]
    public void GenerateEphemeral_ProducesP256KeyWithStableThumbprintKeyId()
    {
        using var key = TestData.NewKey();

        Assert.StartsWith("sp-", key.KeyId);
        Assert.Equal("sp-".Length + 43, key.KeyId.Length);
        Assert.Equal("EC", key.PublicJwk["kty"]);
        Assert.Equal("P-256", key.PublicJwk["crv"]);
        Assert.Equal(32, Base64Url.Decode((string)key.PublicJwk["x"]!).Length);
        Assert.Equal(32, Base64Url.Decode((string)key.PublicJwk["y"]!).Length);
        Assert.Contains("BEGIN PUBLIC KEY", key.PublicKeyPem);
        Assert.DoesNotContain("PRIVATE", key.PublicKeyPem);

        var thumbprint = SHA256.HashData(Encoding.UTF8.GetBytes(CanonicalJson.Serialize(key.PublicJwk)));
        Assert.Equal("sp-" + Base64Url.Encode(thumbprint), key.KeyId);
    }

    [Fact]
    public void SignAndVerify_UseRaw64ByteP1363Signatures()
    {
        using var key = TestData.NewKey();
        var data = Encoding.UTF8.GetBytes("switchproof");
        var signature = key.Sign(data);

        Assert.Equal(64, signature.Length);
        Assert.True(key.Verify(data, signature));
        Assert.False(key.Verify(Encoding.UTF8.GetBytes("switchproof!"), signature));
        Assert.False(key.Verify(data, signature[..63]));
        Assert.False(key.Verify(data, new byte[64]));
    }

    [Fact]
    public void FromPrivateKey_ReloadsSameKeyFromBase64DerAndPem()
    {
        using var source = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var der = source.ExportPkcs8PrivateKey();
        var pem = source.ExportPkcs8PrivateKeyPem();
        using var fromBase64 = NotaryKey.FromPrivateKey(Convert.ToBase64String(der));
        using var fromPem = NotaryKey.FromPrivateKey(pem);
        using var fromEscapedPem = NotaryKey.FromPrivateKey(pem.Replace("\n", "\\n", StringComparison.Ordinal));
        var data = Encoding.UTF8.GetBytes("reload-me");
        var signature = fromBase64.Sign(data);

        Assert.Equal(fromBase64.KeyId, fromPem.KeyId);
        Assert.Equal(fromPem.KeyId, fromEscapedPem.KeyId);
        Assert.Equal(fromBase64.PublicJwk["x"], fromPem.PublicJwk["x"]);
        Assert.True(fromBase64.Verify(data, signature));
        Assert.True(fromPem.Verify(data, signature));
        Assert.True(fromEscapedPem.Verify(data, signature));
    }

    [Fact]
    public void FromPrivateKey_RejectsOtherCurvesAndGarbage()
    {
        using var p384 = ECDsa.Create(ECCurve.NamedCurves.nistP384);
        var der = Convert.ToBase64String(p384.ExportPkcs8PrivateKey());

        Assert.Throws<ArgumentException>(() => NotaryKey.FromPrivateKey(der));
        Assert.Throws<ArgumentException>(() => NotaryKey.FromPrivateKey("not a key"));
        Assert.Throws<ArgumentException>(() => NotaryKey.FromPrivateKey("   "));
    }

    [Theory]
    [InlineData("YQ==")] // padding is not used
    [InlineData("YR")] // non-zero unused trailing bits
    [InlineData("Y")] // length mod 4 == 1
    [InlineData("Y Q")]
    [InlineData("YQ\n")]
    [InlineData("YQ=")]
    [InlineData("a+b/")]
    public void Base64Url_RejectsNonCanonicalInput(string text)
    {
        Assert.Throws<FormatException>(() => Base64Url.Decode(text));
    }

    [Fact]
    public void Base64Url_RoundTripsAllByteValues()
    {
        var bytes = Enumerable.Range(0, 256).Select(value => (byte)value).ToArray();
        var encoded = Base64Url.Encode(bytes);

        Assert.DoesNotContain('=', encoded);
        Assert.Equal(bytes, Base64Url.Decode(encoded));
    }
}
