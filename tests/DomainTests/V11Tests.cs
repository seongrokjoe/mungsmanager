using System.Text.Json;
using Mungs;

namespace DomainTests;

public class V11Tests : Fixtures
{
    private static readonly DateOnly Start = new(2026, 12, 31);
    private static Workshop Fresh() => Seed.Create(Start) with { ProductionRuns = [] };
    private static Workshop Save(Workshop w, string id = "", decimal scale = 1, int target = 4) =>
        Apply(w, "production/runs", new { run = new { id, startDate = Day, endDate = Next,
            items = new[] { new { productId = "ball-pack", targetQuantity = target, scale } } } });

    [Fact]
    public void DayNoteBoundsAndKoreanTime()
    {
        var w = Fresh();
        object Note(string id = "", string text = " 메모 ", string date = Day) => new { note = new { id, text, date } };
        foreach (var bad in new[] { Note(text: " "), Note(text: new string('가', 201)), Note(date: "2026-02-30") })
            Assert.Throws<ArgumentException>(() => Apply(w, "daynotes", bad));
        for (int i = 0; i < 20; i++) w = Apply(w, "daynotes", Note());
        Assert.Throws<ArgumentException>(() => Apply(w, "daynotes", Note()));
        var old = w.DayNotes.First();
        Assert.Equal("메모", old.Text);
        Assert.Equal(TimeSpan.FromHours(9), old.UpdatedAt.Offset);
        w = Apply(w, "daynotes", Note(old.Id, new string('가', 200)));
        Assert.Equal(20, w.DayNotes.Count);
        w = Apply(w, "daynotes/" + old.Id + "/delete");
        Assert.Equal(19, w.DayNotes.Count);
        Assert.Throws<ArgumentException>(() => Apply(w, "daynotes/" + old.Id + "/delete"));
    }

    [Fact]
    public void OldSnapshotInfersCategoriesAndSingleMenuProducts()
    {
        var w = Fresh();
        var old = JsonSerializer.SerializeToElement(new
        {
            ingredients = w.Ingredients.Select(i => new { i.Id, i.Name }),
            products = new[] {
                new { menus = new Menu[] { new("one", 1, 0.3m) } }, new { menus = new Menu[] { new("two", 1, 2) } },
                new { menus = new Menu[] { new("one", 1, 1), new("two", 1, 1) } }
            }, dogs = Array.Empty<Dog>(), w.Bookings, w.Recipes, w.Batches
        }, JsonSerializerOptions.Web).Deserialize<Workshop>(JsonSerializerOptions.Web)!;
        Assert.Equal(w.Ingredients.Select(i => i.Category), old.Ingredients.Select(i => i.Category));
        Assert.Equal("one", old.Products[0].RecipeId);
        Assert.Equal(3, old.Products[0].UnitsPerBatch);
        Assert.Equal(1, old.Products[1].UnitsPerBatch);
        Assert.Null(old.Products[2].RecipeId);
        Assert.Null(old.Products[2].UnitsPerBatch);
        Assert.Empty(old.ProductionRuns);
        Assert.Empty(old.DayNotes);
    }

    [Fact]
    public void NewSeedNextMondayAndOverlapForecastAndLegacyBatches()
    {
        var seed = Seed.Create(Start);
        Assert.Empty(seed.Batches);
        var run = Assert.Single(seed.ProductionRuns);
        Assert.Equal("2027-01-04", run.StartDate);
        Assert.Equal("2027-01-06", run.EndDate);
        Assert.Equal(2, run.Items.Count);
        var w = Save(LegacySeed.Create(Start) with { Bookings = [] });
        Assert.Equal(300, Today(w).Needs.Single(n => n.IngredientId == "pumpkin").Production);
        Assert.Equal(120, Domain.Calculate(w, Next, Next).Needs.Single(n => n.IngredientId == "pumpkin").Production);
        Assert.Equal(1, Domain.Forecast(w, Next, Next)!.Count);
        Assert.Equal(2, Domain.Forecast(w, "2027-01-02", "2027-01-02")!.Count);
        Assert.Equal(487.5m, Domain.Reserved(w).Single(p => p.IngredientId == "pumpkin").Grams);
        Assert.Equal(10, Domain.Monthly(w, "2026-12").Products[0].Planned);
        var id = w.ProductionRuns[0].Id;
        Assert.Single(Domain.Calculate(w, Day, Next).Sheets, s => s.Id == id);
        w = Apply(w, $"production/runs/{id}/cancel");
        Assert.DoesNotContain(Today(w).Sheets, s => s.Id == id);
        Assert.Throws<ArgumentException>(() => Apply(w, $"production/runs/{id}/complete"));
    }

