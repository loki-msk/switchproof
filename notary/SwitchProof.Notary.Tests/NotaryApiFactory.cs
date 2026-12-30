using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace SwitchProof.Notary.Tests;

public sealed class NotaryApiFactory : WebApplicationFactory<Program>
{
    public const string AllowedOrigin = "https://console.example.test";
    public const string LocalOrigin = "http://127.0.0.1:5173";
    public const string DisallowedOrigin = "https://attacker.example.test";

    public static readonly string PrivateKeyBase64 = CreatePrivateKey();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Production");
        builder.ConfigureAppConfiguration((_, configuration) =>
        {
            configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["SWITCHPROOF_NOTARY_PRIVATE_KEY"] = PrivateKeyBase64,
                ["SWITCHPROOF_ALLOWED_ORIGINS"] = AllowedOrigin + "," + LocalOrigin,
            });
        });
    }

    private static string CreatePrivateKey()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        return Convert.ToBase64String(key.ExportPkcs8PrivateKey());
    }
}
