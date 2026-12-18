using Mungs;

namespace DomainTests;

public class StockoutTests : Fixtures
{
    [Fact]
    public void NoShortageIncludesEveryIngredientInOriginalOrder()
    {
        var w = Data();
        var result = Domain.Stockouts(w);
        Assert.Equal(w.Ingredients.Select(i => i.Id), result.Select(i => i.IngredientId));
        Assert.All(result, i => { Assert.Null(i.SafetyDate); Assert.Null(i.StockoutDate); });
        Assert.Equal(1000m, w.Ingredients[0].Stock);
    }

    [Fact]
    public void OnlySafetyIsCrossedAndIncomingCountsAsAvailable()
    {
        var w = Data();
        w.Ingredients[0] = w.Ingredients[0] with { Stock = 350m, Incoming = 100m };
        var result = Domain.Stockouts(w)[0];
        Assert.Equal(Day, result.SafetyDate);
        Assert.Null(result.StockoutDate);
    }

    [Fact]
    public void BookingsAndBatchesOnSameDayAreCombined()
    {
        var w = Data() with { Batches = [Sale] };
        w.Ingredients[0] = w.Ingredients[0] with { Stock = 650m };
        var result = Domain.Stockouts(w)[0];
        Assert.Equal(Day, result.SafetyDate);
        Assert.Equal(Day, result.StockoutDate);
    }

    [Fact]
    public void CancelledAndCompletedWorkIsExcluded()
    {
        var w = Data() with
        {
            Bookings = [Lesson with { Status = "cancelled" }, Lesson with { Status = "completed" }],
            Batches = [Sale with { Status = "cancelled" }, Sale with { Status = "completed" }]
        };
        Assert.All(Domain.Stockouts(w), i => { Assert.Null(i.SafetyDate); Assert.Null(i.StockoutDate); });
    }

    [Fact]
    public void ProductionUsesQuantityAndDecimalScaleWithPinnedVersion()
    {
        var w = Data() with { Bookings = [], Batches = [Sale with { Quantity = 11 }] };
        w.Recipes.Add(w.Recipes[0] with { Version = 2, Parts = [new("chicken", 1m)] });
        var result = Domain.Stockouts(w)[0]; // 400 * 0.25 * 11 = 1100g
        Assert.Equal(Day, result.SafetyDate);
        Assert.Equal(Day, result.StockoutDate);
    }

    [Fact]
    public void UnsortedDatesAccumulateAcrossYearAndThresholdsAreStrict()
    {
        var w = Data() with
        {
            Bookings = [Lesson with { Date = "2027-01-02" }, Lesson with { Date = Next }, Lesson]
        };
        w.Ingredients[0] = w.Ingredients[0] with { Stock = 800m, Safety = 400m };
        var result = Domain.Stockouts(w)[0];
        Assert.Equal(Next, result.SafetyDate); // Day leaves exactly Safety; Next leaves exactly zero.
        Assert.Equal("2027-01-02", result.StockoutDate);
    }

    [Fact]
    public void EmptyScheduleHasNoForecastDates()
    {
        var w = Data() with { Bookings = [] };
        Assert.All(Domain.Stockouts(w), i => { Assert.Null(i.SafetyDate); Assert.Null(i.StockoutDate); });
    }
}
