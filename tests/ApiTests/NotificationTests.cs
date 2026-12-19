using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string Notices = "/api/notifications";
    private const string Rules = Notices + "/settings";
    private const string Push = "/api/push/";
    private record Item(string Id, string Kind, string Body, bool Read);
    private record Inbox(Item[] Items, int Unread);
    private sealed class MockPush : IPushSender
    {
        public readonly ConcurrentQueue<(string Endpoint, PushMessage Message)> Calls = new();
        public Task<HttpStatusCode> Send(PushSubscription subscription, PushMessage message, CancellationToken token)
        {
            Calls.Enqueue((subscription.Endpoint, message));
            return Task.FromResult(subscription.Endpoint.Split('/').Last() switch
            {
                "gone" => Gone, "missing" => NotFound, "retry" => ServiceUnavailable, _ => Created
            });
        }
    }

    private static PushSubscription Subscription(string name)
    {
        using var key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var point = key.ExportParameters(false).Q;
        return new("https://push.example.invalid/" + name, new(
            WebEncoders.Base64UrlEncode(new byte[] { 4 }.Concat(point.X!).Concat(point.Y!).ToArray()),
            WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16))));
    }

    private static async Task<Inbox> AwaitNotices(HttpClient client, int count)
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(9));
        while (true)
        {
            var inbox = await client.GetFromJsonAsync<Inbox>(Notices, deadline.Token);
            if (inbox!.Items.Length >= count) return inbox;
            await Task.Delay(50, deadline.Token);
        }
    }

    [Fact]
    public async Task NotificationSettingsValidateRolesTimeAndRangesWithoutRevision()
    {
        var clock = new TestClock();
        Restart(clock);
        using var admin = await SignedIn("admin");
        using var staff = await SignedIn("staff");
        using var anonymous = host.CreateClient();
        await Check(await anonymous.GetAsync(Notices), Unauthorized);
        await Check(await anonymous.GetAsync(Push + "key"), Unauthorized);
        await Check(await staff.GetAsync(Rules), Forbidden);
        var initial = (await admin.GetFromJsonAsync<NotificationSettings>(Rules))!;
        Assert.Equal("22:00", initial.ClassCheck.Time);
        Assert.Equal(5, initial.StockForecast.Days);
        Assert.Equal(3, initial.ProductionPrep.DaysBefore);
        await Check(await staff.PostAsJsonAsync(Rules, initial), Forbidden);
        foreach (var invalid in new object[] {
            new { }, initial with { ClassCheck = initial.ClassCheck with { Time = "24:00" } },
            initial with { ClassCheck = initial.ClassCheck with { Time = "8:00" } },
            initial with { ClassCheck = initial.ClassCheck with { Roles = [] } },
            initial with { ClassCheck = initial.ClassCheck with { Roles = ["other"] } },
            initial with { StockForecast = initial.StockForecast with { Days = 15 } },
            initial with { ProductionPrep = initial.ProductionPrep with { DaysBefore = 0 } }
        }) await Check(await admin.PostAsJsonAsync(Rules, invalid), BadRequest);
        var changed = initial with { ClassCheck = new(true, "06:30", ["admin", "staff"]) };
        await Check(await admin.PostAsJsonAsync(Rules, changed), OK);
        clock.Minutes = 1;
        var inbox = await AwaitNotices(staff, 1);
        Assert.Equal("classCheck", Assert.Single(inbox.Items).Kind);
        Assert.DoesNotContain("원", inbox.Items[0].Body);
        Assert.Equal(1, (await Read(admin)).Revision);
    }

    [Fact]
    public async Task NotificationWritesCheckOriginJsonAndRoleBeforeChangingReadState()
    {
        var clock = new TestClock { Minutes = 91 };
        Restart(clock);
        using var owner = await SignedIn();
        var inbox = await AwaitNotices(owner, 1);
        const string read = Notices + "/read";
        using var crossSite = new HttpRequestMessage(HttpMethod.Post, read) { Content = JsonContent.Create(new { all = true }) };
        crossSite.Headers.Add("Origin", "https://other.example.invalid");
        await Check(await owner.SendAsync(crossSite), Forbidden);
        await Check(await owner.PostAsync(read, new StringContent("{}")), BadRequest);
        owner.DefaultRequestHeaders.Add("X-Mungs-Role", "staff");
        await Check(await owner.PostAsJsonAsync(read, new { all = true }), Conflict);
        Assert.Equal(inbox.Unread, (await owner.GetFromJsonAsync<Inbox>(Notices))!.Unread);
        Assert.Equal(1, (await Read(owner)).Revision);
    }

    [Fact]
    public async Task NotificationsRespectPauseCatchupPerRoleReadRetentionAndRestart()
    {
        var clock = new TestClock();
        Restart(clock);
        using var admin = await SignedIn("admin");
        using var owner = await SignedIn();
        using var staff = await SignedIn("staff");
        await Check(await admin.PostAsJsonAsync(WorkerUrl, new { paused = true }), OK);
        clock.Minutes = 120;
        await AwaitState(admin, s => s.Heartbeat == clock.GetUtcNow());
        Assert.Empty((await owner.GetFromJsonAsync<Inbox>(Notices))!.Items);
        await Check(await owner.PostAsJsonAsync(Push + "test", new { }), BadRequest);
        await Check(await admin.PostAsJsonAsync(WorkerUrl, new { paused = false }), OK);
        var morning = Assert.Single((await AwaitNotices(owner, 1)).Items);
        Assert.Equal("stockForecast", morning.Kind);
        Assert.Empty((await admin.GetFromJsonAsync<Inbox>(Notices))!.Items);
        await Check(await staff.PostAsJsonAsync(Notices + "/read", new { ids = new[] { morning.Id } }), OK);
        Assert.True(Assert.Single((await staff.GetFromJsonAsync<Inbox>(Notices))!.Items).Read);
        Assert.Equal(1, (await owner.GetFromJsonAsync<Inbox>(Notices))!.Unread);
        await Check(await owner.PostAsJsonAsync(Notices + "/read", new { }), BadRequest);
        clock.Minutes = 931;
        using var late = await SignedIn();
        await AwaitNotices(late, 2);
        var evening = await late.GetFromJsonAsync<Inbox>(Notices + "?limit=1");
        Assert.Equal(2, evening!.Unread);
        Assert.Equal("classCheck", Assert.Single(evening.Items).Kind);
        await Check(await late.PostAsJsonAsync(Notices + "/read", new { all = true }), OK);
        Assert.Equal(0, (await late.GetFromJsonAsync<Inbox>(Notices))!.Unread);
        Restart(clock);
        using var after = await SignedIn();
        await AwaitState(after, s => s.Heartbeat == clock.GetUtcNow());
        var saved = (await after.GetFromJsonAsync<Inbox>(Notices))!;
        Assert.Equal(2, saved.Items.Length);
        Assert.All(saved.Items, i => Assert.True(i.Read));
        Assert.Equal(1, (await Read(after)).Revision);
        clock.Minutes += 60 * 1440;
        using var expired = await SignedIn();
        Assert.Empty((await expired.GetFromJsonAsync<Inbox>(Notices))!.Items);
    }

    [Fact]
    public async Task PushUsesCurrentRoleAndDeletesOnlyExpiredSubscriptions()
    {
        var clock = new TestClock();
        Restart(clock);
        using var owner = await SignedIn();
        using var staff = await SignedIn("staff");
        var mock = Assert.IsType<MockPush>(host.Services.GetRequiredService<IPushSender>());
        var sub = Subscription("current");
        Task<HttpResponseMessage> Register(HttpClient client, PushSubscription subscription, string device = "가상 기기") =>
            client.PostAsJsonAsync(Push + "subscribe", new { subscription, device });
        await Check(await Register(owner, sub with { Endpoint = "http://push.example.invalid" }), BadRequest);
        await Check(await Register(owner, sub with { Keys = new("invalid", "invalid") }), BadRequest);
        await Check(await Register(owner, sub, "  "), BadRequest);
        await Check(await Register(owner, sub, new string('a', 41)), BadRequest);
        await Check(await Register(owner, sub), OK);
        await Check(await Register(staff, sub), OK);
        foreach (var name in new[] { "missing", "gone", "retry", "ok" })
            await Check(await Register(owner, Subscription(name)), OK);
        async Task<PushResult> Test(HttpClient client) =>
            (await (await client.PostAsJsonAsync(Push + "test", new { })).Content.ReadFromJsonAsync<PushResult>())!;
        Assert.Equal(new PushResult(1, 3), await Test(owner));
        Assert.Equal(new PushResult(1, 1), await Test(owner));
        Assert.Equal(new PushResult(1, 0), await Test(staff));
        Assert.Equal(7, mock.Calls.Count);
        await Check(await owner.PostAsJsonAsync(Push + "unsubscribe", new { sub.Endpoint }), OK);
        clock.Minutes = 91;
        await AwaitNotices(owner, 1);
        await AwaitState(owner, _ => mock.Calls.Count >= 10);
        Assert.Equal(3, mock.Calls.Count(c => c.Message.Screen == "stock"));
        await Check(await staff.PostAsJsonAsync(Push + "unsubscribe", new { sub.Endpoint }), OK);
        Assert.Equal(new PushResult(0, 0), await Test(staff));
        Assert.Equal(1, (await Read(owner)).Revision);
    }

    private sealed class BodyPresent : Microsoft.AspNetCore.Http.Features.IHttpRequestBodyDetectionFeature
    {
        public bool CanHaveBody => true;
    }

    [Fact]
    public async Task TailnetRequiresConfiguredHostLoopbackHttpsOriginAndPin()
    {
        const string name = "workshop.test.ts.net";
        using var app = host.WithWebHostBuilder(builder => builder.ConfigureAppConfiguration((_, config) =>
            config.AddInMemoryCollection(new Dictionary<string, string?> { ["MUNGS_TAILNET_HOST"] = name })));
        async Task<int> Send(string path, string? origin = null, string ip = "127.0.0.1", string hostname = name)
        {
            var response = await app.Server.SendAsync(ctx =>
            {
                ctx.Connection.RemoteIpAddress = IPAddress.Parse(ip);
                ctx.Request.Host = new HostString(hostname);
                ctx.Request.Path = path;
                ctx.Request.Method = origin == null ? "GET" : "POST";
                if (origin == null) return;
                ctx.Request.Headers.Origin = origin;
                ctx.Request.ContentType = "application/json";
                var bytes = Encoding.UTF8.GetBytes("""{"role":"owner","pin":"1111"}""");
                ctx.Request.ContentLength = bytes.Length;
                ctx.Request.Body = new MemoryStream(bytes);
                ctx.Features.Set<Microsoft.AspNetCore.Http.Features.IHttpRequestBodyDetectionFeature>(new BodyPresent());
            });
            return response.Response.StatusCode;
        }
        Assert.Equal(200, await Send("/api/health", ip: "::1"));
        Assert.Equal(403, await Send("/api/health", ip: "192.168.1.10"));
        Assert.Equal(403, await Send("/api/health", hostname: "other.test.ts.net"));
        Assert.Equal(403, await Send("/phone"));
        Assert.Equal(403, await Send("/phone/qr/0"));
        Assert.Equal(401, await Send("/api/state"));
        Assert.Equal(403, await Send("/api/login", "https://other.test.ts.net"));
        Assert.Equal(403, await Send("/api/login", "http://" + name));
        Assert.Equal(200, await Send("/api/login", "https://" + name));
    }
}
