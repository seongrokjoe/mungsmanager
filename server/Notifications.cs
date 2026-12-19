using System.Net;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Mungs;

public record PushKeys(string P256dh, string Auth);
public record PushSubscription(string Endpoint, PushKeys Keys);
internal record Device(string Role, string Name, PushSubscription Subscription);
internal record InboxData(NotificationSettings Settings, List<Notice> Items, List<Device> Devices, StockWatch? Watch);
public record PushResult(int Sent, int Failed);

internal sealed class NotificationStore
{
    private readonly object gate = new();
    private readonly string path;
    private readonly TimeProvider clock;
    private readonly IPushSender sender;
    private InboxData state;

    public NotificationStore(NotificationFiles files, TimeProvider clock, IPushSender sender)
    {
        this.clock = clock;
        this.sender = sender;
        path = Path.Combine(files.Directory, "inbox.json");
        state = File.Exists(path)
            ? JsonSerializer.Deserialize<InboxData>(File.ReadAllBytes(path), Domain.Input) ?? throw new JsonException()
            : new(NotificationSettings.Defaults, [], [], null);
        state.Settings.Validate();
    }

    // 읽음·구독·규칙과 발송 대기 상태를 같은 파일로 교체한다. 실패하면 기존 상태를 유지한다.
    private void Save(InboxData next)
    {
        var temp = path + ".tmp";
        File.WriteAllBytes(temp, JsonSerializer.SerializeToUtf8Bytes(next, Domain.Input));
        File.Move(temp, path, true);
        state = next;
    }

    public NotificationSettings Settings { get { lock (gate) return state.Settings; } }

    public NotificationSettings Update(NotificationSettings settings)
    {
        settings.Validate();
        lock (gate)
        {
            var watch = state.Watch;
            if (!settings.StockForecast.Enabled && watch != null)
                watch = watch with { Days = 0, Pending = [], Since = null };
            Save(state with { Settings = settings, Watch = watch });
            return settings;
        }
    }

    private void Clean()
    {
        var cutoff = clock.GetUtcNow().AddDays(-60);
        if (state.Items.Any(n => n.CreatedAt <= cutoff))
            Save(state with { Items = state.Items.Where(n => n.CreatedAt > cutoff).ToList() });
    }

    public object List(string role, int limit)
    {
        if (limit is < 1 or > 500) throw new ArgumentException("조회 건수는 1~500 사이로 입력해 주세요.");
        lock (gate)
        {
            Clean();
            var notices = state.Items.Where(n => n.Roles.Contains(role));
            return new
            {
                items = notices.Take(limit).Select(n => new
                {
                    n.Message.Id, n.Kind, n.Message.Title, n.Message.Body, n.Message.Screen, n.Message.RelatedId,
                    n.CreatedAt, read = n.ReadBy.Contains(role)
                }).ToArray(),
                unread = notices.Count(n => !n.ReadBy.Contains(role))
            };
        }
    }

    public void Read(string role, string[]? ids, bool all)
    {
        if (!all && (ids == null || ids.Length == 0 || ids.Any(string.IsNullOrWhiteSpace)))
            throw new ArgumentException("읽은 알림을 선택해 주세요.");
        var selected = ids?.ToHashSet();
        lock (gate)
        {
            var items = state.Items.Select(n => n.Roles.Contains(role) && !n.ReadBy.Contains(role) &&
                (all || selected!.Contains(n.Message.Id)) ? n with { ReadBy = [.. n.ReadBy, role] } : n).ToList();
            if (!items.SequenceEqual(state.Items)) Save(state with { Items = items });
        }
    }

    public List<Notice> Generate(Workshop workshop)
    {
        lock (gate)
        {
            Clean();
            var now = clock.GetUtcNow().ToOffset(TimeSpan.FromHours(9));
            var (added, watch) = Domain.Notifications(workshop, now, state.Settings, state.Items, state.Watch);
            if (added.Count > 0 || watch != state.Watch)
                Save(state with { Items = [.. added.AsEnumerable().Reverse(), .. state.Items], Watch = watch });
            return added;
        }
    }

    public void Subscribe(string role, PushSubscription subscription, string device)
    {
        WebPush.Validate(subscription);
        device = device.Trim();
        if (device.Length is < 1 or > 40) throw new ArgumentException("기기 이름은 1~40자로 입력해 주세요.");
        lock (gate)
        {
            var devices = state.Devices.Where(d => d.Subscription.Endpoint != subscription.Endpoint).ToList();
            devices.Add(new(role, device, subscription));
            Save(state with { Devices = devices });
        }
    }

    public void Unsubscribe(string role, string endpoint)
    {
        WebPush.Endpoint(endpoint);
        lock (gate)
        {
            var devices = state.Devices.Where(d => d.Role != role || d.Subscription.Endpoint != endpoint).ToList();
            if (devices.Count != state.Devices.Count) Save(state with { Devices = devices });
        }
    }

