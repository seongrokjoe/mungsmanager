using Mungs;

namespace DomainTests;

public class ForecastTests : Fixtures
{
    [Fact]
    public void EarlierReservationsCannotBeReusedOnTheNextDay()
    {
        var w = LegacySeed.Create(new DateOnly(2026,12,31));
        Assert.Equal(0, Domain.Calculate(w, Next, Next).Needs.Single(n=>n.IngredientId=="chicken").Shortage);
        var projection = Domain.Forecast(w, Next, Next)!;
        Assert.Equal(3, projection.Count);
        Assert.Equal(Day, projection.From);
        Assert.Equal(250, projection.Shortages.Single(p=>p.IngredientId=="chicken").Grams);
        Assert.Null(Domain.Forecast(w, Day, Day));
        var done = Apply(w, "bookings/class-1/complete");
        Assert.Equal(250, Domain.Forecast(done, Next, Next)!.Shortages.Single(p=>p.IngredientId=="chicken").Grams);
        var cancelled = Apply(w, "bookings/class-1/cancel");
        Assert.DoesNotContain(Domain.Forecast(cancelled, Next, Next)!.Shortages, p=>p.IngredientId=="chicken");
    }

    [Fact]
    public void IngredientNameCanOnlyChangeBeforeItIsLinked()
    {
        var w = Data();
        Assert.Throws<ArgumentException>(()=>Apply(w,"ingredients",new {ingredient=w.Ingredients[0] with { Name="칠면조" }}));
        var withoutRecipes = w with { Recipes=[], Bookings=[] };
        Assert.Throws<ArgumentException>(()=>Apply(withoutRecipes,"ingredients",new {ingredient=w.Ingredients[1] with { Name="새 재료" }}));
        var changed = Apply(withoutRecipes,"ingredients",new {ingredient=w.Ingredients[0] with { Name="새 재료" }});
        Assert.Equal("새 재료",changed.Ingredients[0].Name);
    }
}
