using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string PlanMonth = "/api/production/monthly?month=";
    private const string ReportMonth = "/api/reports/monthly?month=";
    private const string FinishBatch = "/api/batches/batch-1/complete";
    private const string ShipBall = "/api/mock/orders/M-003/ship";

    [Fact]
    public async Task MonthlyProductionIsSharedButPricesTargetsAndReportsAreRestricted()
    {
        using var guest = host.CreateClient();
        using var staff = await SignedIn("staff");
        using var owner = await SignedIn();
        using var admin = await SignedIn("admin");
        var state = await Read(owner);
        var month = state.Today[..7];
        var product = state.Workshop.Products[0];
        Assert.True(product.Price > 0);
        Assert.All((await Read(staff)).Workshop.Products, p => Assert.Equal(0, p.Price));
        var save = new { revision = 1, requestId = "sell", product = product with { Price = 4321 } };
        var target = new { revision = 2, requestId = "target", target = new { productId = product.Id, month, quantity = 37 } };
        await Check(await guest.GetAsync(PlanMonth + month), Unauthorized);
        await Check(await guest.GetAsync(ReportMonth + month), Unauthorized);
        await Check(await staff.GetAsync(ReportMonth + month), Forbidden);
        await Check(await staff.PostAsJsonAsync("/api/products", save), Forbidden);
        await Check(await owner.PostAsJsonAsync("/api/products", save), OK);
        await Check(await staff.PostAsJsonAsync("/api/production/targets", target), Forbidden);
        await Check(await admin.PostAsJsonAsync("/api/production/targets", target), OK);
        await Check(await admin.GetAsync(ReportMonth + month), OK);
        await Check(await owner.GetAsync(ReportMonth + month), OK);
        await Check(await owner.GetAsync(ReportMonth + "2026-13"), BadRequest);
        await Check(await owner.GetAsync("/api/production/monthly"), BadRequest);
        var response = await staff.GetStringAsync(PlanMonth + month);
        Assert.DoesNotContain("4321", response);
        var plan = JsonSerializer.Deserialize<Domain.MonthlyProduction>(response, JsonSerializerOptions.Web)!;
        Assert.Equal(37, plan.Products.Single(p => p.ProductId == product.Id).Target);
        await Check(await staff.PostAsJsonAsync("/api/batches", new
        {
            revision = 3, requestId = "preset",
            batch = new { id = "", date = state.Today, quantity = 1, productId = product.Id, status = "planned" }
        }), OK);
        var added = (await Read(owner)).Workshop.Batches[^1];
        Assert.Equal(product.Name, added.Name);
        Assert.Equal(product.Menus, added.Menus);
    }

    [Fact]
    public async Task ConcurrentCompletionAndShipmentReplayAfterRestartWithoutAnotherDeduction()
    {
        using var staff = await SignedIn("staff");
        var state = await Read(staff);
        var production = new { revision = 1, requestId = "make", expiresAt = state.Today };
        var shipment = new { revision = 2, requestId = "dispatch", quantity = 50, unitPrice = 1 };
        foreach (var response in await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => staff.PostAsJsonAsync(FinishBatch, production))))
            await Check(response, OK);
        var made = await Read(staff);
        var lot = Assert.Single(made.Workshop.FinishedLots);
        Assert.Equal(6, lot.Quantity);
        Assert.Equal(6, lot.Remaining);
        Assert.Equal("batch-1", lot.BatchId);
        Assert.Equal("ball-pack", lot.ProductId);
        Assert.Equal(state.Today, lot.ExpiresAt);
        Assert.Equal(state.Today, lot.ProducedAt);
        foreach (var response in await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => staff.PostAsJsonAsync(ShipBall, shipment))))
            await Check(response, OK);
        host.Dispose();
        host = new App(directory.FullName);
        using var again = await SignedIn("staff");
        await Check(await again.PostAsJsonAsync(FinishBatch, production), OK);
        await Check(await again.PostAsJsonAsync(ShipBall, shipment), OK);
        await Check(await again.PostAsJsonAsync(ShipBall, new { revision = 3, requestId = "duplicate" }), BadRequest);
        var after = await Read(again);
        Assert.Equal(3, after.Revision);
        Assert.Equal(made.Workshop.Ingredients, after.Workshop.Ingredients);
        Assert.Equal(1, Assert.Single(after.Workshop.FinishedLots).Remaining);
        Assert.Equal(0, Assert.Single(after.Workshop.Shipments).UnitPrice);
        var mock = (await again.GetFromJsonAsync<MockSetup.Summary>("/api/mock/store"))!;
        Assert.Equal("배송완료", mock.Orders.Single(o => o.Id == "M-003").Status);
        var ball = mock.Products.Single(p => p.Name == lot.ProductName);
        Assert.Equal(8, ball.Shipped);
        Assert.Equal(0, ball.Open);
        Assert.Equal(1, ball.Available);
        using var owner = await SignedIn();
        Assert.Equal(2, (await owner.GetFromJsonAsync<Entry[]>("/api/audit"))!.Length);
        var report = (await owner.GetFromJsonAsync<Domain.MonthlyReport>(ReportMonth + state.Today[..7]))!;
        Assert.Equal(17500, report.Revenue);
        Assert.Equal(2424, report.ProductionMaterialCost);
        Assert.Equal(2020, report.ShippedMaterialCost);
        Assert.Equal(15480, report.GrossProfit);
        Assert.Equal(5, report.Products.Single(p => p.ProductId == lot.ProductId).Shipped);
    }

    [Fact]
    public async Task RejectedExpiryOrInsufficientIngredientsLeaveNoFinishedLot()
    {
        using var owner = await SignedIn();
        var before = await Read(owner);
        foreach (var expiresAt in new[] { "2000-01-01", "2026-02-29", "bad" })
            await Check(await owner.PostAsJsonAsync(FinishBatch, new { revision = 1, requestId = "bad", expiresAt }), BadRequest);
        await Check(await owner.PostAsJsonAsync("/api/stock",
            new { revision = 1, requestId = "count", ingredientId = "pumpkin", kind = "count", grams = 0 }), OK);
        await Check(await owner.PostAsJsonAsync(FinishBatch, new { revision = 2, requestId = "short" }), BadRequest);
        var after = await Read(owner);
        Assert.Equal(2, after.Revision);
        Assert.Empty(after.Workshop.FinishedLots);
        Assert.Equal("planned", after.Workshop.Batches[0].Status);
        Assert.Equal(Chicken(before), Chicken(after));
    }

    private sealed class MonthClock : TimeProvider
    {
        public volatile int Minutes;
        public override DateTimeOffset GetUtcNow() =>
            new DateTimeOffset(2026, 12, 31, 14, 59, 0, TimeSpan.Zero).AddMinutes(Minutes);
    }

    [Fact]
    public async Task ProductionAndRevenueFollowSeparateKoreanMonthsAndCompletedClassStopsAlerting()
    {
        var clock = new MonthClock();
        host.Dispose();
        host = new App(directory.FullName, clock);
        using var owner = await SignedIn();
        Assert.Equal("2026-12-31", (await Read(owner)).Today);
        await Check(await owner.PostAsJsonAsync("/api/stock",
            new { revision = 1, requestId = "buy", ingredientId = "pumpkin", kind = "receive", grams = 200 }), OK);
        await Check(await owner.PostAsJsonAsync("/api/bookings/class-1/complete", new { revision = 2, requestId = "class" }), OK);
        var state = await ReadTasks(owner);
        Assert.DoesNotContain(state.Alerts, a => a.Kind == "consultation" && a.RelatedId == "class-1");
        var cost = state.Workshop.Bookings[0].Completion!.Cost;
        Assert.True(cost > 0);
        await Check(await owner.PostAsJsonAsync(FinishBatch, new { revision = 3, requestId = "make" }), OK);
        clock.Minutes++;
        await Check(await owner.PostAsJsonAsync(ShipBall, new { revision = 4, requestId = "jan" }), OK);
        var sold = await Read(owner);
        Assert.Equal("2027-01-01", sold.Today);
        Assert.Equal(sold.Today, Assert.Single(sold.Workshop.Shipments).ShippedAt);
        var december = (await owner.GetFromJsonAsync<Domain.MonthlyReport>(ReportMonth + "2026-12"))!;
        Assert.Equal(cost, december.ClassMaterialCost);
        Assert.Equal(0, december.ClassRevenue);
        Assert.Equal(2424, december.ProductionMaterialCost);
        Assert.Equal(-cost, december.GrossProfit);
        var january = (await owner.GetFromJsonAsync<Domain.MonthlyReport>(ReportMonth + "2027-01"))!;
        Assert.Equal(17500, january.Revenue);
        Assert.Equal(2020, january.ShippedMaterialCost);
        Assert.Equal(0, january.ProductionMaterialCost);
        Assert.Equal(0, january.ClassMaterialCost);
    }

    [Fact]
    public async Task PreProductSnapshotRebuildsStableFinishedLotWithoutReconsumingIngredients()
    {
        using var owner = await SignedIn();
        await Check(await owner.PostAsJsonAsync(FinishBatch, new { revision = 1, requestId = "old" }), OK);
        var before = await Read(owner);
        host.Dispose();
        using (var db = new SqliteConnection($"Data Source={Path.Combine(directory.FullName, "mungs.db")}"))
        {
            db.Open();
            using var command = db.CreateCommand();
            command.CommandText = """
                UPDATE WorkshopRevisions SET Snapshot = json_remove(Snapshot,
                    '$.products', '$.productionTargets', '$.mockOrderMonth', '$.finishedLots', '$.shipments',
                    '$.batches[0].productId', '$.batches[1].productId')
                """;
            command.ExecuteNonQuery();
        }
        host = new App(directory.FullName);
        using var client = await SignedIn();
        var after = await Read(client);
        Assert.Equal(before.Revision, after.Revision);
        Assert.Equal(before.Workshop.Ingredients, after.Workshop.Ingredients);
        Assert.Equal("ball-pack", after.Workshop.Batches[0].ProductId);
        Assert.Empty(after.Workshop.ProductionTargets);
        Assert.Empty(after.Workshop.Shipments);
        var lot = Assert.Single(after.Workshop.FinishedLots);
        Assert.Equal(6, lot.Remaining);
        Assert.Equal(lot, Assert.Single((await Read(client)).Workshop.FinishedLots));
        await Check(await client.PostAsJsonAsync(ShipBall, new { revision = 2, requestId = "sold" }), OK);
        var shipped = await Read(client);
        Assert.Equal(lot.Id, Assert.Single(shipped.Workshop.FinishedLots).Id);
        Assert.Equal(1, shipped.Workshop.FinishedLots[0].Remaining);
    }
}
