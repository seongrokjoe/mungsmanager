using System.Net.Http.Json;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string ConfirmPath = "/api/receipts/confirm";

    private static async Task<ReceiptPreview> Preview(HttpClient client, ReceiptInput receipt)
    {
        var response = await client.PostAsJsonAsync("/api/receipts/preview", new { receipt });
        await Check(response, OK);
        return (await response.Content.ReadFromJsonAsync<ReceiptPreview>())!;
    }

    [Fact]
    public async Task ReceiptMatchesExactBeforeContainsAndRejectsAmbiguityAndOtherSuppliers()
    {
        using var admin = await SignedIn("admin");
        var product = new SupplierProduct("", "beef", "Mungs 축산", "소고기 안심 특선", 250, 15000);
        await Check(await admin.PostAsJsonAsync("/api/catalog", new { revision = 1, requestId = "new", product }), OK);
        var receipt = new ReceiptInput("Mungs 축산", "2026-12-18",
            [new("소고기 안심", 1, 19000), new("특선", 2, 29000), new("냉동 닭가슴살", 1, 12000),
             new("소고기", 1, 10000), new("단호박", 1, 3000)]);
        var preview = await Preview(admin, receipt);
        Assert.Equal(2, preview.Revision);
        Assert.Equal(["exact", "contains", "contains", "ambiguous", "unmatched"], preview.Lines.Select(l => l.Match));
        Assert.Equal("default-beef", preview.Lines[0].ProductId);
        Assert.Equal(500, preview.Lines[1].Grams);
        Assert.Equal(14500, preview.Lines[1].PackPrice);
        Assert.Null(preview.Lines.Last().ProductId);
        await Check(await admin.PostAsJsonAsync(ConfirmPath,
            new { preview.Revision, requestId = "confirm", preview.PreviewId, receipt }), BadRequest);
        Assert.Equal(2, (await Read(admin)).Revision);
        Assert.Empty((await Read(admin)).Workshop.Lots);
        Assert.Empty((await admin.GetFromJsonAsync<PriceChange[]>(PriceHistoryPath))!);
    }

    [Fact]
    public async Task ReceiptConfirmationIsAtomicAndCannotReplayAfterRestartOrReordering()
    {
        using var owner = await SignedIn();
        await Check(await owner.PostAsJsonAsync("/api/stock", new { revision = 1, requestId = "in",
            ingredientId = "beef", kind = "incoming", grams = 1100 }), OK);
        var receipt = new ReceiptInput("Mungs 축산", "2026-12-17",
            [new("소고기 안심", 2, 45001), new("소고기 안심", 1, 21500), new("닭가슴살", 1, 11000)]);
        var preview = await Preview(owner, receipt);
        Assert.False(preview.AlreadyConfirmed);
        Assert.Equal(22501, preview.Lines[0].PackPrice);
        Assert.Empty((await Read(owner)).Workshop.Lots);
        receipt.Items[0] = receipt.Items[0] with { ExpiresAt = "2026-12-25" };
        var confirm = new { preview.Revision, requestId = "receipt", preview.PreviewId, receipt };
        foreach (var response in await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => owner.PostAsJsonAsync(ConfirmPath, confirm))))
            await Check(response, OK);

        host.Dispose();
        host = new App(directory.FullName);
        using var admin = await SignedIn("admin");
        using var restarted = await SignedIn();
        await Check(await restarted.PostAsJsonAsync(ConfirmPath, confirm), OK);
        receipt.Items.Reverse();
        receipt.Items[2] = receipt.Items[2] with { ExpiresAt = null };
        var again = await Preview(admin, receipt);
        Assert.True(again.AlreadyConfirmed);
        await Check(await admin.PostAsJsonAsync(ConfirmPath, new { again.Revision, requestId = "different",
            again.PreviewId, receipt }), BadRequest);
        var state = await Read(admin);
        Assert.Equal(3, state.Revision);
        var w = state.Workshop;
        Assert.Equal(3, w.Lots.Count);
        Assert.Equal("2026-12-25", w.Lots[0].ExpiresAt);
        Assert.All(w.Lots, lot => Assert.Equal(state.Today, lot.ReceivedAt));
        Assert.Equal(w.Lots.Select(l => l.Id), Assert.Single(w.Receipts).Lines.Select(l => l.LotId));
        var beef = w.Ingredients.Single(i => i.Id == "beef");
        Assert.Equal((1900m, 0m, 21500m), (beef.Stock, beef.Incoming, beef.PackPrice));
        Assert.Equal(1850, Chicken(state));
        var changes = (await admin.GetFromJsonAsync<PriceChange[]>(PriceHistoryPath))!;
        Assert.Equal([21500m, 22501m], changes.Select(h => h.NewPrice));
        Assert.All(changes, h => Assert.Equal("receipt", h.Source));
        var moves = (await admin.GetFromJsonAsync<StockMovement[]>(History + "?ingredientId=beef"))!;
        Assert.Equal([1000m, -1000m, 500m, -100m, 1100m], moves.Select(m => m.Delta));
        using var staff = await SignedIn("staff");
        var hidden = (await Read(staff)).Workshop;
        Assert.Empty(hidden.PriceHistory);
        Assert.Empty(hidden.Receipts);
        Assert.Empty(hidden.Catalog);
        Assert.All(hidden.Ingredients, i => Assert.Equal(0, i.PackPrice));
    }

    [Fact]
    public async Task ReceivingAnAlternativeUpdatesOnlyThatPackAndPreservesIngredientCost()
    {
        using var admin = await SignedIn("admin");
        var product = new SupplierProduct("", "beef", "가상 축산", "한입 안심", 125, 6000, SoldOut: true);
        await Check(await admin.PostAsJsonAsync("/api/catalog",
            new { revision = 1, requestId = "alt", product }), OK);
        var receipt = new ReceiptInput(product.Supplier, "2026-12-17", [new(product.Name, 2, 13000)]);
        var preview = await Preview(admin, receipt);
        await Check(await admin.PostAsJsonAsync(ConfirmPath,
            new { preview.Revision, requestId = "received", preview.PreviewId, receipt }), OK);
        var w = (await Read(admin)).Workshop;
        var beef = w.Ingredients.Single(i => i.Id == "beef");
        Assert.Equal((650m, 24900m, 500m), (beef.Stock, beef.PackPrice, beef.PackGrams));
        Assert.Equal(6500, w.Catalog.Single(p => p.Supplier == product.Supplier).PackPrice);
        var change = Assert.Single((await admin.GetFromJsonAsync<PriceChange[]>(PriceHistoryPath))!);
        Assert.Equal((48m, 52m), (change.OldUnitPrice, change.NewUnitPrice));
    }

    [Fact]
    public async Task LaterLotOverflowRollsBackEntireReceipt()
    {
        using var owner = await SignedIn();
        var receipt = new ReceiptInput("Mungs 축산", "2026-12-18",
            [new("소고기 안심", 1, 13000), new("닭가슴살", 100000, 900000000)]);
        var preview = await Preview(owner, receipt);
        await Check(await owner.PostAsJsonAsync(ConfirmPath,
            new { preview.Revision, requestId = "overflow", preview.PreviewId, receipt }), BadRequest);
        var state = await Read(owner);
        Assert.Equal(1, state.Revision);
        Assert.Empty(state.Workshop.Receipts);
        Assert.Empty(state.Workshop.Lots);
        Assert.Empty((await owner.GetFromJsonAsync<StockMovement[]>(History))!);
        Assert.Empty((await owner.GetFromJsonAsync<PriceChange[]>(PriceHistoryPath))!);
        var beef = state.Workshop.Ingredients.Single(i => i.Id == "beef");
        Assert.Equal((400m, 24900m), (beef.Stock, beef.PackPrice));
    }

    [Fact]
    public async Task ReceiptRequiresReviewedInputAndCurrentRevision()
    {
        using var owner = await SignedIn();
        var receipt = new ReceiptInput("Mungs 축산", "2026-12-18", [new("소고기 안심", 1, 22000)]);
        var preview = await Preview(owner, receipt);
        var changed = receipt with { Items = [new("소고기 안심", 2, 22000)] };
        await Check(await owner.PostAsJsonAsync(ConfirmPath,
            new { preview.Revision, requestId = "changed", preview.PreviewId, receipt = changed }), BadRequest);
        await Check(await owner.PostAsJsonAsync("/api/stock", new
            { revision = 1, requestId = "incoming", ingredientId = "beef", kind = "incoming", grams = 300 }), OK);
        await Check(await owner.PostAsJsonAsync(ConfirmPath,
            new { preview.Revision, requestId = "stale", preview.PreviewId, receipt }), Conflict);
        await Check(await owner.PostAsJsonAsync(ConfirmPath,
            new { revision = 2, requestId = "unreviewed", preview.PreviewId, receipt }), BadRequest);
        Assert.Empty((await Read(owner)).Workshop.Lots);
    }

    [Theory]
    [InlineData(0, 100, null)]
    [InlineData(1, -1, null)]
    [InlineData(1, 100, "2026-02-29")]
    public async Task InvalidReceiptLineIsRejected(int quantity, int amount, string? expiry)
    {
        using var owner = await SignedIn();
        var receipt = new ReceiptInput("Mungs 축산", "2026-12-18", [new("소고기 안심", quantity, amount, expiry)]);
        await Check(await owner.PostAsJsonAsync("/api/receipts/preview", new { receipt }), BadRequest);
    }
}
