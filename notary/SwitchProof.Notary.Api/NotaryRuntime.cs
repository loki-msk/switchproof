using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Api;

/// <summary>
/// Resolved once after the host is built: the signing key, the notary service and
/// the browser origins allowed to call it. Keeping this out of top-level builder
/// reads means test hosts and deployment configuration are both read consistently.
/// </summary>
public sealed class NotaryRuntime
{
    private NotaryRuntime(NotaryKey key, NotaryService service, IReadOnlyList<string> allowedOrigins, bool ephemeralKey)
    {
        Key = key;
        Service = service;
        AllowedOrigins = allowedOrigins;
        EphemeralKey = ephemeralKey;
    }

    public NotaryKey Key { get; }

    public NotaryService Service { get; }

    public IReadOnlyList<string> AllowedOrigins { get; }

    public bool EphemeralKey { get; }

    public static NotaryRuntime Create(IConfiguration configuration, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        ArgumentNullException.ThrowIfNull(environment);

        var allowedOrigins = NotaryOrigins.Parse(configuration["SWITCHPROOF_ALLOWED_ORIGINS"]);
        var configuredKey = configuration["SWITCHPROOF_NOTARY_PRIVATE_KEY"];
        var ephemeralKey = string.IsNullOrWhiteSpace(configuredKey);

        NotaryKey key;
        if (ephemeralKey)
        {
            if (!environment.IsDevelopment())
            {
                throw new InvalidOperationException(
                    "SWITCHPROOF_NOTARY_PRIVATE_KEY must be set outside Development. Provide an ECDSA P-256 private key as PEM or base64 PKCS#8 DER.");
            }
            key = NotaryKey.GenerateEphemeral();
        }
        else
        {
            key = NotaryKey.FromPrivateKey(configuredKey!);
        }

        try
        {
            var service = new NotaryService(key, allowedOrigins);
            return new NotaryRuntime(key, service, allowedOrigins, ephemeralKey);
        }
        catch
        {
            key.Dispose();
            throw;
        }
    }
}
