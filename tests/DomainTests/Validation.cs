using System.Text.Json;
using Mungs;

namespace DomainTests;

public class Validation : Fixtures
{
    [Theory]
    [InlineData("bogus", "{}")]
    [InlineData("bookings", "null")]
    [InlineData("bookings", "{}")]
    [InlineData("bookings", "{\"booking\":null}")]
    [InlineData("bookings", "{\"booking\":{}}")]
    [InlineData("bookings", "{\"booking\":{\"id\":null}}")]
    [InlineData("bookings//complete", "{}")]
    [InlineData("batches//cancel", "{}")]
    [InlineData("bookings/missing/cancel", "{}")]
    [InlineData("stock", "{\"ingredientId\":\"carrot\",\"kind\":\"count\"}")]
    [InlineData("stock", "{\"ingredientId\":\"\",\"kind\":\"receive\",\"grams\":15}")]
    [InlineData("stock", "{\"ingredientId\":\"carrot\",\"kind\":\"count\",\"grams\":null}")]
    [InlineData("stock", "{\"ingredientId\":\"carrot\",\"kind\":\"count\",\"grams\":0,\"grams\":60}")]
    [InlineData("stock", "{\"ingredientId\":\"carrot\",\"kind\":\"count\",\"grams\":1e1000}")]
    public void BadPayloadsDoNotWriteDefaults(string action, string payload)
    {
        using var document = JsonDocument.Parse(payload);
        Assert.Throws<ArgumentException>(() => Domain.Apply(Data(), action, document.RootElement));
    }

    [Theory]
    [InlineData("invalid", 1)]
    [InlineData("receive", -1)]
    [InlineData("receive", 0)]
    [InlineData("receive", 100000000)]
    [InlineData("discard", 0)]
    [InlineData("discard", 1001)]
    [InlineData("incoming", -100)]
    [InlineData("count", -1)]
    public void BadStockAdjustments(string kind, int grams) =>
        Assert.Throws<ArgumentException>(() => Stock(Data(), kind, grams));

    [Fact]
    public void BadBookings()
    {
        Booking[] invalid =
        [
            Lesson with { DogId = "unknown" },
            Lesson with { Id = "not-found" },
            Lesson with { Id = null! },
            Lesson with { Date = "2026-04-31" },
            Lesson with { Date = "2026-12-31\0" },
            Lesson with { Time = "24:00" },
            Lesson with { Time = "10:00\0" },
            Lesson with { Staff = " " },
            Lesson with { Note = new string('x', 1001) },
            Lesson with { Status = "completed" },
            Lesson with { Menus = [] },
            Lesson with { Menus = null! },
            Lesson with { Menus = [null!] },
            Lesson with { Menus = [new("bowl", 1, 0)] },
            Lesson with { Menus = [new("bowl", 1, -0.1m)] },
            Lesson with { Menus = [new("bowl", 1, 1.1234m)] },
            Lesson with { Menus = [new("bowl", 1, 1), new("bowl", 1, 1)] },
            Lesson with { Menus = [new("unknown", 1, 1)] },
            Lesson with { Menus = [new("ball", 10, 1)] },
            Lesson with { Menus = [new("bowl", 10, 1)] }
        ];
        foreach (var booking in invalid)
            Assert.Throws<ArgumentException>(() => Apply(Data(), "bookings", new { booking }));
    }

    [Fact]
    public void BadBatches()
    {
        Batch[] invalid =
        [
            Sale with { Id = "", Quantity = 0 },
            Sale with { Id = "", Quantity = -2 },
            Sale with { Id = "", Quantity = int.MaxValue, Menus = [new("ball", 1, 100000000)] },
            Sale with { Id = "", Name = " " },
            Sale with { Id = "", Status = "cancelled" }
        ];
        foreach (var batch in invalid)
            Assert.Throws<ArgumentException>(() => Apply(Data(), "batches", new { batch }));
    }

    [Fact]
    public void ValidateMonthlyProductionWhenCombiningBatches()
    {
        var large = Sale with { Id = "", Quantity = int.MaxValue, Menus = [new("ball", 1, 0.001m)] };
        var w = Apply(Data(), "batches", new { batch = large });
        Assert.Throws<ArgumentException>(() => Apply(w, "batches", new { batch = Sale with { Id = "" } }));
        Assert.Equal(2, Apply(w, "batches", new { batch = Sale with { Id = "", Date = Next } }).Batches.Count);
        Assert.Single(Apply(w, "batches", new { batch = w.Batches[0] }).Batches);
    }

    [Fact]
    public void BadRecipes()
    {
        var r = Data().Recipes[0];
        Recipe[] invalid =
        [
            r with { Name = " " },
            r with { Parts = [] },
            r with { Parts = [null!] },
            r with { Parts = [new("chicken", 0)] },
            r with { Parts = [new("chicken", 100), new("chicken", 200)] },
            r with { Parts = [new("unknown", 100)] }
        ];
        foreach (var recipe in invalid)
            Assert.Throws<ArgumentException>(() => Apply(Data(), "recipes", new { recipe }));
    }

    [Fact]
    public void BadIngredients()
    {
        var i = Data().Ingredients[0];
        Ingredient[] invalid =
        [
            i with { Id = "" },
            i with { Id = "", Name = "참치", Stock = -1 },
            i with { Id = "", Name = "참치", Incoming = -1 },
            i with { Safety = -1 },
            i with { PackPrice = -1 },
            i with { PackPrice = 100.5m },
            i with { PackGrams = 0 },
            i with { PackGrams = 10.0001m }
        ];
        foreach (var ingredient in invalid)
            Assert.Throws<ArgumentException>(() => Apply(Data(), "ingredients", new { ingredient }));
    }

    [Fact]
    public void BadProfile()
    {
        var d = Data().Dogs[0];
        Dog[] invalid = [d with { Owner = "" }, d with { Weight = -5 }, d with { Avoid = ["unknown"] }];
        foreach (var dog in invalid)
            Assert.Throws<ArgumentException>(() => Apply(Data(), "dogs", new { dog }));
    }
}