    public async Task<PushResult> Deliver(string[] roles, PushMessage message, Func<bool> active, CancellationToken token)
    {
        Device[] devices;
        lock (gate) devices = state.Devices.Where(d => roles.Contains(d.Role)).ToArray();
        int sent = 0, failed = 0;
        foreach (var device in devices)
        {
            token.ThrowIfCancellationRequested();
            if (!active()) break;
            lock (gate) if (!state.Devices.Contains(device)) continue;
            try
            {
                var status = await sender.Send(device.Subscription, message, token);
                if (status is HttpStatusCode.Gone or HttpStatusCode.NotFound)
                {
                    lock (gate)
                    {
                        var keep = state.Devices.Where(d => !ReferenceEquals(d, device)).ToList();
                        if (keep.Count != state.Devices.Count) Save(state with { Devices = keep });
                    }
                }
                if ((int)status is >= 200 and < 300) sent++;
                else failed++;
            }
            catch (Exception) when (!token.IsCancellationRequested)
            {
                // 구독 주소·키가 들어갈 수 있는 예외 정보는 기록하지 않는다.
                failed++;
            }
        }
        return new(sent, failed);
    }
}

internal sealed class NotificationFiles
{
    public string Directory { get; }
    public NotificationFiles(IConfiguration config, IWebHostEnvironment host)
    {
        var root = Path.GetFullPath(config["MUNGS_DATA_DIR"] ?? "data", host.ContentRootPath);
        Directory = System.IO.Directory.CreateDirectory(Path.Combine(root, "notifications")).FullName;
    }
}

internal static class NotificationApi
{
    private record ReadInput(string[]? Ids = null, bool All = false);
    private record SubscribeInput(PushSubscription Subscription, string Device);
    private record UnsubscribeInput(string Endpoint);
    private static string Role(ClaimsPrincipal user) => user.FindFirstValue(ClaimTypes.Role)!;
    private static T Input<T>(JsonElement body) where T : class =>
        body.Deserialize<T>(Domain.Input) ?? throw new ArgumentException("알림 요청을 확인해 주세요.");

    public static void Add(WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton<NotificationFiles>();
        builder.Services.AddSingleton<VapidKeys>();
        builder.Services.TryAddSingleton<IPushSender, WebPush>();
        builder.Services.AddSingleton<NotificationStore>();
    }

    public static void Map(RouteGroupBuilder routes)
    {
        var api = routes.MapGroup("");
        api.AddEndpointFilter(async (context, next) =>
        {
            var request = context.HttpContext.Request;
            if (HttpMethods.IsPost(request.Method) && request.Headers.TryGetValue("X-Mungs-Role", out var expected)
                && Role(context.HttpContext.User) != expected.ToString())
                return Results.Conflict(new { message = "다른 창에서 계정이 변경됐어요." });
            return await next(context);
        });
        api.MapGet("/notifications", (ClaimsPrincipal user, NotificationStore store, int? limit) =>
            store.List(Role(user), limit ?? 50));
        api.MapPost("/notifications/read", (ClaimsPrincipal user, NotificationStore store, JsonElement body) =>
        {
            var request = Input<ReadInput>(body);
            store.Read(Role(user), request.Ids, request.All);
            return Results.Ok(new { ok = true });
        });
        var settings = api.MapGroup("/notifications/settings").RequireAuthorization(p => p.RequireRole("owner", "admin"));
        settings.MapGet("", (NotificationStore store) => store.Settings);
        settings.MapPost("", (NotificationStore store, JsonElement body) => store.Update(Input<NotificationSettings>(body)));
        api.MapGet("/push/key", (VapidKeys keys) => new { keys.PublicKey });
        api.MapPost("/push/subscribe", (ClaimsPrincipal user, NotificationStore store, JsonElement body) =>
        {
            var request = Input<SubscribeInput>(body);
            store.Subscribe(Role(user), request.Subscription, request.Device);
            return Results.Ok(new { ok = true });
        });
        api.MapPost("/push/unsubscribe", (ClaimsPrincipal user, NotificationStore store, JsonElement body) =>
        {
            store.Unsubscribe(Role(user), Input<UnsubscribeInput>(body).Endpoint);
            return Results.Ok(new { ok = true });
        });
        api.MapPost("/push/test", (ClaimsPrincipal user, NotificationStore store, WorkshopWorker worker, CancellationToken token) =>
        {
            var cycle = worker.ActiveGeneration ?? throw new ArgumentException("긴급 정지 중에는 알림을 보낼 수 없어요.");
            return store.Deliver([Role(user)], new(Guid.NewGuid().ToString("N"), "Mungs 시험 알림",
                "이 기기에서 알림을 받을 수 있어요.", "bookings", null), () => worker.ActiveGeneration == cycle, token);
        });
    }
}
