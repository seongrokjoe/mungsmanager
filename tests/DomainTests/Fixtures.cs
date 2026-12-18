using System.Text.Json;
using Mungs;

namespace DomainTests;

public abstract class Fixtures
{
    protected const string Day = "2026-12-31";
    protected const string Next = "2027-01-01";
    protected static readonly Booking Lesson = new("a", Day, "10:00", "dog", "대표", "", "planned", [new("bowl", 1, 1)]);
    protected static readonly Batch Sale = new("b", Day, "화식", 3, "planned", [new("bowl", 1, 0.25m)]);

    protected static Workshop Data() => new(
        [
            new("chicken", "닭가슴살", 1000, 100, 0, 1000, 11900, "가상 축산", "냉동"),
            new("pumpkin", "단호박", 500, 25, 0, 500, 3500, "가상 농장", "냉장"),
            new("carrot", "당근", 500, 0, 0, 500, 2600, "가상 농장", "냉장")
        ],
        [
            new("bowl", 1, "화식", "", [new("chicken", 400), new("pumpkin", 100), new("carrot", 50)]),
            new("ball", 1, "채소볼", "", [new("pumpkin", 50), new("carrot", 20)])
        ],
        [new("dog", "가상 고객", "봄이", "", 4.2m, ["pumpkin"], "")],
        [Lesson],
        []);

    protected static Workshop Apply(Workshop w, string action, object? body = null) =>
        Domain.Apply(w, action, JsonSerializer.SerializeToElement(body ?? new { }, JsonSerializerOptions.Web));

    protected static Workshop Stock(Workshop w, string kind, decimal grams, string ingredientId = "chicken") =>
        Apply(w, "stock", new { ingredientId, kind, grams });

    protected static Plan Today(Workshop w) => Domain.Calculate(w, Day, Day);
}
