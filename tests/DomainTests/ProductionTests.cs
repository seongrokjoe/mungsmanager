using System.Text.Json;
using Mungs;

namespace DomainTests;

public class ProductionTests : Fixtures
{
    private static readonly DateOnly Date = new(2026, 12, 31);
    private static Workshop Ship(Workshop w, string id, DateOnly date) =>
        Domain.Apply(w, $"mock/orders/{id}/ship", JsonSerializer.SerializeToElement(new { }), today: date);

    [Fact]
    public void TargetsAndLatestOrdersNeverReserveIngredientsOrDuplicateProduction()
    {
        var w = LegacySeed.Create(Date);
        var before = Domain.Reserved(w);
        var target = new ProductionTarget("ball-pack", "2026-12", 30);
        w = Apply(w, "production/targets", new { target });
        w = Apply(w, "production/targets", new { target = target with { Quantity = 25 } });
        Assert.Single(w.ProductionTargets);
        var month = Domain.Monthly(w, "2026-12").Products;
        Assert.Equal(new Domain.ProductMonth("ball-pack", "단호박 한입볼 소포장", 25, 6, 0, 8, 0, 3, 5, 0, -5, 3), month[0]);
        Assert.Equal(new Domain.ProductMonth("duck-pack", "오리 화식 1팩", 0, 0, 0, 8, 2, 0, 6, 0, -6, 0), month[1]);
        var january = Domain.Monthly(w, "2027-01").Products;
        Assert.Equal(10, january[1].Planned);
        Assert.All(january, p =>
        {
            Assert.Equal(0, p.Ordered);
            Assert.Equal(0, p.Target);
        });
        Assert.Equal(before, Domain.Reserved(w));
        Assert.Equal(180, Today(w).Needs.Single(n => n.IngredientId == "pumpkin").Production);
        Assert.Empty(w.FinishedLots);
        Assert.Equal(0, Domain.Monthly(Apply(w, "batches/batch-1/cancel"), "2026-12").Products[0].Planned);
    }

    [Fact]
    public void NamedLegacyProductionLinksWithoutChangingFrozenRecipesOrStock()
    {
        var w = Data() with { Batches = [Sale] };
        w = Apply(w, "batches/b/complete");
        var before = w;
        var lot = Assert.Single(w.FinishedLots);
        Assert.Null(lot.ProductId);
        Assert.Equal("화식", lot.ProductName);
        Assert.Equal(3, Assert.Single(Domain.Monthly(w, "2026-12").Products, p => p.Name == "화식").Stock);
        w = Apply(w, "products", new { product = new SalesProduct("", " 화식 ", 12000, [new("ball", 1, 1)]) });
        var product = Assert.Single(w.Products);
        Assert.Equal(product.Id, w.Batches[0].ProductId);
        Assert.Equal(product.Id, w.FinishedLots[0].ProductId);
        Assert.Equal(before.Batches[0].Completion, w.Batches[0].Completion);
        Assert.Equal(before.Ingredients, w.Ingredients);
        Assert.Equal(before.StockMovements, w.StockMovements);
        Assert.Equal(3, Assert.Single(Domain.Monthly(w, "2026-12").Products, p => p.ProductId == product.Id).Completed);
        Assert.Throws<ArgumentException>(() => Apply(w, "products", new { product = product with { Name = "변경" } }));
    }

    [Fact]
    public void InvalidProductsAndTargetsCannotAlterCatalogOrPlans()
    {
        var w = LegacySeed.Create(Date);
        var product = w.Products[0];
        foreach (var invalid in new[] { product with { Price = -1 }, product with { Price = 2.5m },
            product with { Name = "" }, product with { Id = "" }, product with { Menus = [] },
            product with { Menus = [new("muffin", 99, 1)] } })
            Assert.Throws<ArgumentException>(() => Apply(w, "products", new { product = invalid }));
        foreach (var target in new[] { new ProductionTarget(product.Id, "2026-12", -1), new("missing", "2026-12", 1) })
            Assert.Throws<ArgumentException>(() => Apply(w, "production/targets", new { target }));
        Assert.Throws<ArgumentException>(() => Apply(w, "batches", new
        {
            batch = w.Batches[0] with { Id = "", Menus = [new("duck-bowl", 1, 1)] }
        }));
        Assert.Empty(w.ProductionTargets);
        Assert.Equal(2, w.Products.Count);
        Assert.Equal(2, w.Batches.Count);
    }

    [Fact]
    public void CorrectedOrderShipsLatestQuantityOnlyFromMatchingProduct()
    {
        var w = LegacySeed.Create(Date);
        w = Stock(w, "receive", 500, "duck");
        w = Apply(w, "batches/batch-2/complete");
        Assert.Throws<ArgumentException>(() => Ship(w, "M-004", Date));
        Assert.Throws<ArgumentException>(() => Ship(w, "M-003", Date.AddDays(2)));
        var done = Ship(w, "M-004", Date.AddDays(2));
        Assert.Equal(6, Assert.Single(Assert.Single(done.Shipments).Lines).Quantity);
        Assert.Equal(4, Assert.Single(done.FinishedLots).Remaining);
        var row = Domain.Monthly(done, "2027-01").Products[1];
        Assert.Equal(6, row.Shipped);
        Assert.Equal(0, row.Open);
        Assert.Equal(4, row.Available);
        Assert.Equal(59400, Domain.Report(done, "2027-01").Revenue);
    }

