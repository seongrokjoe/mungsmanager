using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string History = "/api/stock/history";

    [Fact]
    public async Task OldInventorySnapshotRestartsWithOldWeightsAndUnassignedStock()
    {
        using (var client = await SignedIn())
            await Check(await client.PostAsJsonAsync("/api/bookings/class-1/complete",
                new { revision = 1, requestId = "legacy" }), OK);
        host.Dispose();
        using (var db = new SqliteConnection($"Data Source={Path.Combine(directory.FullName, "mungs.db")}"))
        {
            db.Open();
            using var command = db.CreateCommand();
            command.CommandText = """
                UPDATE WorkshopRevisions SET Snapshot = json_remove(Snapshot,
                    '$.lots', '$.stockMovements', '$.ingredients[0].loss', '$.ingredients[0].unassigned',
                    '$.recipes[0].yield', '$.bookings[0].completion.rawParts', '$.bookings[0].completion.rawByMenu')
                """;
            command.ExecuteNonQuery();
        }
        host = new App(directory.FullName);
        using var restarted = await SignedIn();
        var state = await Read(restarted);
        Assert.Empty(state.Workshop.Lots);
        Assert.Empty((await restarted.GetFromJsonAsync<StockMovement[]>(History))!);
        var i = state.Workshop.Ingredients[0];
        Assert.Equal(0, i.Loss);
        Assert.Equal(250, i.Unassigned);
        Assert.Equal(1, state.Workshop.Recipes[0].Yield);
        var sheet = state.Workshop.Bookings[0].Completion!;
        Assert.Equal(sheet.Parts, sheet.RawParts);
        Assert.Equal(sheet.ByMenu![0], sheet.RawByMenu![0]);
        await Check(await restarted.PostAsJsonAsync("/api/stock", Receive(2, "new")), OK);
        var updated = (await Read(restarted)).Workshop;
        Assert.Equal(325, updated.Ingredients[0].Stock);
        Assert.Equal(250, updated.Ingredients[0].Unassigned);
        Assert.Equal(75, Assert.Single(updated.Lots).Remaining);
    }

    [Fact]
    public async Task StateReturnsVersionedCookedWeightAndBothWeighingUnitsForStaff()
    {
        using var owner = await SignedIn();
        var w = (await Read(owner)).Workshop;
        await Check(await owner.PostAsJsonAsync("/api/ingredients", new
        {
            revision = 1, requestId = "loss", ingredient = w.Ingredients[0] with { Loss = 0.25m }
        }), OK);
        await Check(await owner.PostAsJsonAsync("/api/recipes", new
        {
            revision = 2, requestId = "yield", recipe = w.Recipes[0] with { Yield = 2 }
        }), OK);

        using var staff = await SignedIn("staff");
        var json = await staff.GetFromJsonAsync<JsonElement>("/api/state");
        var weights = json.GetProperty("recipeWeights");
        Assert.Equal(550, weights.GetProperty("chicken-bowl@1").GetDecimal());
        Assert.Equal(1100, weights.GetProperty("chicken-bowl@2").GetDecimal());
        var sheet = json.GetProperty("plan").GetProperty("sheets")[0];
        Assert.Equal(600, sheet.GetProperty("parts")[0].GetProperty("grams").GetDecimal());
        Assert.Equal(800, sheet.GetProperty("rawParts")[0].GetProperty("grams").GetDecimal());
        Assert.Equal(800, sheet.GetProperty("rawByMenu")[0][0].GetProperty("grams").GetDecimal());
        Assert.Equal(0, sheet.GetProperty("cost").GetDecimal());
        var plan = (await Read(owner)).Plan;
        Assert.Equal(50, plan.Needs[0].Shortage);
        Assert.Equal(1, plan.Needs[0].Packs);
    }

    [Fact]
    public async Task ParallelCompletionAndRestartOnlyConsumeEachLotOnce()
    {
        using var client = await SignedIn("staff");
        var receipt = new { revision = 1, requestId = "fresh", ingredientId = "chicken", kind = "receive",
            expiresAt = "2001-01-01", grams = 125, lotNote = "가상 1호", actor = "대표" };
        await Check(await client.PostAsJsonAsync("/api/stock", receipt), OK);
        await Check(await client.PostAsJsonAsync("/api/stock", receipt), OK);
        var json = await client.GetFromJsonAsync<JsonElement>("/api/state?from=2000-01-01");
        var lot = Assert.Single(json.GetProperty("expiring").Deserialize<StockLot[]>(JsonSerializerOptions.Web)!);
        Assert.Equal("가상 1호", lot.LotNote);
        Assert.Equal(json.GetProperty("today").GetString(), lot.ReceivedAt);
        var completion = new { revision = 2, requestId = "once" };
        const string path = "/api/bookings/class-1/complete";
        foreach (var response in await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => client.PostAsJsonAsync(path, completion))))
            await Check(response, OK);

        host.Dispose();
        host = new App(directory.FullName);
        using var restarted = await SignedIn("staff");
        await Check(await restarted.PostAsJsonAsync(path, completion), OK);
        var state = await Read(restarted);
        Assert.Equal(3, state.Revision);
        Assert.Equal(375, Chicken(state));
        Assert.Equal(375, state.Workshop.Ingredients[0].Unassigned);
        Assert.Equal(0, Assert.Single(state.Workshop.Lots).Remaining);
        var after = await restarted.GetFromJsonAsync<JsonElement>("/api/state");
        Assert.Empty(after.GetProperty("expiring").EnumerateArray());
        var rows = (await restarted.GetFromJsonAsync<StockMovement[]>(History + "?ingredientId=chicken"))!;
        Assert.Equal([-125m, -475m, 125m], rows.Select(m => m.Delta));
        Assert.Equal(lot.Id, rows[0].LotId);
        Assert.Null(rows[1].LotId);
        Assert.Equal(lot.Id, rows[2].LotId);
        Assert.All(rows.Take(2), m => Assert.Equal("class-1", m.BookingId));
        Assert.All(rows, m =>
        {
            Assert.Equal("직원", m.Actor);
            Assert.EndsWith("+09:00", m.At);
        });
    }

    [Fact]
    public async Task HistoryRequiresLoginSupportsAllRolesAndRejectsInvalidCountAndLimit()
    {
        using var anonymous = host.CreateClient();
        await Check(await anonymous.GetAsync(History), Unauthorized);
        using var staff = await SignedIn("staff");
        await Check(await staff.PostAsJsonAsync("/api/stock", Receive(1, "receive")), OK);
        var count = new { revision = 2, requestId = "adjust", kind = "count", ingredientId = "chicken",
            grams = 900, reason = "기타", note = " " };
        await Check(await staff.PostAsJsonAsync("/api/stock", count), BadRequest);
        await Check(await staff.PostAsJsonAsync("/api/stock", count with { note = "소분량 확인" }), OK);
        await Check(await staff.GetAsync(History + "?limit=0"), BadRequest);
        await Check(await staff.GetAsync(History + "?limit=501"), BadRequest);
        foreach (var role in new[] { "owner", "staff", "admin" })
        {
            using var reader = await SignedIn(role);
            var latest = Assert.Single((await reader.GetFromJsonAsync<StockMovement[]>(History + "?limit=1"))!);
            Assert.Equal("count", latest.Kind);
            Assert.Equal(-25, latest.Delta);
            Assert.Equal("기타", latest.Reason);
            Assert.Equal("소분량 확인", latest.Note);
            Assert.Equal("직원", latest.Actor);
            Assert.Empty((await reader.GetFromJsonAsync<StockMovement[]>(History + "?ingredientId=beef"))!);
        }
    }

    [Fact]
    public async Task FailedCompletionLeavesNoConsumptionOrPartialChanges()
    {
        using var client = await SignedIn();
        await Check(await client.PostAsJsonAsync("/api/stock", Receive(1, "delivery")), OK);
        await Check(await client.PostAsJsonAsync("/api/stock", new
        {
            revision = 2, requestId = "empty", ingredientId = "carrot", kind = "count", grams = 0
        }), OK);
        var before = await Read(client);
        await Check(await client.PostAsJsonAsync("/api/bookings/class-1/complete",
            new { revision = 3, requestId = "insufficient" }), BadRequest);
        var after = await Read(client);
        Assert.Equal(before.Revision, after.Revision);
        Assert.Equal(before.Workshop.Lots, after.Workshop.Lots);
        Assert.Equal(before.Workshop.Ingredients, after.Workshop.Ingredients);
        Assert.DoesNotContain((await client.GetFromJsonAsync<StockMovement[]>(History))!, m => m.Kind == "consume");
    }

    [Fact]
    public async Task ApprovalAndReceiptTrackIncomingDeltasSeparately()
    {
        using var client = await SignedIn();
        var day = (await Read(client)).Today;
        await Check(await client.PostAsJsonAsync("/api/purchases",
            new { revision = 1, requestId = "order", from = day, to = day }), OK);
        var id = (await Read(client)).Workshop.Purchases[0].Id;
        var approval = new { revision = 2, requestId = "approve" };
        await Check(await client.PostAsJsonAsync($"/api/purchases/{id}/approve", approval), OK);
        await Check(await client.PostAsJsonAsync($"/api/purchases/{id}/approve", approval), OK);
        await Check(await client.PostAsJsonAsync("/api/stock", new
        {
            revision = 3, requestId = "part", ingredientId = "beef", kind = "receive", grams = 190
        }), OK);
        var history = (await client.GetFromJsonAsync<StockMovement[]>(History + "?ingredientId=beef"))!;
        Assert.Equal(["receive", "incoming", "incoming"], history.Select(m => m.Kind));
        Assert.Equal([190m, -190m, 500m], history.Select(m => m.Delta));
        Assert.Equal(id, history[2].PurchaseId);
        var beef = (await Read(client)).Workshop.Ingredients.Single(i => i.Id == "beef");
        Assert.Equal(310, beef.Incoming);
        Assert.Equal(590, beef.Stock);
    }
}
