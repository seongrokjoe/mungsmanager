using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string Integrations = "/api/integrations";
    private const string OrderPath = "/api/commerce/orders/M-003/";
    private record SyncView(SyncStatus Commerce, SyncStatus Calendar, int Pending);

    private sealed class SyncClock : TimeProvider
    {
        public int Seconds;
        public override DateTimeOffset GetUtcNow() =>
            new DateTimeOffset(Seed.Today.ToDateTime(new TimeOnly(10, 0)), TimeSpan.FromHours(9)).AddSeconds(Seconds);
    }

    private static SyncView View(IntegrationSync sync, Workshop w) =>
        JsonSerializer.SerializeToElement(sync.Status(w)).Deserialize<SyncView>(JsonSerializerOptions.Web)!;

    private async Task<(int Revision, Workshop Workshop)> Stored()
    {
        using var scope = host.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<Store>().Read();
    }

    private IntegrationSync Runner(ICommerceClient client, TimeProvider clock, int capacity = 60, int pageSize = 50)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Commerce:ReadOnly"] = "false",
            ["Integrations:Capacity"] = capacity.ToString(), ["Integrations:RefillPerSecond"] = "1",
            ["Integrations:PageSize"] = pageSize.ToString(), ["Integrations:OverlapSeconds"] = "60"
        }).Build();
        return new IntegrationSync(host.Services.GetRequiredService<IServiceScopeFactory>(), client,
            new MockCalendarClient(), NullLogger<IntegrationSync>.Instance, clock, config);
    }

    private sealed class Probe : ICommerceClient
    {
        public MockCommerceClient Mock { get; } = new();
        public List<(DateTimeOffset? From, string? Page)> Requests { get; } = [];
        public int Failures;
        public bool LoseInvoiceResponse;
        public List<string> InvoiceCommands { get; } = [];
        public Task<OrderPage> Changes(DateTimeOffset? from, string? page, int size, CancellationToken stop)
        {
            Requests.Add((from, page));
            if (page != null && Failures > 0)
            {
                Failures--;
                throw new IOException("테스트용 내부 오류 세부 정보");
            }
            return Mock.Changes(from, page, size, stop);
        }
        public Task<CommerceOrder> Detail(string id, CancellationToken stop) => Mock.Detail(id, stop);
        public Task<string?> ClaimStatus(string id, CancellationToken stop) => Mock.ClaimStatus(id, stop);
        public Task Confirm(string commandId, string id, DateTimeOffset at, CancellationToken stop) =>
            Mock.Confirm(commandId, id, at, stop);
        public async Task Invoice(string commandId, string id, string carrier, string number, DateTimeOffset at, CancellationToken stop)
        {
            InvoiceCommands.Add(commandId);
            await Mock.Invoice(commandId, id, carrier, number, at, stop);
            if (!LoseInvoiceResponse) return;
            LoseInvoiceResponse = false;
            throw new IOException("가상 송장 등록 이후 응답 유실");
        }
    }

    [Fact]
    public async Task OverlapRecoversLateChangesOnAnotherOrderAndCursorSurvivesRestart()
    {
        var clock = new SyncClock();
        var probe = new Probe();
        var engine = Runner(probe, clock, pageSize: 2);
        var at = clock.GetUtcNow();
        var a = await probe.Detail("M-003", default);
        probe.Mock.Publish(a with { Quantity = 7, ChangedAt = at });
        await engine.Run(default);
        var first = await Stored();
        Assert.Equal(at, first.Workshop.CommerceCursor);
        Assert.Contains(probe.Requests, r => r.Page != null);
        var b = await probe.Detail("M-004", default);
        probe.Mock.Publish(b with { Status = "취소", ChangedAt = at.AddSeconds(-50) });
        probe.Requests.Clear();
        host.Dispose();
        host = new App(directory.FullName);
        engine = Runner(probe, clock, pageSize: 2);
        await engine.Run(default);
        Assert.Equal(at.AddSeconds(-60), probe.Requests[0].From);
        var recovered = await Stored();
        Assert.Equal(at, recovered.Workshop.CommerceCursor);
        Assert.Equal("취소", recovered.Workshop.CommerceOrders.Single(o => o.Id == b.Id).Status);
        Assert.Equal(7, recovered.Workshop.CommerceOrders.Single(o => o.Id == a.Id).Quantity);
        await engine.Run(default);
        Assert.Equal(recovered.Revision, (await Stored()).Revision);
    }

    [Fact]
    public async Task MidPageFailuresPreserveCursorAndBackOffWithoutBlockingCalendar()
    {
        var clock = new SyncClock();
        var probe = new Probe { Failures = 2 };
        var engine = Runner(probe, clock, pageSize: 2);
        await engine.Run(default);
        var first = (await Stored()).Workshop;
        var state = View(engine, first);
        Assert.Null(state.Commerce.Cursor);
        Assert.NotNull(state.Calendar.LastSyncAt);
        Assert.NotEmpty(first.CalendarLinks);
        Assert.Equal(clock.GetUtcNow().AddSeconds(1), state.Commerce.RetryAt);
        Assert.DoesNotContain("세부 정보", state.Commerce.LastError);
        await engine.Run(default);
        Assert.Equal(2, probe.Requests.Count);
        clock.Seconds++;
        await engine.Run(default);
        Assert.Equal(4, probe.Requests.Count);
        Assert.Equal(clock.GetUtcNow().AddSeconds(2), View(engine, first).Commerce.RetryAt);
        clock.Seconds++;
        await engine.Run(default);
        Assert.Equal(4, probe.Requests.Count);
        clock.Seconds++;
        await engine.Run(default);
        var success = View(engine, (await Stored()).Workshop);
        Assert.NotNull(success.Commerce.Cursor);
        Assert.NotNull(success.Commerce.LastSyncAt);
        Assert.Null(success.Commerce.LastError);
        Assert.Null(success.Commerce.RetryAt);
    }

    [Fact]
    public async Task TokenBudgetResumesAtNextPageAndPersistsOnlyCompleteOrderScans()
    {
        var clock = new SyncClock();
        var probe = new Probe();
        var engine = Runner(probe, clock, 1, 3);
        await engine.Run(default);
        var snapshot = (await Stored()).Workshop;
        Assert.True(View(engine, snapshot).Commerce.RateLimit.Throttled);
        Assert.Null(snapshot.CommerceCursor);
        await engine.Run(default);
        Assert.Single(probe.Requests);
        for (var i = 0; i < 6; i++)
        {
            clock.Seconds++;
            await engine.Run(default);
        }
        Assert.Equal("3", probe.Requests[1].Page);
        Assert.NotNull((await Stored()).Workshop.CommerceCursor);
        Assert.True(probe.Requests.Count <= 7);
    }

    [Fact]
    public async Task ConfirmAndInvoiceCommitOnceThenReachMockWithTrackingAndNoExtraDeduction()
    {
        using var staff = await SignedIn("staff");
        using var owner = await SignedIn();
        using var admin = await SignedIn("admin");
        using var guest = host.CreateClient();
        await Check(await guest.GetAsync(Integrations), Unauthorized);
        await Check(await staff.GetAsync(Integrations), Forbidden);
        await Check(await admin.GetAsync(Integrations), OK);
        var invalid = new { revision = 1, requestId = "early", carrier = "가상택배", trackingNumber = "DEMO-1" };
        await Check(await staff.PostAsJsonAsync(OrderPath + "invoice", invalid), BadRequest);
        await Check(await staff.PostAsJsonAsync(OrderPath + "confirm", new { revision = 1, requestId = "confirmed" }), OK);
        await Check(await staff.PostAsJsonAsync(OrderPath + "invoice", invalid with { revision = 2 }), BadRequest);
        await Check(await staff.PostAsJsonAsync(FinishBatch, new { revision = 2, requestId = "made" }), OK);
        var invoice = invalid with { revision = 3, requestId = "tracking" };
        await Check(await staff.PostAsJsonAsync(OrderPath + "invoice", invoice with { trackingNumber = " " }), BadRequest);
        foreach (var response in await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => staff.PostAsJsonAsync(OrderPath + "invoice", invoice))))
            await Check(response, OK);
        await Check(await staff.PostAsJsonAsync(ShipBall, new { revision = 4, requestId = "old-path" }), BadRequest);
        var pending = (await owner.GetFromJsonAsync<SyncView>(Integrations))!;
        Assert.Equal(2, pending.Pending);
        var beforeSync = await Read(owner);
        Assert.Equal(1, Assert.Single(beforeSync.Workshop.FinishedLots).Remaining);

        host.Dispose();
        host = new App(directory.FullName);
        using var again = await SignedIn();
        var engine = host.Services.GetRequiredService<IntegrationSync>();
        await engine.Run(default);
        var mock = host.Services.GetRequiredService<ICommerceClient>();
        var order = await mock.Detail("M-003", default);
        Assert.Equal("출고", order.Status);
        Assert.Equal("가상택배", order.Carrier);
        Assert.Equal("DEMO-1", order.TrackingNumber);
        var status = (await again.GetFromJsonAsync<SyncView>(Integrations))!;
        Assert.Equal("mock", status.Commerce.Mode);
        Assert.Equal(0, status.Pending);
        Assert.NotNull(status.Commerce.Cursor);
        Assert.Null(status.Commerce.LastError);
        Assert.NotNull(status.Calendar.LastSyncAt);
        await Check(await again.PostAsJsonAsync(OrderPath + "invoice", invoice), Conflict);
        using var originalActor = await SignedIn("staff");
        await Check(await originalActor.PostAsJsonAsync(OrderPath + "invoice", invoice), OK);
        var after = await Read(again);
        Assert.Single(after.Workshop.Shipments);
        Assert.Equal(beforeSync.Workshop.FinishedLots, after.Workshop.FinishedLots);
        var remote = Assert.IsType<MockCommerceClient>(mock);
        var at = order.ChangedAt;
        foreach (var step in new[] { "배송중", "배송완료", "반품요청", "반품완료" })
            remote.Publish(order with { Status = step, ChangedAt = at = at.AddSeconds(1) });
        await engine.Run(default);
        await engine.Run(default);
        var returned = await Read(again);
        Assert.Equal("M-003", Assert.Single(returned.Workshop.Tasks, t => t.RuleKey == "return").TargetId);
        Assert.Equal(after.Workshop.FinishedLots, returned.Workshop.FinishedLots);
    }

    [Fact]
    public async Task RestartRestoresPreviouslyShippedV5OrderWithoutSendingAnotherInvoice()
    {
        using var client = await SignedIn();
        await Check(await client.PostAsJsonAsync(FinishBatch, new { revision = 1, requestId = "produce" }), OK);
        await Check(await client.PostAsJsonAsync(ShipBall, new { revision = 2, requestId = "legacy" }), OK);
        host.Dispose();
        host = new App(directory.FullName);
        var engine = host.Services.GetRequiredService<IntegrationSync>();
        await engine.Run(default);
        var mock = host.Services.GetRequiredService<ICommerceClient>();
        Assert.Equal("배송완료", (await mock.Detail("M-003", default)).Status);
        var restored = (await Stored()).Workshop;
        Assert.Empty(restored.PendingCommerce);
        Assert.Single(restored.Shipments);
        Assert.Equal(1, Assert.Single(restored.FinishedLots).Remaining);
    }

    [Fact]
    public async Task LostInvoiceResponseRetriesTheSameCommandWithoutRepeatingStockOrRemoteWrite()
    {
        using var staff = await SignedIn("staff");
        await Check(await staff.PostAsJsonAsync(FinishBatch, new { revision = 1, requestId = "batch" }), OK);
        await Check(await staff.PostAsJsonAsync(OrderPath + "confirm", new { revision = 2, requestId = "confirm" }), OK);
        await Check(await staff.PostAsJsonAsync(OrderPath + "invoice",
            new { revision = 3, requestId = "invoice", carrier = "모의", trackingNumber = "MOCK-3" }), OK);
        var clock = new SyncClock();
        var probe = new Probe { LoseInvoiceResponse = true };
        var engine = Runner(probe, clock);
        await engine.Run(default);
        var failed = (await Stored()).Workshop;
        Assert.NotEmpty(failed.PendingCommerce);
        Assert.Equal(1, View(engine, failed).Commerce.Failures);
        Assert.Equal("출고", (await probe.Detail("M-003", default)).Status);
        clock.Seconds++;
        await engine.Run(default);
        var recovered = (await Stored()).Workshop;
        Assert.Empty(recovered.PendingCommerce);
        Assert.Equal(2, probe.InvoiceCommands.Count);
        Assert.Single(probe.InvoiceCommands.Distinct());
        var changes = await probe.Mock.Changes(null, null, 100, default);
        Assert.Single(changes.Changes, o => o.Status == "출고");
        Assert.Equal(1, Assert.Single(recovered.FinishedLots).Remaining);
        Assert.Single(recovered.Shipments);
    }

    [Fact]
    public async Task CalendarMapsEditsAndCancellationButInboundChangesOnlyCreateTasks()
    {
        using var owner = await SignedIn();
        var sync = host.Services.GetRequiredService<IntegrationSync>();
        var mock = Assert.IsType<MockCalendarClient>(host.Services.GetRequiredService<ICalendarClient>());
        await sync.Run(default);
        var first = await Read(owner);
        var w = first.Workshop;
        Assert.Equal(w.Bookings.Count + w.Batches.Count, mock.Events.Count);
        var booking = w.Bookings[0] with { Time = "12:05" };
        var external = w.CalendarLinks.Single(l => l.Event.Id == booking.Id).ExternalId;
        var batch = w.CalendarLinks.Single(l => l.Event.Id == "batch-1").ExternalId;
        await Check(await owner.PostAsJsonAsync("/api/bookings", new { first.Revision, requestId = "edit", booking }), OK);
        await Check(await owner.PostAsJsonAsync("/api/batches/batch-1/cancel",
            new { revision = first.Revision + 1, requestId = "cancel" }), OK);
        var change = new CalendarChange(external, DateTimeOffset.UtcNow, "외부 일정 취소");
        mock.Publish(change);
        mock.Publish(change);
        await sync.Run(default);
        var result = await Read(owner);
        Assert.Equal("12:05", mock.Events[external].Time);
        Assert.Equal("cancelled", mock.Events[batch].Status);
        Assert.Equal(w.CalendarLinks.Count, mock.Events.Count);
        Assert.Equal("planned", result.Workshop.Bookings[0].Status);
        Assert.Equal("12:05", result.Workshop.Bookings[0].Time);
        Assert.Equal(booking.Id, Assert.Single(result.Workshop.Tasks).BookingId);
        await sync.Run(default);
        Assert.Equal(result.Revision, (await Read(owner)).Revision);
    }

    [Fact]
    public async Task PausedWorkerLeavesBothAdaptersUntouchedUntilResume()
    {
        using var admin = await SignedIn("admin");
        await Check(await admin.PostAsJsonAsync(WorkerUrl, new { paused = true }), OK);
        var clock = new TestClock();
        host.Dispose();
        host = new App(directory.FullName, clock, integrations: true);
        using var restarted = await SignedIn("admin");
        clock.Minutes++;
        await AwaitState(restarted, s => s.Paused && s.Heartbeat == clock.GetUtcNow());
        var paused = (await restarted.GetFromJsonAsync<SyncView>(Integrations))!;
        Assert.Null(paused.Calendar.LastSyncAt);
        Assert.Null(paused.Commerce.LastSyncAt);
        Assert.Equal(1, (await Read(restarted)).Revision);
        await Check(await restarted.PostAsJsonAsync(WorkerUrl, new { paused = false }), OK);
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        while (true)
        {
            var status = (await restarted.GetFromJsonAsync<SyncView>(Integrations, stop.Token))!;
            if (status.Calendar.LastSyncAt != null && status.Commerce.LastSyncAt != null) break;
            await Task.Delay(50, stop.Token);
        }
        Assert.NotEmpty((await Read(restarted)).Workshop.CalendarLinks);
    }

    [Theory]
    [InlineData("MUNGS_COMMERCE_MODE")]
    [InlineData("MUNGS_CALENDAR_MODE")]
    public void LiveModesFailAtStartupWithoutFallingBack(string key)
    {
        using var bad = host.WithWebHostBuilder(builder => builder.UseSetting(key, "live"));
        var error = Assert.ThrowsAny<Exception>(() => bad.CreateClient());
        Assert.Contains(key, error.ToString());
        Assert.Contains("자격 증명", error.ToString());
    }
}