    [Fact]
    public void MenuAndUnitsStayPinnedAndCompletionUsesStartMonthEndLot()
    {
        var w = Save(Fresh());
        var id = w.ProductionRuns.Single().Id;
        var product = w.Products[0];
        var recipe = w.Recipes.Single(r => r.Id == "muffin");
        w = Apply(w, "recipes", new { recipe = recipe with { Parts = [new("chicken", 500)] } });
        w = Apply(w, "products", new { product = new { product.Id, product.Name, product.Price, recipeId = "muffin", unitsPerBatch = 10 } });
        Assert.Equal(product.Menus, w.Products[0].Menus);
        w = Save(w, id, 1.25m);
        var item = w.ProductionRuns[0].Items.Single();
        Assert.Equal(1, item.Version);
        Assert.Equal(4, item.UnitsPerBatch);
        Assert.Equal(5, item.ExpectedQuantity);
        var other = Save(w).ProductionRuns.Last().Items.Single();
        Assert.Equal(2, other.Version);
        Assert.Equal(10, other.UnitsPerBatch);
        var path = $"production/runs/{id}/complete";
        w = Apply(w, path, new { items = new[] { new { productId = product.Id, producedQuantity = 7 } } });
        Assert.Equal(110, w.Ingredients.Single(i => i.Id == "pumpkin").Stock);
        Assert.All(w.StockMovements, m => Assert.Equal(id, m.BatchId));
        var lot = Assert.Single(w.FinishedLots);
        Assert.Equal(Next, lot.ProducedAt);
        Assert.Equal(7, lot.Remaining);
        Assert.Equal(7, Domain.Monthly(w, "2026-12").Products[0].Completed);
        Assert.Equal(0, Domain.Monthly(w, "2027-01").Products[0].Completed);
        Assert.Equal(w.ProductionRuns[0].Completion!.Cost, Domain.Report(w, "2026-12").ProductionMaterialCost);
        Assert.Equal(0, Domain.Report(w, "2027-01").ProductionMaterialCost);
        Assert.Throws<ArgumentException>(() => Apply(w, path));
    }

    [Fact]
    public void RejectsBadRunsAndInsufficientStockAtomically()
    {
        var w = Fresh();
        foreach (var scale in new[] { -1m, 0.0009m, 10001m })
            Assert.Throws<ArgumentException>(() => Save(w, scale: scale));
        Assert.Throws<ArgumentException>(() => Save(w, target: 0));
        Assert.Throws<ArgumentException>(() => Save(w, target: 100001));
        var item = new { productId = "ball-pack", targetQuantity = 1, scale = 1 };
        var run = new { id = "", startDate = Day, endDate = Next, items = new[] { item } };
        foreach (var bad in new[] { run with { endDate = "2027-01-14" }, run with { endDate = "2026-12-30" },
            run with { items = [] }, run with { items = [item, item] }, run with { items = [item with { productId = "missing" }] } })
            Assert.Throws<ArgumentException>(() => Apply(w, "production/runs", new { run = bad }));
        w = Save(w, scale: 10);
        Assert.Throws<ArgumentException>(() => Apply(w, $"production/runs/{w.ProductionRuns[0].Id}/complete"));
        Assert.Empty(w.StockMovements);
        Assert.Empty(w.FinishedLots);
    }

    [Fact]
    public void ImportedPhoneAndRegionAreMinimizedBeforeStorage()
    {
        var change = new CommerceOrder("sample", "예시", 1, "결제완료", DateTimeOffset.UtcNow,
            OrdererName: "김예지", OrdererPhone: "010-0000-4567", ShippingRegion: "가상시 가상구 가상동 123", Amount: 1000);
        var order = Assert.Single(Domain.ImportOrders(Fresh(), [change]).CommerceOrders);
        Assert.Equal("010-****-4567", order.OrdererPhone);
        Assert.Equal("가상시 가상구", order.ShippingRegion);
        Assert.Equal("김*지", Domain.StaffOrder(order).OrdererName);
    }
}
