using System.Text.Json;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Mungs;

public static class IntegrationSetup
{
    public static void AddIntegrations(WebApplicationBuilder builder)
    {
        foreach (var key in new[] { "MUNGS_COMMERCE_MODE", "MUNGS_CALENDAR_MODE" })
        {
            var mode = builder.Configuration[key] ?? "mock";
            if (!mode.Equals("mock", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException($"{key} 설정 오류입니다. 실제 연동 어댑터와 자격 증명이 없어 mock 모드만 지원합니다.");
        }
        builder.Services.TryAddSingleton<ICommerceClient, MockCommerceClient>();
        builder.Services.TryAddSingleton<ICalendarClient, MockCalendarClient>();
        builder.Services.AddSingleton<IntegrationSync>();
    }
}

public record CallLimit(int Capacity, decimal RefillPerSecond, decimal Remaining, bool Throttled);
public record SyncStatus(string Mode, DateTimeOffset? LastSyncAt, DateTimeOffset? Cursor, string? LastError,
    int Failures, DateTimeOffset? RetryAt, CallLimit RateLimit);

internal sealed class SyncChannel(TimeProvider clock, int capacity, decimal refill)
{
    private readonly object gate = new();
    private DateTimeOffset updated = clock.GetUtcNow();
    private decimal tokens = capacity;
    private DateTimeOffset? completed, retry;
    private string? error;
    private int failures;
    private bool limited;

    private void Refill()
    {
        var now = clock.GetUtcNow();
        if (now <= updated) return;
        tokens = Math.Min(capacity, tokens + (now - updated).Ticks * refill / TimeSpan.TicksPerSecond);
        updated = now;
    }

    public bool Take()
    {
        lock (gate)
        {
            Refill();
            if (tokens < 1) { limited = true; return false; }
            tokens--;
            limited = false;
            return true;
        }
    }

    public SyncStatus Snapshot(DateTimeOffset? cursor)
    {
        lock (gate)
        {
            Refill();
            return new("mock", completed, cursor, error,
                failures, retry, new(capacity, refill, tokens, limited && tokens < 1));
        }
    }

    public async Task Run(Func<Task<bool>> sync, ILogger logger, string name, CancellationToken stop)
    {
        if (retry > clock.GetUtcNow()) return;
        try
        {
            if (!await sync()) return;
            lock (gate)
            {
                completed = clock.GetUtcNow().ToOffset(TimeSpan.FromHours(9));
                retry = null;
                error = null;
                failures = 0;
            }
        }
        catch (Exception ex) when (!stop.IsCancellationRequested)
        {
            lock (gate)
            {
                failures++;
                // 어댑터의 원문 예외에는 주문 정보 등이 포함될 수 있다.
                error = ex switch
                {
                    IOException => "연동 데이터 읽기 또는 저장에 실패했어요.",
                    ArgumentException => "주문 상태와 수량, 완제품 재고를 확인해 주세요.",
                    InvalidOperationException => "동기화 도중 데이터가 바뀌어 다시 확인할게요.",
                    _ => "연동 처리 중 오류가 발생했어요."
                };
                var seconds = Math.Min(300, 1 << Math.Min(9, failures - 1));
                retry = clock.GetUtcNow().AddSeconds(seconds).ToOffset(TimeSpan.FromHours(9));
            }
            logger.LogWarning("연동 실패 {Name} {Type} · 재시도 {Retry}", name, ex.GetType().Name, retry);
        }
    }
}

public sealed class IntegrationSync
{
    private readonly IServiceScopeFactory scopes;
    private readonly ICommerceClient commerce;
    private readonly ICalendarClient calendar;
    private readonly ILogger<IntegrationSync> log;
    private readonly SyncChannel orders, events;
    private readonly TimeSpan overlap;
    private readonly int pageSize;
    private readonly bool readOnly;
    private readonly List<CommerceOrder> buffer = [];
    private string? page;
    private bool restored;

    public IntegrationSync(IServiceScopeFactory scopes, ICommerceClient commerce, ICalendarClient calendar,
        ILogger<IntegrationSync> log, TimeProvider clock, IConfiguration config)
    {
        this.scopes = scopes;
        this.commerce = commerce;
        this.calendar = calendar;
        this.log = log;
        readOnly = config.GetValue("Commerce:ReadOnly", true);
        var settings = config.GetSection("Integrations");
        var capacity = Math.Clamp(settings.GetValue("Capacity", 60), 1, 10000);
        var refill = Math.Clamp(settings.GetValue("RefillPerSecond", 2m), 0.001m, 10000m);
        orders = new(clock, capacity, refill);
        events = new(clock, capacity, refill);
        overlap = TimeSpan.FromSeconds(Math.Clamp(settings.GetValue("OverlapSeconds", 300), 1, 86400));
        pageSize = Math.Clamp(settings.GetValue("PageSize", 50), 1, 1000);
    }

    public object Status(Workshop w) => new
    {
        commerce = orders.Snapshot(w.CommerceCursor),
        calendar = events.Snapshot(w.CalendarCursor),
        pending = w.PendingCommerce.Count
    };

    // WorkshopWorker가 긴급 정지와 직렬화한다. 채널마다 호출 예산과 실패 대기 시간을 분리한다.
    public async Task Run(CancellationToken stop)
    {
        if (!restored)
        {
            await using var scope = scopes.CreateAsyncScope();
            var (_, w) = await scope.ServiceProvider.GetRequiredService<Store>().Read(stop);
            if (commerce is MockCommerceClient mock) mock.Restore(w);
            if (calendar is MockCalendarClient cal)
                foreach (var link in w.CalendarLinks) await cal.Upsert(link.Event, link.ExternalId, stop);
            restored = true;
        }

        await orders.Run(() => Sync("commerce", Commerce, stop), log, "commerce", stop);
        await events.Run(() => Sync("calendar", Calendar, stop), log, "calendar", stop);
    }

    private async Task<bool> Sync(string kind, Func<Workshop, CancellationToken, Task<(Workshop Next, bool Complete)>> apply,
        CancellationToken stop)
    {
        await using var scope = scopes.CreateAsyncScope();
        var store = scope.ServiceProvider.GetRequiredService<Store>();
        var (revision, current) = await store.Read(stop);
        var (next, complete) = await apply(current, stop);
        stop.ThrowIfCancellationRequested();
        if (!ReferenceEquals(next, current))
            await store.Change(revision, Guid.NewGuid().ToString("N"), "시스템", "integrations/" + kind,
                JsonSerializer.SerializeToElement(new { kind }), _ => next);
        return complete;
    }

    private async Task<(Workshop, bool)> Commerce(Workshop w, CancellationToken stop)
    {
        try
        {
            // 저장된 명령만 전달한다. 저장 경합이나 중단 후에도 같은 명령 ID로 재시도한다.
            foreach (var command in w.PendingCommerce)
            {
                if (readOnly) break;
                if (!orders.Take()) return (w, false);
                var o = command.Order;
                if (o.Status == "발주확인") await commerce.Confirm(command.Id, o.Id, o.ChangedAt, stop);
                else await commerce.Invoice(command.Id, o.Id, o.Carrier!, o.TrackingNumber!, o.ChangedAt, stop);
                w = w with { PendingCommerce = [..w.PendingCommerce.Skip(1)] };
            }

            // 호출 예산이 소진되면 다음 주기에 같은 페이지부터 계속한다.
            // 마지막 페이지까지 받은 뒤에만 변경들과 커서를 한 트랜잭션으로 저장한다.
            do
            {
                if (!orders.Take()) return (w, false);
                var result = await commerce.Changes(w.CommerceCursor - overlap, page, pageSize, stop);
                buffer.AddRange(result.Changes);
                if (result.NextPage != null && result.NextPage == page)
                    throw new InvalidDataException("주문 페이지가 진행되지 않아요.");
                page = result.NextPage;
            } while (page != null);
            var updated = Domain.ImportOrders(w, buffer);
            buffer.Clear();
            return (updated, true);
        }
        catch
        {
            page = null;
            buffer.Clear();
            throw;
        }
    }

    private async Task<(Workshop, bool)> Calendar(Workshop w, CancellationToken stop)
    {
        var links = w.CalendarLinks.ToDictionary(l => (l.Event.Kind, l.Event.Id));
        foreach (var item in MockSetup.Calendar(w))
        {
            var key = (item.Kind, item.Id);
            var old = links.GetValueOrDefault(key);
            if (old?.Event == item) continue;
            if (!events.Take()) return (w, false);
            var externalId = await calendar.Upsert(item, old?.ExternalId, stop);
            links[key] = new(externalId, item);
            w = w with { CalendarLinks = [..links.Values] };
        }
        if (!events.Take()) return (w, false);
        var changes = await calendar.ExternalChanges(w.CalendarCursor - overlap, stop);
        return (Domain.ImportCalendar(w, changes), true);
    }
}
