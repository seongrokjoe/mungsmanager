using Mungs;

namespace DomainTests;

public class NutritionTests : Fixtures
{
    private static Workshop Example(decimal yield = 0.8m, Nutrients? values = null)
    {
        var w = Data();
        var nutrition = new IngredientNutrition("직접 입력", "raw",
            values ?? new(170, 60, 20, 10, 6, 2, 2, 120, 80));
        return w with
        {
            Ingredients = [w.Ingredients[0] with { Nutrition = nutrition, Loss = 0.2m }, .. w.Ingredients.Skip(1)],
            Recipes = [w.Recipes[0] with { Yield = yield, Parts = [new("chicken", 200)] }, w.Recipes[1]]
        };
    }

    [Fact]
    public void TrimmingIsExcludedFromFoodAndYieldOnlyChangesWaterAndConcentration()
    {
        var w = Example();
        var result = Domain.RecipeNutrition(w, "bowl", 1, 1.5m, 60);
        Assert.Equal(375, result.RawGrams);
        Assert.Equal(300, result.InputGrams);
        Assert.Equal(240, result.CookedGrams);
        Assert.Equal(new Nutrients(637.5m, 225, 75, 37.5m, 22.5m, 7.5m, 7.5m, 450, 300), result.RawTotal);
        Assert.Equal(new Nutrients(510, 180, 60, 30, 18, 6, 6, 360, 240), result.Total);
        Assert.Equal(new Nutrients(212.5m, 50, 25, 12.5m, 7.5m, 2.5m, 2.5m, 150, 100), result.Per100g);
        Assert.Equal(new Nutrients(127.5m, 30, 15, 7.5m, 4.5m, 1.5m, 1.5m, 90, 60), result.PerFeed);
        Assert.Equal(50m, result.ProteinDmPercent);
        Assert.Equal(25m, result.FatDmPercent);
        Assert.Equal(1.5m, result.CalciumPhosphorusRatio);
        Assert.Equal(100, result.CoveragePercent);
        Assert.Empty(result.MissingIngredients);
        Assert.DoesNotContain("가상 예시 값 포함", result.Limitations);
        var single = Domain.RecipeNutrition(w, "bowl", 1);
        Assert.Equal(result.Per100g, single.Per100g);
        Assert.Null(single.FeedGrams);
        Assert.Null(single.PerFeed);
    }

    [Fact]
    public void PartialCoverageUsesCombinedNetWeightAndSuppressesRatios()
    {
        var w = Example();
        var combined = w with
        {
            Bookings = [Lesson with { Menus = [new("bowl", 1, 1), new("ball", 1, 2)] }],
            Recipes = [w.Recipes[0], w.Recipes[1] with { Parts = [new("chicken", 50), new("carrot", 50)], Yield = 1.2m }]
        };
        var report = Domain.BookingNutrition(combined, "a", 50);
        Assert.Equal(2, report.Ingredients.Count);
        Assert.Equal(475, report.RawGrams);
        Assert.Equal(400, report.InputGrams);
        Assert.Equal(400, report.CookedGrams);
        Assert.Equal(75m, report.CoveragePercent);
        Assert.Equal(new MissingIngredient("carrot", "당근", 100, 25), Assert.Single(report.MissingIngredients));
        Assert.Equal(510, report.Total!.EnergyKcal);
        Assert.Equal(127.5m, report.Per100g!.EnergyKcal);
        Assert.Equal(63.75m, report.PerFeed!.EnergyKcal);
        Assert.Null(report.Per100g.MoistureG);
        Assert.Null(report.ProteinDmPercent);
        Assert.Null(report.FatDmPercent);
        Assert.Null(report.CalciumPhosphorusRatio);
        Assert.Contains(report.Limitations, s => s.Contains("과소 추정"));
    }

    [Fact]
    public void NoDryMatterOrPhosphorusReturnsNullRatios()
    {
        var w = Example(1, new(0, 100, 0, 0, 0, 0, 0, 0, 0));
        var report = Domain.BookingNutrition(w, "a");
        Assert.Null(report.ProteinDmPercent);
        Assert.Null(report.FatDmPercent);
        Assert.Null(report.CalciumPhosphorusRatio);
        Assert.Equal(100m, report.Per100g!.MoistureG);
        Assert.Contains(report.Limitations, s => s.Contains("건물 중량"));
        Assert.Contains(report.Limitations, s => s.Contains("인 함량"));
    }

    [Fact]
    public void FeedIsCalculatedBeforeDisplayRounding()
    {
        var w = Example(1.5m, new(1, 70, 1, 0, 0, 0, 1, 1, 3));
        var report = Domain.RecipeNutrition(w, "bowl", 1, 0.25m, 300);
        Assert.Equal(0.667m, report.Per100g!.EnergyKcal);
        Assert.Equal(2m, report.PerFeed!.EnergyKcal);
        Assert.Equal(0.33m, report.CalciumPhosphorusRatio);
        Assert.Equal(3.33m, report.ProteinDmPercent);
    }

    [Fact]
    public void VerySmallMissingShareIsStillReportedAsIncomplete()
    {
        var w = Example();
        var recipe = w.Recipes[0] with { Parts = [new("chicken", 200), new("carrot", 0.001m)] };
        var report = Domain.RecipeNutrition(w with { Recipes = [recipe] }, "bowl", 1);
        Assert.Equal(99.99m, report.CoveragePercent);
        Assert.Equal(0.001m, Assert.Single(report.MissingIngredients).InputGrams);
        Assert.Contains(report.Limitations, s => s.Contains("과소 추정"));
    }

    [Fact]
    public void YieldBelowDryWeightDoesNotProduceNegativeMoisture()
    {
        var report = Domain.RecipeNutrition(Example(0.3m), "bowl", 1, feed: 50);
        Assert.Null(report.Per100g!.MoistureG);
        Assert.Null(report.PerFeed!.MoistureG);
        Assert.Contains(report.Limitations, s => s.Contains("수율 확인 필요"));
    }

    [Fact]
    public void CompletedBookingKeepsRecordedRawGramsAfterLossChange()
    {
        var w = Apply(Example(), "bookings/a/complete");
        var changed = w with { Ingredients = [w.Ingredients[0] with { Loss = 0 }, .. w.Ingredients.Skip(1)] };
        Assert.Equal(200, Domain.RecipeNutrition(changed, "bowl", 1).RawGrams);
        Assert.Equal(250, Domain.BookingNutrition(changed, "a").RawGrams);
    }
}