    [Fact]
    public void ProductTemplatePinsMenuAndDeactivationDoesNotInvalidateExistingPlans()
    {
        var w = LegacySeed.Create(Date);
        var product = w.Products[0];
        var request = new { id = "", productId = product.Id, date = Next, quantity = 2, status = "planned" };
        w = Apply(w, "batches", new { batch = request });
        var batch = w.Batches[^1];
        Assert.Equal(product.Menus, batch.Menus);
        Assert.Equal(product.Name, batch.Name);
        w = Apply(w, "products", new { product = product with { Menus = [new("duck-bowl", 1, 2)], Active = false } });
        Assert.Throws<ArgumentException>(() => Apply(w, "batches", new { batch = request }));
        Assert.Throws<ArgumentException>(() => Apply(w, "batches", new { batch = batch with { Id = "", ProductId = null } }));
        w = Apply(w, "batches", new { batch = request with { id = batch.Id, quantity = 1 } });
        Assert.Equal(product.Menus, w.Batches[^1].Menus);
        Assert.Equal(1, w.Batches[^1].Quantity);
    }

    [Fact]
    public void FifoOrdersByProductionDayAndAllocatesActualBatchCostsAcrossMonths()
    {
        var w = LegacySeed.Create(Date);
        var original = w.Batches[0];
        w.Batches[0] = original with { Quantity = 4 };
        w.Batches.Add(original with { Id = "earlier", Date = "2026-12-30", Quantity = 2 });
        w = Apply(w, "batches/batch-1/complete", new { expiresAt = "2027-01-04" });
        var price = w.Ingredients.Single(i => i.Id == "pumpkin");
        w = Apply(w, "ingredients", new { ingredient = price with { PackPrice = 7000 } });
        w = Apply(w, "batches/earlier/complete", new { expiresAt = "2027-01-09" });
        // 최초 4개는 단호박 840원 + 고구마 672원 + 당근 104원, 이전 날짜 2개는 단호박 단가가 두 배다.
        Assert.Equal(1616, w.Batches[0].Completion!.Cost);
        Assert.Equal(1228, w.Batches[^1].Completion!.Cost);
        var before = JsonSerializer.Serialize(w);
        var shipped = Ship(w, "M-003", Date.AddDays(1));
        Assert.Equal(before, JsonSerializer.Serialize(w));
        var lines = Assert.Single(shipped.Shipments).Lines;
        Assert.Equal([new ShipmentLine(w.FinishedLots[1].Id, 2), new(w.FinishedLots[0].Id, 3)], lines);
        Assert.Equal([1, 0], shipped.FinishedLots.Select(l => l.Remaining));
        Assert.Equal(w.Ingredients, shipped.Ingredients);
        Assert.Equal(w.StockMovements, shipped.StockMovements);
        var dec = Domain.Monthly(shipped, "2026-12").Products[0];
        Assert.Equal(6, dec.Stock);
        Assert.Equal(5, dec.Open);
        Assert.Equal(1, dec.Available);
        var jan = Domain.Monthly(shipped, "2027-01").Products[0];
        Assert.Equal(0, jan.Ordered);
        Assert.Equal(5, jan.Shipped);
        Assert.Equal(0, jan.Open);
        Assert.Equal(1, jan.Stock);
        Assert.Equal(1, jan.Available);
        var decReport = Domain.Report(shipped, "2026-12");
        Assert.Equal(2844, decReport.ProductionMaterialCost);
        Assert.Equal(0, decReport.Revenue);
        Assert.Equal(0, decReport.Margin);
        var updated = Apply(shipped, "products", new { product = shipped.Products[0] with { Price = 100 } });
        var report = Domain.Report(updated, "2027-01");
        Assert.Equal(17500, report.Revenue);
        Assert.Equal(2440, report.ShippedMaterialCost);
        Assert.Equal(15060, report.GrossProfit);
        Assert.Equal(86.06m, report.Margin);
        Assert.Equal(0, report.ProductionMaterialCost);
        Assert.Throws<ArgumentException>(() => Ship(updated, "M-003", Date.AddDays(2)));
    }

    [Theory]
    [InlineData("M-001")]
    [InlineData("M-002")]
    [InlineData("M-003")]
    [InlineData("M-004")]
    [InlineData("missing")]
    public void InvalidOrInsufficientOrderCannotConsumePartialLots(string order)
    {
        var w = LegacySeed.Create(Date);
        w.Batches[0] = w.Batches[0] with { Quantity = 4 };
        w = Apply(w, "batches/batch-1/complete");
        var before = JsonSerializer.Serialize(w);
        Assert.Throws<ArgumentException>(() => Ship(w, order, Date));
        Assert.Equal(before, JsonSerializer.Serialize(w));
    }

    [Theory]
    [InlineData("2026-2")]
    [InlineData("2026-12-01")]
    [InlineData("2027-13")]
    [InlineData("0000-01")]
    public void InvalidMonthsRejectBothReportsAndTargets(string month)
    {
        var w = LegacySeed.Create(Date);
        Assert.Throws<ArgumentException>(() => Domain.Monthly(w, month));
        Assert.Throws<ArgumentException>(() => Domain.Report(w, month));
        Assert.Throws<ArgumentException>(() => Apply(w, "production/targets", new { target = new ProductionTarget("ball-pack", month, 1) }));
    }
}
