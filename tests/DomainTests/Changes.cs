using System.Text.Json;
using Mungs;

namespace DomainTests;

public class Changes : Fixtures
{
    [Fact]
    public void BookingCreateEditAndCancelNeverConsumeStock()
    {
        var w = Data() with { Bookings = [] };
        var created = Apply(w, "bookings", new { booking = Lesson with { Id = "" } });
        var booking = Assert.Single(created.Bookings);
        Assert.False(string.IsNullOrWhiteSpace(booking.Id));
        Assert.Empty(w.Bookings);
        Assert.Equal(400, Domain.Reserved(created)[0].Grams);
        var edited = Apply(created, "bookings", new { booking = booking with { Menus = [new("bowl", 1, 3)] } });
        Assert.Equal(400, Today(created).Needs[0].Required);
        Assert.Equal(1200, Today(edited).Needs[0].Required);
        Assert.Equal(11900, Today(edited).Amount);
        var cancelled = Apply(edited, $"bookings/{booking.Id}/cancel");
        Assert.Empty(Domain.Reserved(cancelled));
        Assert.Empty(Today(cancelled).Sheets);
        Assert.Equal(0, Today(cancelled).Amount);
        Assert.Equal(w.Ingredients, cancelled.Ingredients);
        Assert.Throws<ArgumentException>(() => Apply(cancelled, $"bookings/{booking.Id}/complete"));
        Assert.Throws<ArgumentException>(() => Apply(cancelled, "bookings", new { booking }));
    }

    [Fact]
    public void OnlyPhysicalInventoryMayBeConsumedAndFailureIsAtomic()
    {
        var w = Stock(Stock(Data(), "count", 49, "carrot"), "incoming", 1000, "carrot");
        Assert.Equal(0, Today(w).Amount);
        var before = JsonSerializer.Serialize(w);
        var error = Assert.Throws<ArgumentException>(() => Apply(w, "bookings/a/complete"));
        Assert.Contains("당근", error.Message);
        Assert.Equal(before, JsonSerializer.Serialize(w));
        var done = Apply(Stock(w, "receive", 1, "carrot"), "bookings/a/complete");
        Assert.Equal(0, done.Ingredients[2].Stock);
        Assert.Equal(999, done.Ingredients[2].Incoming);
    }

    [Fact]
    public void CompleteExactlyOnceAndFreezeCostAndWarnings()
    {
        var w = Data();
        var done = Apply(w, "bookings/a/complete");
        Assert.Equal("planned", w.Bookings[0].Status);
        Assert.Equal("completed", done.Bookings[0].Status);
        Assert.Equal([600m, 400m, 450m], done.Ingredients.Select(i => i.Stock));
        Assert.Empty(Domain.Reserved(done));
        Assert.Equal(0, Today(done).Cost);
        Assert.All(Today(done).Needs, n => Assert.Equal(0, n.Required));
        Assert.Throws<ArgumentException>(() => Apply(done, "bookings/a/complete"));
        Assert.Throws<ArgumentException>(() => Apply(done, "bookings/a/cancel"));
        Assert.Throws<ArgumentException>(() => Apply(done, "bookings", new { booking = Lesson }));
        var repriced = Apply(done, "ingredients", new { ingredient = w.Ingredients[0] with { PackPrice = 20000 } });
        var changed = Apply(repriced, "dogs", new { dog = w.Dogs[0] with { Avoid = [] } });
        var sheet = Assert.Single(Today(changed).Sheets);
        Assert.Equal(5720, sheet.Cost);
        Assert.Equal("단호박", Assert.Single(sheet.Warnings));
        Assert.Equal(8960, Domain.RecipeCost(changed, changed.Recipes[0]));
        Assert.Equal(600, changed.Ingredients[0].Stock);
    }

    [Fact]
    public void CompletionSnapshotCannotBeForgedByClient()
    {
        var forged = Lesson with { Completion = new Sheet("a", [], 0, []) };
        var w = Apply(Data(), "bookings", new { booking = forged });
        Assert.Null(w.Bookings[0].Completion);
        Assert.Equal(400, Today(w).Needs[0].Required);
        Assert.Equal(600, Apply(w, "bookings/a/complete").Ingredients[0].Stock);
    }

    [Fact]
    public void BatchQuantityIsAppliedOnceDuringReservationAndConsumption()
    {
        var w = Apply(Data(), "batches", new { batch = Sale with { Id = "" } });
        var batch = Assert.Single(w.Batches);
        Assert.Equal(700, Domain.Reserved(w)[0].Grams);
        w = Apply(w, "batches", new { batch = batch with { Quantity = 6 } });
        Assert.Equal(1000, Domain.Reserved(w)[0].Grams);
        var done = Apply(w, $"batches/{batch.Id}/complete");
        Assert.Equal(400, done.Ingredients[0].Stock);
        Assert.Equal(425, done.Ingredients[2].Stock);
        Assert.Equal(400, Domain.Reserved(done)[0].Grams);
        Assert.Equal(0, Today(done).Needs[0].Production);
        Assert.Equal(8580, done.Batches[0].Completion!.Cost);
        Assert.Throws<ArgumentException>(() => Apply(done, $"batches/{batch.Id}/complete"));
        Assert.Throws<ArgumentException>(() => Apply(done, "batches", new { batch }));
        var cancelled = Apply(w, $"batches/{batch.Id}/cancel");
        Assert.Equal(w.Ingredients, cancelled.Ingredients);
        Assert.Equal(400, Domain.Reserved(cancelled)[0].Grams);
        Assert.Throws<ArgumentException>(() => Apply(cancelled, $"batches/{batch.Id}/complete"));
    }

