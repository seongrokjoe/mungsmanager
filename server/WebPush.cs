using System.Buffers.Binary;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;

namespace Mungs;

public interface IPushSender
{
    Task<HttpStatusCode> Send(PushSubscription subscription, PushMessage message, CancellationToken token);
}

internal sealed class VapidKeys : IDisposable
{
    private readonly ECDsa key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
    private readonly string subject;
    private readonly TimeProvider clock;
    public string PublicKey { get; }

    public VapidKeys(NotificationFiles files, IConfiguration config, TimeProvider clock)
    {
        this.clock = clock;
        subject = string.IsNullOrWhiteSpace(config["MUNGS_PUSH_SUBJECT"])
            ? "mailto:mungs@localhost" : config["MUNGS_PUSH_SUBJECT"]!;
        var path = Path.Combine(files.Directory, "vapid.pk8");
        if (File.Exists(path)) key.ImportPkcs8PrivateKey(File.ReadAllBytes(path), out _);
        else
        {
            var temp = path + ".tmp";
            File.WriteAllBytes(temp, key.ExportPkcs8PrivateKey());
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(temp, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            File.Move(temp, path);
        }
        PublicKey = WebEncoders.Base64UrlEncode(WebPush.Point(key.ExportParameters(false).Q));
    }

    public string Token(Uri endpoint)
    {
        var claims = new { aud = endpoint.GetLeftPart(UriPartial.Authority),
            exp = clock.GetUtcNow().AddHours(12).ToUnixTimeSeconds(), sub = subject };
        var header = WebEncoders.Base64UrlEncode("""{"typ":"JWT","alg":"ES256"}"""u8);
        var data = header + "." + WebEncoders.Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(claims));
        lock (key)
        {
            var signature = key.SignData(Encoding.ASCII.GetBytes(data), HashAlgorithmName.SHA256,
                DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
            return data + "." + WebEncoders.Base64UrlEncode(signature);
        }
    }

    public void Dispose() => key.Dispose();
}

internal sealed class WebPush(VapidKeys vapid) : IPushSender, IDisposable
{
    // 암호화하는 JSON에 한글을 UTF-8로 직접 담아 단일 레코드 크기를 지킨다.
    private static readonly JsonSerializerOptions PayloadJson = new(JsonSerializerDefaults.Web)
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    private readonly HttpClient client = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false, UseCookies = false, PooledConnectionLifetime = TimeSpan.FromMinutes(10)
    }) { Timeout = TimeSpan.FromSeconds(10) };

    public static Uri Endpoint(string endpoint)
    {
        if (endpoint.Length > 4096 || !Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) ||
            uri.Scheme != Uri.UriSchemeHttps || !uri.IsWellFormedOriginalString() ||
            uri.UserInfo != "" || uri.Fragment != "")
            throw new ArgumentException("HTTPS 푸시 구독 주소를 확인해 주세요.");
        return uri;
    }

    internal static byte[] Point(ECPoint q) => [4, .. q.X!, .. q.Y!];

    private static (byte[] Public, byte[] Auth) Decode(PushKeys keys)
    {
        try
        {
            var raw = WebEncoders.Base64UrlDecode(keys.P256dh);
            var auth = WebEncoders.Base64UrlDecode(keys.Auth);
            if (raw is not [4, ..] || raw.Length != 65 || auth.Length != 16) throw new FormatException();
            return (raw, auth);
        }
        catch (FormatException) { throw new ArgumentException("푸시 구독 키를 확인해 주세요."); }
    }

    private static ECDiffieHellman ClientKey(byte[] raw) => ECDiffieHellman.Create(new ECParameters
    {
        Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = raw[1..33], Y = raw[33..] }
    });

    public static void Validate(PushSubscription subscription)
    {
        Endpoint(subscription.Endpoint);
        var (raw, _) = Decode(subscription.Keys);
        try { using var key = ClientKey(raw); }
        catch (CryptographicException) { throw new ArgumentException("푸시 구독 공개 키를 확인해 주세요."); }
    }

    // RFC 8291 §3과 RFC 8188의 단일 aes128gcm 레코드. 매번 새 ECDH 키와 salt를 쓴다.
    internal static byte[] Encrypt(PushKeys keys, PushMessage message)
    {
        var (receiver, auth) = Decode(keys);
        using var peer = ClientKey(receiver);
        using var sender = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var ephemeral = Point(sender.ExportParameters(false).Q);
        var secret = sender.DeriveRawSecretAgreement(peer.PublicKey);
        byte[] info = [.. "WebPush: info\0"u8, .. receiver, .. ephemeral];
        var ikm = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 32, auth, info);
        var salt = RandomNumberGenerator.GetBytes(16);
        var key = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 16, salt, "Content-Encoding: aes128gcm\0"u8.ToArray());
        var nonce = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 12, salt, "Content-Encoding: nonce\0"u8.ToArray());
        byte[] plain = [.. JsonSerializer.SerializeToUtf8Bytes(message, PayloadJson), 2];
        const int header = 86, tag = 16;
        var result = new byte[header + plain.Length + tag];
        if (result.Length > 4096) throw new ArgumentException("푸시 알림 내용이 너무 길어요.");
        salt.CopyTo(result, 0);
        BinaryPrimitives.WriteUInt32BigEndian(result.AsSpan(16), 4096);
        result[20] = (byte)ephemeral.Length;
        ephemeral.CopyTo(result, 21);
        using var cipher = new AesGcm(key, tag);
        cipher.Encrypt(nonce, plain, result.AsSpan(header, plain.Length), result.AsSpan(header + plain.Length));
        return result;
    }

    public async Task<HttpStatusCode> Send(PushSubscription subscription, PushMessage message, CancellationToken token)
    {
        var uri = Endpoint(subscription.Endpoint);
        // 등록 API가 임의의 사내 서비스로 요청을 전달하지 않도록 실제 발송 목적지를 제한한다.
        var host = uri.IdnHost;
        if (!uri.IsDefaultPort || !(host is "fcm.googleapis.com" or "updates.push.services.mozilla.com" or
            "web.push.apple.com" || host.EndsWith(".push.apple.com", StringComparison.Ordinal) ||
            host.EndsWith(".notify.windows.com", StringComparison.Ordinal)))
            return HttpStatusCode.BadRequest;

        using var request = BuildRequest(uri, subscription.Keys, message);
        using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
        return response.StatusCode;
    }

    internal HttpRequestMessage BuildRequest(Uri uri, PushKeys keys, PushMessage message)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, uri);
        request.Content = new ByteArrayContent(Encrypt(keys, message));
        request.Content.Headers.ContentEncoding.Add("aes128gcm");
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        request.Headers.Add("TTL", "43200");
        request.Headers.Authorization = new AuthenticationHeaderValue("vapid", $"t={vapid.Token(uri)}, k={vapid.PublicKey}");
        return request;
    }

    public void Dispose() => client.Dispose();
}
