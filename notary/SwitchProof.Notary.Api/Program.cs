using System.Globalization;
using Microsoft.AspNetCore.Cors.Infrastructure;
using SwitchProof.Notary.Api;
using SwitchProof.Notary.Core;

var builder = WebApplication.CreateBuilder(args);

// Hosts such as Render set PORT and expect the service to listen on it. Local launch
// profiles and tests do not set PORT, so their configured URLs stay in effect.
var port = Environment.GetEnvironmentVariable("PORT");
if (int.TryParse(port, NumberStyles.None, CultureInfo.InvariantCulture, out var parsedPort) && parsedPort is > 0 and <= 65535)
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{parsedPort}");
}

// Requests are tiny; stop oversized bodies before they reach an endpoint.
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 64 * 1024);

builder.Services.AddSingleton(serviceProvider =>
    NotaryRuntime.Create(
        serviceProvider.GetRequiredService<IConfiguration>(),
        serviceProvider.GetRequiredService<IHostEnvironment>()));
builder.Services.AddSingleton(serviceProvider => serviceProvider.GetRequiredService<NotaryRuntime>().Key);
builder.Services.AddSingleton(serviceProvider => serviceProvider.GetRequiredService<NotaryRuntime>().Service);

builder.Services.AddCors();
builder.Services.AddOptions<CorsOptions>().Configure<NotaryRuntime>((options, runtime) =>
{
    options.AddPolicy("console", policy =>
    {
        policy
            .WithOrigins(runtime.AllowedOrigins.ToArray())
            .WithMethods("GET", "POST", "OPTIONS")
            .WithHeaders("Content-Type")
            .SetPreflightMaxAge(TimeSpan.FromMinutes(10));
    });
});

var app = builder.Build();
var runtime = app.Services.GetRequiredService<NotaryRuntime>();

if (runtime.EphemeralKey)
{
    app.Logger.LogWarning(
        "SWITCHPROOF_NOTARY_PRIVATE_KEY is not set; using an ephemeral development key ({KeyId}). Attestations will not verify after a restart. Never use this mode for a public deployment.",
        runtime.Key.KeyId);
}

app.Use(async (context, next) =>
{
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    context.Response.Headers["Cache-Control"] = "no-store";
    await next();
});

app.UseCors("console");

app.MapGet("/", () => Results.Json(new Dictionary<string, object?>
{
    ["ok"] = true,
    ["service"] = "switchproof-notary",
    ["description"] = "Optional notary for SwitchProof. Signs finalisation receipt metadata only: no record content, no database.",
    ["endpoints"] = new Dictionary<string, object?>
    {
        ["health"] = "GET /api/health",
        ["publicKey"] = "GET /api/public-key",
        ["notarise"] = "POST /api/notarise",
        ["verify"] = "POST /api/verify",
    },
}));

app.MapGet("/api/health", (NotaryService notary) => Results.Json(new Dictionary<string, object?>
{
    ["ok"] = true,
    ["service"] = "switchproof-notary",
    ["version"] = "1.0.0",
    ["algorithm"] = notary.Algorithm,
    ["keyId"] = notary.KeyId,
    ["time"] = DateTimeOffset.UtcNow.ToString(NotaryService.IssuedAtFormat, CultureInfo.InvariantCulture),
}));

app.MapGet("/api/public-key", (NotaryService notary) => Results.Json(new Dictionary<string, object?>
{
    ["ok"] = true,
    ["service"] = "switchproof-notary",
    ["algorithm"] = notary.Algorithm,
    ["keyId"] = notary.KeyId,
    ["jwk"] = notary.PublicJwk,
    ["pem"] = notary.PublicKeyPem,
    ["signatureEncoding"] = "IEEE P1363 raw r || s (64 bytes), base64url without padding",
    ["signedPayload"] = "Canonical JSON of the attestation fields except signature",
}));

app.MapPost("/api/notarise", NotaryEndpoints.NotariseAsync);
app.MapPost("/api/verify", NotaryEndpoints.VerifyAsync);

app.Run();

/// <summary>Exposed so the integration test project can host the API in memory.</summary>
public partial class Program;