    [Fact]
    public void RecipeUpdatesAreAppendOnlyAndPinnedToExistingBookings()
    {
        var w = Data();
        var old = w.Recipes[0];
        var next = Apply(w, "recipes", new { recipe = old with { Parts = [new("chicken", 100)] } });
        Assert.Equal(2, w.Recipes.Count);
        Assert.Equal(3, next.Recipes.Count);
        Assert.Equal(2, next.Recipes[^1].Version);
        Assert.Equal(old, next.Recipes[0]);
        Assert.Equal(400, Today(next).Needs[0].Required);
        var costs = Domain.RecipeCosts(next);
        Assert.Equal(5720, costs["bowl@1"]);
        Assert.Equal(1190, costs["bowl@2"]);
        Assert.Throws<ArgumentException>(() => Apply(next, "recipes", new { recipe = old }));
        Assert.Throws<ArgumentException>(() => Apply(next, "bookings", new { booking = Lesson with { Id = "" } }));
        var edited = Apply(next, "bookings", new { booking = Lesson with { Staff = "직원" } });
        Assert.Equal(400, Today(edited).Needs[0].Required);
        var newLesson = Lesson with { Id = "", Menus = [new("bowl", 2, 1)] };
        var both = Apply(edited, "bookings", new { booking = newLesson });
        Assert.Equal(500, Today(both).Needs[0].Required);
        Assert.Equal(5720 + 1190, Today(both).Cost);
        Assert.Equal(600, Apply(both, "bookings/a/complete").Ingredients[0].Stock);
    }

    [Fact]
    public void ReceiveReconcilesIncomingWithoutDoubleCounting()
    {
        var w = Stock(Stock(Data(), "count", 25), "incoming", 200);
        var partial = Stock(w, "receive", 50);
        Assert.Equal(75, partial.Ingredients[0].Stock);
        Assert.Equal(150, partial.Ingredients[0].Incoming);
        Assert.Equal(Today(w).Needs[0], Today(partial).Needs[0]);
        var over = Stock(partial, "receive", 200);
        Assert.Equal(0, over.Ingredients[0].Incoming);
        Assert.Equal(275, over.Ingredients[0].Stock);
        Assert.Equal(225, Today(over).Needs[0].Shortage);
        var discarded = Stock(over, "discard", 275);
        Assert.Equal(0, discarded.Ingredients[0].Stock);
        Assert.Equal(0, Stock(w, "count", 0).Ingredients[0].Stock);
        Assert.Equal(0, Stock(w, "incoming", 0).Ingredients[0].Incoming);
    }

    [Fact]
    public void NewIngredientRecipeDogAndBookingAreLinkedByGeneratedIds()
    {
        var w = Data();
        w = Apply(w, "ingredients", new { ingredient = w.Ingredients[0] with { Id = "", Name = "  오리 " } });
        var ingredient = w.Ingredients[^1];
        Assert.Equal("오리", ingredient.Name);
        Assert.NotEmpty(ingredient.Id);
        w = Apply(w, "recipes", new { recipe = new Recipe("", 100, "오리 화식", "", [new(ingredient.Id, 200)]) });
        var recipe = w.Recipes[^1];
        Assert.Equal(1, recipe.Version);
        w = Apply(w, "dogs", new { dog = w.Dogs[0] with { Id = "", Name = "두부", Avoid = [ingredient.Id] } });
        var dog = w.Dogs[^1];
        w = Apply(w, "bookings", new { booking = Lesson with { Id = "", DogId = dog.Id, Menus = [new(recipe.Id, 1, 2)] } });
        Assert.Equal(400, Today(w).Needs[^1].Required);
        Assert.Equal("오리", Assert.Single(Today(w).Sheets[^1].Warnings));
        w = Stock(w, "incoming", 250, ingredient.Id);
        Assert.Throws<ArgumentException>(() => Apply(w, "ingredients",
            new { ingredient = ingredient with { Name = "오리고기" } }));
        w = Apply(w, "ingredients", new { ingredient = ingredient with { Stock = 0, Incoming = 0, PackPrice = 5000 } });
        Assert.Equal(1000, w.Ingredients[^1].Stock);
        Assert.Equal(250, w.Ingredients[^1].Incoming);
        Assert.Equal("오리", Assert.Single(Today(w).Sheets[^1].Warnings));
    }
}
