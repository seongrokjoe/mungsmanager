using System.Text.Json;
using Mungs;

namespace DomainTests;

public class InventoryTests : Fixtures
{
    private static void Balanced(Workshop w)
    {
        Assert.All(w.Lots, l =>
        {
            Assert.True(l.Remaining >= 0);
            Assert.Contains(w.Ingredients, i => i.Id == l.IngredientId);
        });
        foreach (var i in w.Ingredients)
        {
            Assert.True(i.Unassigned >= 0);
            Assert.Equal(i.Stock, i.Unassigned + w.Lots.Where(l => l.IngredientId == i.Id).Sum(l => l.Remaining));
            var initial = Data().Ingredients.Single(x => x.Id == i.Id);
            var history = w.StockMovements.Where(m => m.IngredientId == i.Id);
            Assert.Equal(i.Stock, initial.Stock + history.Where(m => m.Kind != "incoming").Sum(m => m.Delta));
            Assert.Equal(i.Incoming, initial.Incoming + history.Where(m => m.Kind == "incoming").Sum(m => m.Delta));
        }
    }

    private static Workshop Receive(Workshop w, decimal grams, string? expiresAt, string lotNote = "") =>
        Apply(w, "stock", new { ingredientId = "chicken", kind = "receive", grams, expiresAt, lotNote });

    [Fact]
    public void InitialStockIsUnassignedAndCannotBeRewrittenByIngredientEdit()
    {
        var w = Data();
        var newItem = w.Ingredients[0] with { Id = "", Name = "가상 재료", Stock = 10, Unassigned = 500, Incoming = 6 };
        w = Apply(w, "ingredients", new { ingredient = newItem });
        var saved = w.Ingredients[^1];
        Assert.Equal(10, saved.Unassigned);
        Assert.Equal(10, w.StockMovements.Single(m => m.Kind == "count").Delta);
        Assert.Equal(6, w.StockMovements.Single(m => m.Kind == "incoming").Delta);
        w = Stock(w, "receive", 5, saved.Id);
        w = Apply(w, "ingredients", new { ingredient = saved with { Stock = 0, Unassigned = 0, Incoming = 0 } });
        var updated = w.Ingredients[^1];
        Assert.Equal(1, updated.Incoming);
        Assert.Equal(10, updated.Unassigned);
        Assert.Equal(15, updated.Stock);
        Assert.Equal(updated.Stock, updated.Unassigned + Assert.Single(w.Lots).Remaining);
        Assert.Equal(4, w.StockMovements.Count);
    }

    [Fact]
    public void NetAndRawWeightsApplyOnceToAllPlansAndFreezeOnCompletion()
    {
        var w = Stock(Data() with { Batches = [Sale] }, "count", 800);
        w = Apply(w, "ingredients", new { ingredient = w.Ingredients[0] with { Loss = 0.2m, Unassigned = 99 } });
        var plan = Today(w);
        var sheet = plan.Sheets[0];
        Assert.Equal(400, sheet.Parts[0].Grams);
        Assert.Equal(500, sheet.RawParts[0].Grams);
        Assert.Equal(6910, sheet.Cost);
        Assert.Equal(6910, Domain.RecipeCost(w, w.Recipes[0]));
        Assert.Equal(300, plan.Sheets[1].ByMenu![0][0].Grams);
        Assert.Equal(375, plan.Sheets[1].RawByMenu![0][0].Grams);
        Assert.Equal(new Need("chicken", 500, 375, 875, 175, 1, 11900), plan.Needs[0]);
        Assert.Equal(875, Domain.Reserved(w)[0].Grams);
        Assert.Equal(Day, Domain.Stockouts(w)[0].StockoutDate);
        Assert.Equal(175, Domain.Forecast(w, Next, Next)!.Shortages[0].Grams);
        Assert.Equal(800, w.Ingredients[0].Stock);
        Balanced(w);

        w = Apply(w, "batches/b/complete");
        Assert.Equal(425, w.Ingredients[0].Stock);
        Assert.Equal(-375, w.StockMovements.Single(m => m.BatchId == "b" && m.IngredientId == "chicken").Delta);
        Balanced(w);
        w = Apply(w, "ingredients", new { ingredient = w.Ingredients[0] with { Loss = 0 } });
        Assert.Equal(375, Today(w).Sheets[1].RawParts[0].Grams);
        Assert.Equal(400, Domain.Reserved(w)[0].Grams);
        Balanced(w);
    }

