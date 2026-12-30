using System.Text.Json;
using SwitchProof.Notary.Core;

namespace SwitchProof.Notary.Api;

/// <summary>
/// HTTP surface for the notary. Requests are capped at 16 KiB, must be JSON, and
/// pass a strict field whitelist before anything is signed. Responses never echo
/// request field values.
/// </summary>
public static class NotaryEndpoints
{
    public const int MaxRequestBytes = 16 * 1024;

    private static readonly string[] RequestFields = { "statement" };
    private static readonly string[] VerifyRequestFields = { "attestation" };

    public static async Task<IResult> NotariseAsync(HttpContext context, NotaryService notary)
    {
        if (CheckOrigin(context, notary) is { } denied)
        {
            return denied;
        }

        var (document, readError) = await ReadJsonAsync(context);
        if (readError is not null)
        {
            return readError;
        }

        using (document)
        {
            JsonElement statementElement;
            try
            {
                var properties = StrictJson.ReadObject(
                    document!.RootElement,
                    "request",
                    RequestFields,
                    RequestFields);
                statementElement = properties["statement"];
            }
            catch (NotaryValidationException exception)
            {
                return Error(StatusCodes.Status400BadRequest, "invalid_request", exception.Message);
            }

            try
            {
                var statement = NotaryStatement.Parse(statementElement, "statement");
                var attestation = notary.Issue(statement);
                return Results.Json(
                    new Dictionary<string, object?>
                    {
                        ["ok"] = true,
                        ["attestation"] = attestation.ToMap(),
                    },
                    statusCode: StatusCodes.Status200OK);
            }
            catch (NotaryValidationException exception)
            {
                return Error(StatusCodes.Status400BadRequest, "invalid_statement", exception.Message);
            }
        }
    }

    public static async Task<IResult> VerifyAsync(HttpContext context, NotaryService notary)
    {
        if (CheckOrigin(context, notary) is { } denied)
        {
            return denied;
        }

        var (document, readError) = await ReadJsonAsync(context);
        if (readError is not null)
        {
            return readError;
        }

        using (document)
        {
            JsonElement attestationElement;
            try
            {
                var properties = StrictJson.ReadObject(
                    document!.RootElement,
                    "request",
                    VerifyRequestFields,
                    VerifyRequestFields);
                attestationElement = properties["attestation"];
            }
            catch (NotaryValidationException exception)
            {
                return Error(StatusCodes.Status400BadRequest, "invalid_request", exception.Message);
            }

            try
            {
                var outcome = notary.Verify(attestationElement);
                return Results.Json(
                    new Dictionary<string, object?>
                    {
                        ["ok"] = true,
                        ["valid"] = outcome.Valid,
                        ["reason"] = outcome.Reason,
                        ["keyId"] = notary.KeyId,
                        ["statementDigest"] = outcome.StatementDigest,
                    },
                    statusCode: StatusCodes.Status200OK);
            }
            catch (NotaryValidationException exception)
            {
                return Error(StatusCodes.Status400BadRequest, "invalid_attestation", exception.Message);
            }
        }
    }

    private static IResult? CheckOrigin(HttpContext context, NotaryService notary)
    {
        var origin = context.Request.Headers.Origin.ToString();
        if (origin.Length > 0 && !notary.AllowedOrigins.Contains(origin))
        {
            return Error(
                StatusCodes.Status403Forbidden,
                "origin_not_allowed",
                "This origin is not allowed to use the notary.");
        }
        return null;
    }

    private static async Task<(JsonDocument? Document, IResult? Error)> ReadJsonAsync(HttpContext context)
    {
        var request = context.Request;
        if (!request.HasJsonContentType())
        {
            return (null, Error(
                StatusCodes.Status415UnsupportedMediaType,
                "unsupported_media_type",
                "Send the request as application/json."));
        }
        if (request.ContentLength is > MaxRequestBytes)
        {
            return (null, TooLarge());
        }

        using var body = new MemoryStream();
        var buffer = new byte[4096];
        while (true)
        {
            var read = await request.Body.ReadAsync(buffer.AsMemory(), context.RequestAborted);
            if (read == 0)
            {
                break;
            }
            if (body.Length + read > MaxRequestBytes)
            {
                return (null, TooLarge());
            }
            body.Write(buffer, 0, read);
        }

        if (body.Length == 0)
        {
            return (null, Error(StatusCodes.Status400BadRequest, "invalid_request", "The request body is empty."));
        }

        try
        {
            var document = JsonDocument.Parse(
                body.ToArray(),
                new JsonDocumentOptions { MaxDepth = 8 });
            return (document, null);
        }
        catch (JsonException)
        {
            return (null, Error(StatusCodes.Status400BadRequest, "invalid_request", "The request body is not valid JSON."));
        }
    }

    private static IResult TooLarge()
    {
        return Error(
            StatusCodes.Status413PayloadTooLarge,
            "request_too_large",
            "The request body is larger than 16 KiB.");
    }

    private static IResult Error(int statusCode, string code, string message)
    {
        return Results.Json(
            new Dictionary<string, object?>
            {
                ["ok"] = false,
                ["error"] = new Dictionary<string, object?>
                {
                    ["code"] = code,
                    ["message"] = message,
                },
            },
            statusCode: statusCode);
    }
}
