namespace Mungs;

public static partial class Domain
{
    public record Stockout(string IngredientId, string? SafetyDate, string? StockoutDate);

    public static List<Stockout> Stockouts(Workshop w)
    {
        var kitchen = new Kitchen(w);
        var daily = w.Bookings.Where(b => b.Status == "planned")
            .Select(b => (b.Date, Parts: kitchen.Parts(b.Menus, 1)))
            .Concat(w.Batches.Where(b => b.Status == "planned")
                .Select(b => (b.Date, Parts: kitchen.Parts(b.Menus, b.Quantity))))
            .Concat(w.ProductionRuns.Where(r => r.Status == "planned")
                .Select(r => (Date: r.StartDate, Parts: kitchen.Parts(r.Menus, 1))))
            .GroupBy(b => b.Date)
            .OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => (Date: g.Key, Parts: Merge(g.SelectMany(b => b.Parts))))
            .ToList();

        return w.Ingredients.Select(i =>
        {
            // Incoming은 입고 날짜 정보가 없으므로 현재 보유량으로 간주한다.
            decimal remaining = i.Stock + i.Incoming;
            string? safetyDate = null;
            string? stockoutDate = null;
            foreach (var day in daily)
            {
                remaining -= day.Parts.Where(p => p.IngredientId == i.Id).Sum(p => p.Grams);
                if (remaining < i.Safety) safetyDate ??= day.Date;
                if (remaining < 0) stockoutDate ??= day.Date;
            }
            return new Stockout(i.Id, safetyDate, stockoutDate);
        }).ToList();
    }
}
