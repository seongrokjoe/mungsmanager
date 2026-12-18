using System.Net.Http.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string PriceHistoryPath = "/api/catalog/history?ingredientId=beef";

    [Fact]
    public async Task OldDatabaseCreatesStableDefaultProductsWithoutChangingTotalsOrRevision()
    {
        using (var client = await SignedIn()) await Read(client);
        host.Dispose();
        using (var db = new SqliteConnection($"Data Source={Path.Combine(directory.FullName, "mungs.db")}"))
        {
            db.Open();
            using var command = db.CreateCommand();
            command.CommandText = """
                UPDATE WorkshopRevisions SET Snapshot = json_remove(Snapshot,
                    '$.catalog', '$.priceHistory', '$.receipts')
                """;
            command.ExecuteNonQuery();
        }
        host = new App(directory.FullName);
        using var restarted = await SignedIn();
        var state = await Read(restarted);
        Assert.Equal(1, state.Revision);
        Assert.Equal(28400, state.Plan.Amount);
        var w = state.Workshop;
        Assert.Equal(w.Ingredients.Count, w.Catalog.Count);
        foreach (var i in w.Ingredients)
        {
            var product = Assert.Single(w.Catalog, p => p.IngredientId == i.Id);
            Assert.True(product.IsDefault);
            Assert.Equal((i.Supplier, i.PackGrams, i.PackPrice), (product.Supplier, product.PackGrams, product.PackPrice));
        }
        Assert.Empty((await restarted.GetFromJsonAsync<PriceChange[]>(PriceHistoryPath))!);
        await Check(await restarted.PostAsJsonAsync("/api/purchases",
            new { revision = 1, requestId = "persist", from = state.Today, to = state.Today }), OK);
        Assert.Equal(w.Catalog, (await Read(restarted)).Workshop.Catalog);
    }

    [Fact]
    public async Task CatalogAndIngredientEditsSyncDefaultAndKeepHistoricalUnits()
    {
        using var admin = await SignedIn("admin");
        using var owner = await SignedIn();
        var beef = (await Read(owner)).Workshop.Catalog.Single(p => p.IngredientId == "beef");
        var updated = beef with { PackGrams = 1000, PackPrice = 32000, Supplier = "가상 축산",
            Name = "안심 대용량", LeadDays = 3, Url = "https://example.invalid/virtual" };
        await Check(await admin.PostAsJsonAsync("/api/catalog",
            new { revision = 1, requestId = "mock", product = updated, source = "mock" }), OK);
        var i = (await Read(owner)).Workshop.Ingredients.Single(i => i.Id == "beef");
        Assert.Equal((1000m, 32000m, "가상 축산"), (i.PackGrams, i.PackPrice, i.Supplier));
        await Check(await owner.PostAsJsonAsync("/api/ingredients",
            new { revision = 2, requestId = "manual", ingredient = i with { PackPrice = 31000 } }), OK);
        var product = (await Read(admin)).Workshop.Catalog.Single(p => p.Id == beef.Id);
        Assert.Equal(updated with { PackPrice = 31000 }, product);
        await Check(await owner.PostAsJsonAsync("/api/catalog",
            new { revision = 3, requestId = "same", product }), OK);
        var history = (await admin.GetFromJsonAsync<PriceChange[]>(PriceHistoryPath))!;
        Assert.Equal(["manual", "mock"], history.Select(h => h.Source));
        Assert.Equal((32000m, 31000m, 31m), (history[0].OldPrice, history[0].NewPrice, history[0].NewUnitPrice));
        Assert.Equal((49.8m, 32m), (history[1].OldUnitPrice, history[1].NewUnitPrice));
        Assert.All(history, h => Assert.Equal(TimeSpan.FromHours(9), h.At.Offset));
        Assert.Empty((await owner.GetFromJsonAsync<PriceChange[]>("/api/catalog/history?ingredientId=rice"))!);
        Assert.Empty((await Read(admin)).Workshop.PriceHistory);
    }

    [Fact]
    public async Task CatalogRejectsInvalidTermsAndForgedReceiptSource()
    {
        using var owner = await SignedIn();
        var p = (await Read(owner)).Workshop.Catalog[0];
        foreach (var product in new[] { p with { PackGrams = 0 }, p with { Priority = 0 }, p with { LeadDays = -1 },
            p with { ShippingFee = -1 }, p with { FreeShippingThreshold = 1.5m }, p with { IngredientId = "beef" },
            p with { PackPrice = -1 }, p with { Id = "missing" } })
            await Check(await owner.PostAsJsonAsync("/api/catalog", new { revision = 1, requestId = "invalid", product }), BadRequest);
        await Check(await owner.PostAsJsonAsync("/api/catalog",
            new { revision = 1, requestId = "invalid", product = p, source = "receipt" }), BadRequest);
        Assert.Equal(1, (await Read(owner)).Revision);
    }

    [Fact]
    public async Task StaffCanRequestAlternativeButCannotSeePricesOrAccessCatalogAndReceiptActions()
    {
        using var owner = await SignedIn();
        using var staff = await SignedIn("staff");
        var day = (await Read(owner)).Today;
        var product = new SupplierProduct("", "beef", "가상 농장", "안심 소포장", 100, 2300,
            Priority: 2, ShippingFee: 3000, FreeShippingThreshold: 7700);
        await Check(await owner.PostAsJsonAsync("/api/catalog", new { revision = 1, requestId = "add", product }), OK);
        await Check(await staff.PostAsJsonAsync("/api/purchases",
            new { revision = 2, requestId = "request", from = day, to = day }), OK);
        var state = await Read(owner);
        var purchase = Assert.Single(state.Workshop.Purchases);
        Assert.Equal(11100, purchase.Amount);
        Assert.Contains(purchase.SupplierTotals, t => t.Reason.Contains("3,100원"));
        var view = await Read(staff);
        Assert.Empty(view.Workshop.Catalog);
        Assert.Empty(view.Workshop.Receipts);
        Assert.Empty(view.Plan.SupplierTotals);
        Assert.Empty(view.Workshop.Purchases[0].SupplierTotals);
        Assert.Equal(0, view.Plan.Amount);
        Assert.Equal(0, view.Workshop.Purchases[0].Amount);
        Assert.All(view.Plan.PurchaseLines.Concat(view.Workshop.Purchases[0].Lines), l =>
        {
            Assert.Equal(0, l.PackPrice + l.ShippingFee + l.FreeShippingThreshold + l.Subtotal);
            Assert.DoesNotContain("원", l.Reason);
        });
        await Check(await staff.GetAsync(PriceHistoryPath), Forbidden);
        foreach (var action in new[] { "catalog", "receipts/preview", "receipts/confirm" })
            await Check(await staff.PostAsJsonAsync("/api/" + action, new { revision = 3, requestId = "staff", product }), Forbidden);

        var alternative = state.Workshop.Catalog.Single(p => !p.IsDefault);
        await Check(await owner.PostAsJsonAsync("/api/catalog",
            new { revision = 3, requestId = "change", product = alternative with { ShippingFee = 3100 } }), OK);
        await Check(await owner.PostAsJsonAsync($"/api/purchases/{purchase.Id}/approve",
            new { revision = 4, requestId = "approve" }), BadRequest);
        Assert.Equal(0, (await Read(owner)).Workshop.Ingredients.Single(i => i.Id == "beef").Incoming);
    }
}