    [Fact]
    public void SameIngredientAcrossMenusIsScaledAndMergedBeforeLoss()
    {
        var w = Data();
        w.Ingredients[1] = w.Ingredients[1] with { Loss = 0.25m };
        w.Bookings[0] = Lesson with { Menus = [new("bowl", 1, 1.5m), new("ball", 1, 0.75m)] };
        var sheet = Today(w).Sheets[0];
        Assert.Equal(187.5m, sheet.Parts[1].Grams);
        Assert.Equal(250, sheet.RawParts[1].Grams);
        Assert.Equal(200, sheet.RawByMenu![0][1].Grams);
        Assert.Equal(50, sheet.RawByMenu[1][0].Grams);
        Assert.Equal(250, Domain.Reserved(w)[1].Grams);
        Assert.Equal(250, Apply(w, "bookings/a/complete").Ingredients[1].Stock);
    }

    [Theory]
    [InlineData(-0.01, 1)]
    [InlineData(0.901, 1)]
    [InlineData(0, 0.099)]
    [InlineData(0, 2.001)]
    public void RejectInvalidRates(decimal loss, decimal yield)
    {
        var w = Data();
        if (loss != 0)
            Assert.Throws<ArgumentException>(() => Apply(w, "ingredients", new { ingredient = w.Ingredients[0] with { Loss = loss } }));
        else
            Assert.Throws<ArgumentException>(() => Apply(w, "recipes", new { recipe = w.Recipes[0] with { Yield = yield } }));
    }

    [Fact]
    public void OldClientsOmittingRatesPreserveConfiguredBoundaries()
    {
        var w = Data();
        w = Apply(w, "ingredients", new { ingredient = w.Ingredients[0] with { Loss = 0.9m } });
        var i = w.Ingredients[0];
        w = Apply(w, "ingredients", new { ingredient = new { i.Id, i.Name, i.Stock, i.Incoming, i.Safety,
            i.Supplier, i.PackGrams, i.PackPrice, i.Storage } });
        Assert.Equal(4000, Today(w).Needs[0].Required);
        w = Apply(w, "recipes", new { recipe = w.Recipes[0] with { Yield = 0.1m } });
        var r = w.Recipes[^1];
        w = Apply(w, "recipes", new { recipe = new { r.Id, r.Version, r.Name, r.Method, r.Parts } });
        Assert.Equal(0.1m, w.Recipes[^1].Yield);
        Assert.Equal(1, w.Bookings[0].Menus[0].Version);
    }

    [Fact]
    public void ConsumeOrdersByExpiryThenReceiptThenInsertionAndLeavesUnassignedForLast()
    {
        var w = Receive(Data(), 70, null);
        w = Receive(w, 200, Next);
        w = Receive(w, 100, Day);
        w = Receive(w, 75, Day);
        w = Receive(w, 50, Day);
        w.Lots[4] = w.Lots[4] with { ReceivedAt = "2000-01-01" };
        var before = JsonSerializer.Serialize(w);
        var done = Apply(w, "bookings/a/complete");
        Assert.Equal(before, JsonSerializer.Serialize(w));
        Assert.Equal([70m, 25m, 0m, 0m, 0m], done.Lots.Select(l => l.Remaining));
        var moves = done.StockMovements.Where(m => m.BookingId == "a" && m.IngredientId == "chicken").ToArray();
        Assert.Equal([w.Lots[4].Id, w.Lots[2].Id, w.Lots[3].Id, w.Lots[1].Id], moves.Select(m => m.LotId));
        Assert.Equal([-50m, -100m, -75m, -175m], moves.Select(m => m.Delta));
        Assert.Equal(1000, done.Ingredients[0].Unassigned);
        Balanced(done);
        done = Stock(done, "discard", 96);
        Assert.All(done.Lots, l => Assert.Equal(0, l.Remaining));
        Assert.Equal(999, done.Ingredients[0].Unassigned);
        Balanced(done);
    }

