using Mungs;

namespace DomainTests;

public class Calculations : Fixtures
{
    [Theory]
    [InlineData("0.5", 200, 50, 25, 2860)]
    [InlineData("1", 400, 100, 50, 5720)]
    [InlineData("2", 800, 200, 100, 11440)]
    [InlineData("1.375", 550, 137.5, 68.75, 7865)]
    public void ExampleRecipe(string scale, double chicken, double pumpkin, double carrot, int cost)
    {
        var booking = Lesson with { Menus = [new("bowl", 1, decimal.Parse(scale, System.Globalization.CultureInfo.InvariantCulture))] };
        var w = Apply(Data(), "bookings", new { booking });
        var sheet = Assert.Single(Today(w).Sheets);
        Assert.Equal([new Part("chicken", (decimal)chicken), new("pumpkin", (decimal)pumpkin), new("carrot", (decimal)carrot)], sheet.Parts);
        Assert.Equal(cost, sheet.Cost);
        Assert.Equal(5720, Domain.RecipeCost(w, w.Recipes[0]));
        Assert.Equal(454, Domain.RecipeCost(w, w.Recipes[1]));
    }

    [Fact]
    public void SharedIngredientsAndSeparateCostFromPurchases()
    {
        var w = Data() with
        {
            Bookings = [Lesson with { Menus = [new("bowl", 1, 0.5m), new("ball", 1, 2)] }],
            Batches = [Sale]
        };
        w = Stock(Stock(w, "count", 100), "incoming", 25);
        w = Stock(Stock(w, "count", 100, "pumpkin"), "count", 80, "carrot");
        var plan = Today(w);
        Assert.Equal(new Need("chicken", 200, 300, 500, 475, 1, 11900), plan.Needs[0]);
        Assert.Equal(new Need("pumpkin", 150, 75, 225, 150, 1, 3500), plan.Needs[1]);
        Assert.Equal(new Need("carrot", 65, 37.5m, 102.5m, 22.5m, 1, 2600), plan.Needs[2]);
        Assert.Equal(8058, plan.Cost);
        Assert.Equal(18000, plan.Amount);
        var lesson = Assert.Single(plan.Sheets, s => s.Id == "a");
        Assert.Equal(3, lesson.Parts.Count);
        Assert.Equal([new Part("chicken", 200), new("pumpkin", 50), new("carrot", 25)], lesson.ByMenu![0]);
        Assert.Equal([new Part("pumpkin", 100), new("carrot", 40)], lesson.ByMenu![1]);
        Assert.Equal(300, plan.Sheets[1].ByMenu![0][0].Grams);
        Assert.Equal(3768, lesson.Cost);
        Assert.Equal("단호박", Assert.Single(lesson.Warnings));
        Assert.Empty(Assert.Single(plan.Sheets, s => s.Id == "b").Warnings);
        Assert.Equal(plan.Needs.Select(n => new Part(n.IngredientId, n.Required)), Domain.Reserved(w));
    }

    [Fact]
    public void PackCountUsesCeilingOnlyAfterCombiningAllUsesAndOffsets()
    {
        var w = Data() with { Bookings = [Lesson with { Menus = [new("bowl", 1, 5)] }] };
        w = Stock(w, "incoming", 100);
        Assert.Equal(new Need("chicken", 2000, 0, 2000, 1000, 1, 11900), Today(w).Needs[0]);
        Assert.Equal(2, Today(Stock(w, "discard", 0.001m)).Needs[0].Packs);
        Assert.Equal(0, Today(Stock(w, "incoming", 1100)).Needs[0].Packs);
        Assert.Equal(0, Today(Stock(w, "incoming", 1500)).Needs[0].Shortage);
    }

    [Fact]
    public void RoundOnlyTheWholeSheetToNearestWon()
    {
        var w = Data();
        w.Ingredients[0] = w.Ingredients[0] with { PackPrice = 500 };
        w.Ingredients[1] = w.Ingredients[1] with { PackPrice = 250 };
        w.Recipes[0] = w.Recipes[0] with { Parts = [new("chicken", 0.5m), new("pumpkin", 0.5m)] };
        Assert.Equal(1, Today(w).Cost); // 0.25 + 0.25 = 0.50
        w.Recipes[0] = w.Recipes[0] with { Parts = [new("chicken", 1), new("pumpkin", 1)] };
        Assert.Equal(1, Today(w).Cost); // 0.50 + 0.50 = 1
    }

    [Fact]
    public void DateWindowsAreInclusiveWhileReservedCoversAllPlans()
    {
        var w = Data() with
        {
            Bookings = [Lesson, Lesson with { Id = "c", Date = Next }, Lesson with { Id = "d", Status = "cancelled" }],
            Batches = [Sale with { Date = Next }]
        };
        Assert.Equal(400, Today(w).Needs[0].Required);
        Assert.Equal(700, Domain.Calculate(w, Next, Next).Needs[0].Required);
        Assert.Equal(1100, Domain.Calculate(w, Day, Next).Needs[0].Required);
        Assert.Equal(1100, Domain.Reserved(w)[0].Grams);
        var future = Domain.Calculate(w, "2027-02-01", "2027-02-28");
        Assert.Empty(future.Sheets);
        Assert.Equal(0, future.Cost);
        Assert.Equal(0, future.Amount);
    }

    [Theory]
    [InlineData(Next, Day)]
    [InlineData("2026-02-29", Day)]
    [InlineData("2026-1-01", Day)]
    [InlineData("", Day)]
    [InlineData(null, Day)]
    public void InvalidDateRanges(string? from, string to) =>
        Assert.Throws<ArgumentException>(() => Domain.Calculate(Data(), from!, to));
}
