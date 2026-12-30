using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Konscious.Security.Cryptography;
using Planna.Application.Identity;

namespace Planna.Infrastructure.Identity;

public sealed class Argon2idPasswordHasher : IPasswordHasher
{
    private const int DefaultMemoryKiB = 19456;
    private const int DefaultIterations = 2;
    private const int DefaultParallelism = 1;
    private const int SaltBytes = 16;
    private const int HashBytes = 32;
    private const int MaxPasswordBytes = 1024;
    private readonly string dummyHash;

    public Argon2idPasswordHasher()
    {
        dummyHash = Hash("planna-timing-equalization-placeholder");
    }

    public string Hash(string password)
    {
        ArgumentNullException.ThrowIfNull(password);
        var passwordBytes = Encoding.UTF8.GetBytes(password);
        if (passwordBytes.Length > MaxPasswordBytes)
            throw new ArgumentException("Password is too long.", nameof(password));
        var salt = RandomNumberGenerator.GetBytes(SaltBytes);
        var hash = Derive(passwordBytes, salt, DefaultMemoryKiB, DefaultIterations,
            DefaultParallelism, HashBytes);
        return $"$argon2id$v=19$m={DefaultMemoryKiB},t={DefaultIterations},p={DefaultParallelism}" +
            $"${EncodeBase64(salt)}${EncodeBase64(hash)}";
    }

    public bool Verify(string password, string encodedHash)
    {
        if (password is null || string.IsNullOrEmpty(encodedHash)) return false;
        var passwordBytes = Encoding.UTF8.GetBytes(password);
        if (passwordBytes.Length > MaxPasswordBytes) return false;
        var parts = encodedHash.Split('$');
        if (parts.Length != 6 || parts[0].Length != 0 || parts[1] != "argon2id" || parts[2] != "v=19")
            return false;
        if (!TryParseParameters(parts[3], out var memoryKiB, out var iterations, out var parallelism))
            return false;
        if (!TryDecodeBase64(parts[4], 16, 64, out var salt) ||
            !TryDecodeBase64(parts[5], 16, 64, out var expected))
            return false;
        try
        {
            var actual = Derive(passwordBytes, salt, memoryKiB, iterations, parallelism, expected.Length);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch (Exception ex) when (ex is ArgumentException or CryptographicException)
        {
            return false;
        }
    }

    public void VerifyDummy(string password)
    {
        _ = Verify(password, dummyHash);
    }

    private static byte[] Derive(byte[] password, byte[] salt, int memoryKiB,
        int iterations, int parallelism, int hashLength)
    {
        using var argon = new Argon2id(password)
        {
            Salt = salt,
            DegreeOfParallelism = parallelism,
            MemorySize = memoryKiB,
            Iterations = iterations
        };
        return argon.GetBytes(hashLength);
    }

    private static bool TryParseParameters(string value, out int memoryKiB,
        out int iterations, out int parallelism)
    {
        memoryKiB = iterations = parallelism = 0;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in value.Split(','))
        {
            var pair = item.Split('=');
            if (pair.Length != 2 || !seen.Add(pair[0])) return false;
            if (!int.TryParse(pair[1], NumberStyles.None, CultureInfo.InvariantCulture, out var number))
                return false;
            switch (pair[0])
            {
                case "m": memoryKiB = number; break;
                case "t": iterations = number; break;
                case "p": parallelism = number; break;
                default: return false;
            }
        }
        return seen.Count == 3 && memoryKiB is >= 8192 and <= 131072 &&
            iterations is >= 1 and <= 10 && parallelism is >= 1 and <= 4;
    }

    private static string EncodeBase64(byte[] value) => Convert.ToBase64String(value).TrimEnd('=');

    private static bool TryDecodeBase64(string value, int minBytes, int maxBytes, out byte[] bytes)
    {
        bytes = [];
        if (value.Length == 0 || value.Length > 128) return false;
        try
        {
            var padded = value.Replace('-', '+').Replace('_', '/');
            padded = padded.PadRight(padded.Length + (4 - padded.Length % 4) % 4, '=');
            bytes = Convert.FromBase64String(padded);
            return bytes.Length >= minBytes && bytes.Length <= maxBytes;
        }
        catch (FormatException)
        {
            return false;
        }
    }
}