    [Fact]
    public void CountReceiveIncomingAndTargetedDiscardReconcileAfterEveryChange()
    {
        var w = Stock(Data(), "incoming", 35);
        Balanced(w);
        w = Receive(w, 30, Day, "오전");
        Balanced(w);
        Assert.Equal(5, w.Ingredients[0].Incoming);
        w = Receive(w, 25, Next);
        Balanced(w);
        var id = w.Lots[1].Id;
        Workshop Discard(string ingredientId, string lotId, decimal grams) =>
            Apply(w, "stock", new { ingredientId, kind = "discard", lotId, grams });
        var before = JsonSerializer.Serialize(w);
        Assert.Throws<ArgumentException>(() => Discard("pumpkin", id, 1));
        Assert.Throws<ArgumentException>(() => Discard("chicken", id, 26));
        Assert.Throws<ArgumentException>(() => Discard("chicken", "unknown", 1));
        Assert.Equal(before, JsonSerializer.Serialize(w));
        w = Discard("chicken", id, 10);
        Assert.Equal(15, w.Lots[1].Remaining);
        Balanced(w);
        w = Apply(w, "stock", new { ingredientId = "chicken", kind = "count", grams = 1005, reason = "손질 오차", note = "확인" });
        Assert.Equal(0, w.Lots[0].Remaining);
        Assert.Equal(5, w.Lots[1].Remaining);
        Assert.All(w.StockMovements.Take(2), m =>
        {
            Assert.Equal("손질 오차", m.Reason);
            Assert.Equal("확인", m.Note);
        });
        Balanced(w);
        w = Stock(w, "count", 1010);
        Assert.Null(w.Lots[^1].ExpiresAt);
        Assert.Equal(5, w.Lots[^1].Remaining);
        Balanced(w);
        w = Stock(w, "count", 1010);
        Assert.Equal(0, w.StockMovements[0].Delta);
        Balanced(w);
        w = Stock(w, "count", 0);
        Assert.All(w.Lots, l => Assert.Equal(0, l.Remaining));
        Assert.Equal(0, w.Ingredients[0].Unassigned);
        Balanced(w);
    }

    [Fact]
    public void RepeatingLossSplitAcrossLotsCanBeCountedToZero()
    {
        var w = Receive(Data(), 100.123m, Day);
        w = Receive(w, 500, Next);
        w.Ingredients[0] = w.Ingredients[0] with { Loss = 0.1m };
        w = Apply(w, "bookings/a/complete");
        Balanced(w);
        Assert.Equal(444.444444444444444444m, w.Bookings[0].Completion!.RawParts[0].Grams);
        Balanced(Stock(w, "count", 0));
    }

    [Theory]
    [InlineData("2026-02-29")]
    [InlineData("2026-2-01")]
    [InlineData("2026-02-01T00:00:00")]
    [InlineData("")]
    public void InvalidExpirationIsRejected(string date) =>
        Assert.Throws<ArgumentException>(() => Receive(Data(), 1, date));

    [Fact]
    public void ExpiringIncludesOverdueAndSeventhDayOnlyForPositiveLots()
    {
        var w = Receive(Data(), 1, "2027-01-07");
        w = Receive(w, 1, "2027-01-08");
        w = Receive(w, 1, null);
        w = Receive(w, 1, Day);
        w = Receive(w, 1, "2026-12-30");
        w = Receive(w, 1, "2026-11-01");
        w = Stock(w, "discard", 1);
        Assert.Equal(["2026-12-30", Day, "2027-01-07"],
            Domain.Expiring(w, new(2026, 12, 31)).Select(l => l.ExpiresAt));
        Balanced(w);
    }
}
