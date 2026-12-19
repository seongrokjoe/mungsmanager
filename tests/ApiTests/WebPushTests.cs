using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using Mungs;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    [Fact]
    public async Task WebPushRequestIsDecryptableAndSignedByPersistentPublicKey()
    {
        var clock = new TestClock();
        Restart(clock);
        using var client = await SignedIn();
        var keyResponse = await client.GetFromJsonAsync<JsonElement>(Push + "key");
        Assert.Single(keyResponse.EnumerateObject());
        var publicKey = keyResponse.GetProperty("publicKey").GetString()!;
        var vapid = host.Services.GetRequiredService<VapidKeys>();
        using var sender = new WebPush(vapid);
        using var receiver = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var q = receiver.ExportParameters(false).Q;
        byte[] receiverPoint = [4, .. q.X!, .. q.Y!];
        var auth = RandomNumberGenerator.GetBytes(16);
        var keys = new PushKeys(WebEncoders.Base64UrlEncode(receiverPoint), WebEncoders.Base64UrlEncode(auth));
        var message = new PushMessage("test", "알림", "가상 재료", "stock", null);
        using var request = sender.BuildRequest(new Uri("https://push.example.invalid/sub"), keys, message);
        Assert.Equal("43200", Assert.Single(request.Headers.GetValues("TTL")));
        Assert.Equal("aes128gcm", Assert.Single(request.Content!.Headers.ContentEncoding));

        var authorization = request.Headers.Authorization!;
        Assert.Equal("vapid", authorization.Scheme);
        Assert.EndsWith(", k=" + publicKey, authorization.Parameter);
        var jwt = authorization.Parameter![2..].Split(',')[0].Split('.');
        var claims = JsonSerializer.Deserialize<JsonElement>(WebEncoders.Base64UrlDecode(jwt[1]));
        Assert.Equal("https://push.example.invalid", claims.GetProperty("aud").GetString());
        Assert.Equal("mailto:mungs@localhost", claims.GetProperty("sub").GetString());
        Assert.Equal(clock.GetUtcNow().AddHours(12).ToUnixTimeSeconds(), claims.GetProperty("exp").GetInt64());
        static ECParameters Public(byte[] point) => new()
        {
            Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = point[1..33], Y = point[33..65] }
        };
        using var verifier = ECDsa.Create(Public(WebEncoders.Base64UrlDecode(publicKey)));
        Assert.True(verifier.VerifyData(Encoding.ASCII.GetBytes(jwt[0] + "." + jwt[1]),
            WebEncoders.Base64UrlDecode(jwt[2]), HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation));

        var record = await request.Content.ReadAsByteArrayAsync();
        Assert.Equal(new byte[] { 0, 0, 16, 0, 65, 4 }, record[16..22]);
        var serverPoint = record[21..86];
        using var peer = ECDiffieHellman.Create(Public(serverPoint));
        var shared = receiver.DeriveRawSecretAgreement(peer.PublicKey);
        // 수신자 쪽에서 RFC 8291의 1블록 HKDF 확장을 HMAC으로 별도 계산한다.
        var prk = HMACSHA256.HashData(auth, shared);
        byte[] info = [.. "WebPush: info\0"u8, .. receiverPoint, .. serverPoint, 1];
        var ikm = HMACSHA256.HashData(prk, info);
        var contentPrk = HMACSHA256.HashData(record[..16], ikm);
        var cek = HMACSHA256.HashData(contentPrk, "Content-Encoding: aes128gcm\0\u0001"u8)[..16];
        var nonce = HMACSHA256.HashData(contentPrk, "Content-Encoding: nonce\0\u0001"u8)[..12];
        using var cipher = new AesGcm(cek, 16);
        var plain = new byte[record.Length - 86 - 16];
        cipher.Decrypt(nonce, record[86..^16], record[^16..], plain);
        Assert.Equal(2, plain[^1]);
        Assert.Equal(message, JsonSerializer.Deserialize<PushMessage>(plain[..^1], JsonSerializerOptions.Web));

        Restart(clock);
        using var again = await SignedIn();
        var after = await again.GetFromJsonAsync<JsonElement>(Push + "key");
        Assert.Equal(publicKey, after.GetProperty("publicKey").GetString());
    }
}
