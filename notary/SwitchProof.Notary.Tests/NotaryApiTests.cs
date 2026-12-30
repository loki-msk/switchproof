using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Tests;

public sealed class NotaryApiTests : IClassFixture<NotaryApiFactory>
{
    private readonly HttpClient _client;

    public NotaryApiTests(NotaryApiFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task Root_AndHealth_DescribeServiceWithSecurityHeaders()
    {
        using var rootResponse = await _client.GetAsync("/");
        var root = await ReadJsonAsync(rootResponse);
        Assert.Equal(HttpStatusCode.OK, rootResponse.StatusCode);
        Assert.True(root.GetProperty("ok").GetBoolean());
        Assert.Equal("switchproof-notary", root.GetProperty("service").GetString());
        Assert.Equal("POST /api/notarise", root.GetProperty("endpoints").GetProperty("notarise").GetString());

        using var healthResponse = await _client.GetAsync("/api/health");
        var health = await ReadJsonAsync(healthResponse);
        Assert.Equal(HttpStatusCode.OK, healthResponse.StatusCode);
        Assert.True(health.GetProperty("ok").GetBoolean());
        Assert.Equal("ES256", health.GetProperty("algorithm").GetString());
        Assert.StartsWith("sp-", health.GetProperty("keyId").GetString());
        Assert.Equal("nosniff", healthResponse.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("no-referrer", healthResponse.Headers.GetValues("Referrer-Policy").Single());
        Assert.Equal("no-store", healthResponse.Headers.GetValues("Cache-Control").Single());
    }

    [Fact]
    public async Task PublicKey_HasOnlyPublicMaterial_AndCorsOnlyForAllowedOrigins()
    {
        using var allowedRequest = new HttpRequestMessage(HttpMethod.Get, "/api/public-key");
        allowedRequest.Headers.Add("Origin", NotaryApiFactory.AllowedOrigin);
        using var allowedResponse = await _client.SendAsync(allowedRequest);
        var body = await ReadJsonAsync(allowedResponse);

        Assert.Equal(HttpStatusCode.OK, allowedResponse.StatusCode);
        Assert.Equal(NotaryApiFactory.AllowedOrigin, allowedResponse.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Contains("Origin", string.Join(",", allowedResponse.Headers.Vary));

        using var key = NotaryKey.FromPrivateKey(NotaryApiFactory.PrivateKeyBase64);
        Assert.Equal(key.KeyId, body.GetProperty("keyId").GetString());
        var jwk = body.GetProperty("jwk");
        Assert.Equal(new[] { "crv", "kty", "x", "y" }, jwk.EnumerateObject().Select(property => property.Name).Order().ToArray());
        Assert.Equal(32, Base64Url.Decode(jwk.GetProperty("x").GetString()).Length);
        Assert.Equal(32, Base64Url.Decode(jwk.GetProperty("y").GetString()).Length);
        Assert.Equal(key.PublicKeyPem, body.GetProperty("pem").GetString());
        var raw = await allowedResponse.Content.ReadAsStringAsync();
        Assert.DoesNotContain("PRIVATE KEY", raw, StringComparison.Ordinal);
        Assert.DoesNotContain(NotaryApiFactory.PrivateKeyBase64, raw, StringComparison.Ordinal);

        using var deniedRequest = new HttpRequestMessage(HttpMethod.Get, "/api/public-key");
        deniedRequest.Headers.Add("Origin", NotaryApiFactory.DisallowedOrigin);
        using var deniedResponse = await _client.SendAsync(deniedRequest);
        Assert.Equal(HttpStatusCode.OK, deniedResponse.StatusCode);
        Assert.False(deniedResponse.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Preflight_AllowsConfiguredOriginAndHeaders_AndRejectsOthers()
    {
        using var allowed = PreflightRequest("/api/notarise", NotaryApiFactory.AllowedOrigin);
        using var allowedResponse = await _client.SendAsync(allowed);
        Assert.Equal(HttpStatusCode.NoContent, allowedResponse.StatusCode);
        Assert.Equal(NotaryApiFactory.AllowedOrigin, allowedResponse.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Contains("POST", string.Join(",", allowedResponse.Headers.GetValues("Access-Control-Allow-Methods")));
        Assert.Contains("content-type", string.Join(",", allowedResponse.Headers.GetValues("Access-Control-Allow-Headers")), StringComparison.OrdinalIgnoreCase);
        Assert.False(allowedResponse.Headers.Contains("Access-Control-Allow-Credentials"));

        using var denied = PreflightRequest("/api/notarise", NotaryApiFactory.DisallowedOrigin);
        using var deniedResponse = await _client.SendAsync(denied);
        Assert.False(deniedResponse.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Notarise_AllowedOrigin_ReturnsAttestationThatVerifies()
    {
        using var request = JsonRequest(
            HttpMethod.Post,
            "/api/notarise",
            NotaryApiFactory.AllowedOrigin,
            TestData.NotariseRequest());
        using var response = await _client.SendAsync(request);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(NotaryApiFactory.AllowedOrigin, response.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.True(body.GetProperty("ok").GetBoolean());
        var attestation = body.GetProperty("attestation");
        Assert.Equal(1, attestation.GetProperty("version").GetInt32());
        Assert.Equal("ES256", attestation.GetProperty("algorithm").GetString());
        Assert.Matches(@"\Asp-[A-Za-z0-9_-]{43}\z", attestation.GetProperty("keyId").GetString());
        Assert.Equal(64, Base64Url.Decode(attestation.GetProperty("signature").GetString()).Length);
        Assert.Equal("support", attestation.GetProperty("statement").GetProperty("packId").GetString());
        Assert.Equal(NotaryService.ComputeStatementDigest(TestData.Statement()), attestation.GetProperty("statementDigest").GetString());

        using var verifyRequest = JsonRequest(
            HttpMethod.Post,
            "/api/verify",
            NotaryApiFactory.AllowedOrigin,
            new Dictionary<string, object?> { ["attestation"] = attestation.Clone() });
        using var verifyResponse = await _client.SendAsync(verifyRequest);
        var verified = await ReadJsonAsync(verifyResponse);
        Assert.Equal(HttpStatusCode.OK, verifyResponse.StatusCode);
        Assert.True(verified.GetProperty("ok").GetBoolean());
        Assert.True(verified.GetProperty("valid").GetBoolean());
        Assert.Equal(JsonValueKind.Null, verified.GetProperty("reason").ValueKind);
        Assert.Equal(attestation.GetProperty("statementDigest").GetString(), verified.GetProperty("statementDigest").GetString());
    }

    [Fact]
    public async Task Notarise_WithoutOriginHeader_StillWorksForCommandLineClients()
    {
        using var request = JsonRequest(HttpMethod.Post, "/api/notarise", origin: null, TestData.NotariseRequest());
        using var response = await _client.SendAsync(request);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(body.GetProperty("ok").GetBoolean());
        Assert.False(response.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Notarise_DisallowedOrigin_IsForbiddenEvenWhenStatementOriginIsAllowed()
    {
        using var request = JsonRequest(
            HttpMethod.Post,
            "/api/notarise",
            NotaryApiFactory.DisallowedOrigin,
            TestData.NotariseRequest());
        using var response = await _client.SendAsync(request);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.False(body.GetProperty("ok").GetBoolean());
        Assert.Equal("origin_not_allowed", body.GetProperty("error").GetProperty("code").GetString());
        Assert.False(response.Headers.Contains("Access-Control-Allow-Origin"));

        using var verifyRequest = JsonRequest(
            HttpMethod.Post,
            "/api/verify",
            NotaryApiFactory.DisallowedOrigin,
            new Dictionary<string, object?> { ["attestation"] = new Dictionary<string, object?>() });
        using var verifyResponse = await _client.SendAsync(verifyRequest);
        Assert.Equal(HttpStatusCode.Forbidden, verifyResponse.StatusCode);
    }

    [Fact]
    public async Task Notarise_RejectsExtraFields_SoRecordContentCannotBeSubmitted()
    {
        var statement = TestData.StatementMap();
        statement["customerEmail"] = "synthetic-person@example.test";
        using var extraRequest = JsonRequest(
            HttpMethod.Post,
            "/api/notarise",
            NotaryApiFactory.AllowedOrigin,
            TestData.NotariseRequest(statement));
        using var extraResponse = await _client.SendAsync(extraRequest);
        var extraBody = await ReadJsonAsync(extraResponse);
        var extraText = extraBody.GetRawText();

        Assert.Equal(HttpStatusCode.BadRequest, extraResponse.StatusCode);
        Assert.Equal("invalid_statement", extraBody.GetProperty("error").GetProperty("code").GetString());
        Assert.Contains("unsupported field", extraBody.GetProperty("error").GetProperty("message").GetString(), StringComparison.Ordinal);
        Assert.DoesNotContain("synthetic-person@example.test", extraText, StringComparison.Ordinal);

        var withRecords = TestData.NotariseRequest();
        withRecords["records"] = new[] { new Dictionary<string, object?> { ["subject"] = "private ticket text" } };
        using var topLevelRequest = JsonRequest(
            HttpMethod.Post,
            "/api/notarise",
            NotaryApiFactory.AllowedOrigin,
            withRecords);
        using var topLevelResponse = await _client.SendAsync(topLevelRequest);
        var topLevelBody = await ReadJsonAsync(topLevelResponse);
        Assert.Equal(HttpStatusCode.BadRequest, topLevelResponse.StatusCode);
        Assert.Equal("invalid_request", topLevelBody.GetProperty("error").GetProperty("code").GetString());
        Assert.DoesNotContain("private ticket text", topLevelBody.GetRawText(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Notarise_RejectsInvalidStatementValues()
    {
        var notAllowed = TestData.StatementMap("https://other-valid.example.test");
        using var originRequest = JsonRequest(HttpMethod.Post, "/api/notarise", NotaryApiFactory.AllowedOrigin, TestData.NotariseRequest(notAllowed));
        using var originResponse = await _client.SendAsync(originRequest);
        var originBody = await ReadJsonAsync(originResponse);
        Assert.Equal(HttpStatusCode.BadRequest, originResponse.StatusCode);
        Assert.Equal("invalid_statement", originBody.GetProperty("error").GetProperty("code").GetString());
        Assert.Contains("allowed console origin", originBody.GetProperty("error").GetProperty("message").GetString(), StringComparison.Ordinal);

        var badDigest = TestData.StatementMap();
        badDigest["stagedDigest"] = "ABC";
        using var digestRequest = JsonRequest(HttpMethod.Post, "/api/notarise", NotaryApiFactory.AllowedOrigin, TestData.NotariseRequest(badDigest));
        using var digestResponse = await _client.SendAsync(digestRequest);
        var digestBody = await ReadJsonAsync(digestResponse);
        Assert.Equal(HttpStatusCode.BadRequest, digestResponse.StatusCode);
        Assert.Equal("invalid_statement", digestBody.GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public async Task Notarise_RejectsWrongContentTypeMalformedJsonAndEmptyBody()
    {
        using var textRequest = new HttpRequestMessage(HttpMethod.Post, "/api/notarise")
        {
            Content = new StringContent("{\"statement\":{}}", Encoding.UTF8, "text/plain"),
        };
        textRequest.Headers.Add("Origin", NotaryApiFactory.AllowedOrigin);
        using var textResponse = await _client.SendAsync(textRequest);
        var textBody = await ReadJsonAsync(textResponse);
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, textResponse.StatusCode);
        Assert.Equal("unsupported_media_type", textBody.GetProperty("error").GetProperty("code").GetString());

        using var malformedRequest = RawJsonRequest(HttpMethod.Post, "/api/notarise", NotaryApiFactory.AllowedOrigin, "{\"statement\":");
        using var malformedResponse = await _client.SendAsync(malformedRequest);
        var malformedBody = await ReadJsonAsync(malformedResponse);
        Assert.Equal(HttpStatusCode.BadRequest, malformedResponse.StatusCode);
        Assert.Equal("invalid_request", malformedBody.GetProperty("error").GetProperty("code").GetString());

        using var emptyRequest = RawJsonRequest(HttpMethod.Post, "/api/notarise", NotaryApiFactory.AllowedOrigin, string.Empty);
        using var emptyResponse = await _client.SendAsync(emptyRequest);
        var emptyBody = await ReadJsonAsync(emptyResponse);
        Assert.Equal(HttpStatusCode.BadRequest, emptyResponse.StatusCode);
        Assert.Equal("invalid_request", emptyBody.GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public async Task Notarise_RejectsOversizedBodies_WithAndWithoutContentLength()
    {
        var oversized = "{\"statement\":" + new string(' ', 17 * 1024) + "}";
        using var sizedRequest = RawJsonRequest(HttpMethod.Post, "/api/notarise", NotaryApiFactory.AllowedOrigin, oversized);
        using var sizedResponse = await _client.SendAsync(sizedRequest);
        var sizedBody = await ReadJsonAsync(sizedResponse);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, sizedResponse.StatusCode);
        Assert.Equal("request_too_large", sizedBody.GetProperty("error").GetProperty("code").GetString());

        var bytes = Encoding.UTF8.GetBytes(oversized);
        using var streamedRequest = new HttpRequestMessage(HttpMethod.Post, "/api/notarise")
        {
            Content = new StreamContent(new MemoryStream(bytes)),
        };
        streamedRequest.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        streamedRequest.Headers.TransferEncodingChunked = true;
        streamedRequest.Headers.Add("Origin", NotaryApiFactory.AllowedOrigin);
        using var streamedResponse = await _client.SendAsync(streamedRequest);
        var streamedBody = await ReadJsonAsync(streamedResponse);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, streamedResponse.StatusCode);
        Assert.Equal("request_too_large", streamedBody.GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public async Task Verify_TamperedAttestation_ReturnsValidFalseWithStableReason()
    {
        var attestation = await NotariseAsync();

        var changedCount = CloneObject(attestation);
        changedCount["statement"]!.AsObject()["finalisedCount"] = 7;
        var countBody = await VerifyAsync(changedCount);
        Assert.False(countBody.GetProperty("valid").GetBoolean());
        Assert.Equal("statement_digest_mismatch", countBody.GetProperty("reason").GetString());

        var changedSignature = CloneObject(attestation);
        var signatureBytes = Base64Url.Decode(attestation.GetProperty("signature").GetString());
        signatureBytes[10] ^= 0x80;
        changedSignature["signature"] = Base64Url.Encode(signatureBytes);
        var signatureBody = await VerifyAsync(changedSignature);
        Assert.False(signatureBody.GetProperty("valid").GetBoolean());
        Assert.Equal("invalid_signature", signatureBody.GetProperty("reason").GetString());

        var changedAlgorithm = CloneObject(attestation);
        changedAlgorithm["algorithm"] = "none";
        var algorithmBody = await VerifyAsync(changedAlgorithm);
        Assert.False(algorithmBody.GetProperty("valid").GetBoolean());
        Assert.Equal("unsupported_algorithm", algorithmBody.GetProperty("reason").GetString());
    }

    [Fact]
    public async Task Verify_MalformedRequests_ReturnBadRequest()
    {
        using var emptyRequest = JsonRequest(
            HttpMethod.Post,
            "/api/verify",
            NotaryApiFactory.AllowedOrigin,
            new Dictionary<string, object?>());
        using var emptyResponse = await _client.SendAsync(emptyRequest);
        var emptyBody = await ReadJsonAsync(emptyResponse);
        Assert.Equal(HttpStatusCode.BadRequest, emptyResponse.StatusCode);
        Assert.Equal("invalid_request", emptyBody.GetProperty("error").GetProperty("code").GetString());

        using var badAttestationRequest = JsonRequest(
            HttpMethod.Post,
            "/api/verify",
            NotaryApiFactory.AllowedOrigin,
            new Dictionary<string, object?> { ["attestation"] = new Dictionary<string, object?> { ["version"] = 1 } });
        using var badResponse = await _client.SendAsync(badAttestationRequest);
        var badBody = await ReadJsonAsync(badResponse);
        Assert.Equal(HttpStatusCode.BadRequest, badResponse.StatusCode);
        Assert.Equal("invalid_attestation", badBody.GetProperty("error").GetProperty("code").GetString());
    }

    private async Task<JsonElement> NotariseAsync()
    {
        using var request = JsonRequest(
            HttpMethod.Post,
            "/api/notarise",
            NotaryApiFactory.AllowedOrigin,
            TestData.NotariseRequest());
        using var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await ReadJsonAsync(response);
        return body.GetProperty("attestation").Clone();
    }

    private async Task<JsonElement> VerifyAsync(JsonObject attestation)
    {
        using var request = JsonRequest(
            HttpMethod.Post,
            "/api/verify",
            NotaryApiFactory.AllowedOrigin,
            new Dictionary<string, object?> { ["attestation"] = attestation });
        using var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await ReadJsonAsync(response);
        return body.Clone();
    }

    private static JsonObject CloneObject(JsonElement element)
    {
        return JsonNode.Parse(element.GetRawText())!.AsObject();
    }

    private static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync();
        using var document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }

    private static HttpRequestMessage JsonRequest(HttpMethod method, string path, string? origin, object body)
    {
        var serialized = JsonSerializer.Serialize(body);
        return RawJsonRequest(method, path, origin, serialized);
    }

    private static HttpRequestMessage RawJsonRequest(HttpMethod method, string path, string? origin, string json)
    {
        var request = new HttpRequestMessage(method, path)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
        if (origin is not null)
        {
            request.Headers.Add("Origin", origin);
        }
        return request;
    }

    private static HttpRequestMessage PreflightRequest(string path, string origin)
    {
        var request = new HttpRequestMessage(HttpMethod.Options, path);
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "content-type");
        return request;
    }
}
