namespace SwitchProof.Notary.Core;

/// <summary>
/// Thrown when a request or statement does not have the exact documented shape.
/// The message is safe to return to the caller: it never repeats field values.
/// </summary>
public sealed class NotaryValidationException : Exception
{
    public NotaryValidationException(string message) : base(message)
    {
    }
}
