using System.Globalization;

namespace Mungs;

public static partial class Domain
{
    public static decimal RecipeCost(Workshop w, Recipe recipe) => new Kitchen(w).Cost(recipe);

    public record Earlier(string From, int Count, List<Part> Shortages);

    // Expose a separate cumulative forecast without changing the selected dates' weighing sheets.
    public static Earlier? Forecast(Workshop w, string from, string to)
    {
        var dates = w.Bookings.Where(b => b.Status == "planned").Select(b => b.Date)
            .Concat(w.Batches.Where(b => b.Status == "planned").Select(b => b.Date))
            .Concat(w.ProductionRuns.Where(r => r.Status == "planned").Select(r => r.EndDate))
            .Where(d => string.CompareOrdinal(d, from) < 0).Order(StringComparer.Ordinal).ToArray();
        if (dates.Length == 0) return null;
        var combined = Calculate(w, dates[0], to);
        return new Earlier(dates[0], dates.Length, combined.Needs.Where(n => n.Shortage > 0)
            .Select(n => new Part(n.IngredientId, n.Shortage)).ToList());
    }

    public static Dictionary<string, decimal> RecipeCosts(Workshop w)
    {
        var kitchen = new Kitchen(w);
        return w.Recipes.ToDictionary(r => $"{r.Id}@{r.Version}", kitchen.Cost);
    }

    public static Dictionary<string, decimal> RecipeWeights(Workshop w) =>
        w.Recipes.ToDictionary(r => $"{r.Id}@{r.Version}", r => r.Parts.Sum(p => p.Grams) * r.Yield);

    // 수업과 판매 생산 모두 같은 계량 규칙을 사용한다.
    // 완료된 건은 계량표만 열람할 수 있고 앞으로의 소요량에 포함하지 않는다.
    public static Plan Calculate(Workshop w, string from, string to)
    {
        Require(Date(from) <= Date(to), "조회 시작일은 종료일보다 늦을 수 없어요.");
        bool InRange(string date) => string.CompareOrdinal(date, from) >= 0 && string.CompareOrdinal(date, to) <= 0;

        var kitchen = new Kitchen(w);
        List<Sheet> sheets = [];
        var classes = new Dictionary<string, decimal>();
        var production = new Dictionary<string, decimal>();
        decimal cost = 0;

        void Add(Sheet sheet, string status, Dictionary<string, decimal> totals)
        {
            sheets.Add(sheet);
            if (status != "planned") return;
            cost += sheet.Cost;
            foreach (var part in sheet.RawParts)
                totals[part.IngredientId] = totals.GetValueOrDefault(part.IngredientId) + part.Grams;
        }

        foreach (var b in w.Bookings.Where(b => InRange(b.Date) && b.Status != "cancelled"))
            Add(b.Completion ?? kitchen.Weigh(b), b.Status, classes);
        foreach (var b in w.Batches.Where(b => InRange(b.Date) && b.Status != "cancelled"))
            Add(b.Completion ?? kitchen.Weigh(b), b.Status, production);
        foreach (var run in w.ProductionRuns.Where(r => r.Status != "cancelled" &&
            string.CompareOrdinal(r.StartDate, to) <= 0 && string.CompareOrdinal(r.EndDate, from) >= 0))
            Add(run.Completion ?? kitchen.Weigh(run), run.Status, production);

        var needs = w.Ingredients.Select(i =>
        {
            var lessons = classes.GetValueOrDefault(i.Id);
            var batches = production.GetValueOrDefault(i.Id);
            var grams = lessons + batches;
            var shortage = Math.Max(0, grams + i.Safety - i.Stock - i.Incoming);
            return new Need(i.Id, lessons, batches, grams, shortage, 0, 0);
        }).ToList();
        return Purchasing.Plan(InitializeCatalog(w), sheets, needs, cost);
    }

    public static List<Part> Reserved(Workshop w)
    {
        var kitchen = new Kitchen(w);
        var classes = w.Bookings.Where(b => b.Status == "planned")
            .SelectMany(b => kitchen.Parts(b.Menus, 1));
        var production = w.Batches.Where(b => b.Status == "planned")
            .SelectMany(b => kitchen.Parts(b.Menus, b.Quantity));
        var runs = w.ProductionRuns.Where(r => r.Status == "planned").SelectMany(r => kitchen.Parts(r.Menus, 1));
        return Merge(classes.Concat(production).Concat(runs));
    }

    private static List<Part> Merge(IEnumerable<Part> parts) =>
        parts.GroupBy(p => p.IngredientId)
             .Select(group => new Part(group.Key, group.Sum(p => p.Grams))).ToList();

    private sealed class Kitchen(Workshop w)
    {
        private readonly Dictionary<(string, int), Recipe> recipes =
            w.Recipes.ToDictionary(r => (r.Id, r.Version));
        private readonly Dictionary<string, Ingredient> ingredients = w.Ingredients.ToDictionary(i => i.Id);
        private readonly Dictionary<string, Dog> dogs = w.Dogs.ToDictionary(d => d.Id);

        private IEnumerable<Part> Scale(Menu m, int quantity) =>
            recipes[(m.RecipeId, m.Version)].Parts
                .Select(part => part with { Grams = part.Grams * m.Scale * quantity });

        private Part Raw(Part part)
        {
            var loss = ingredients[part.IngredientId].Loss;
            // 반복 소수도 보유량 상한(1억 g)까지 더하고 뺄 때 자릿수를 잃지 않도록 한다.
            return loss == 0 ? part : part with { Grams = decimal.Round(part.Grams / (1 - loss), 18) };
        }

        public IEnumerable<Part> Parts(List<Menu> menus, int quantity) =>
            Merge(menus.SelectMany(m => Scale(m, quantity))).Select(Raw);

        public Sheet Weigh(Booking b) => Weigh(b.Id, b.Menus, 1, dogs[b.DogId]);
        public Sheet Weigh(Batch b) => Weigh(b.Id, b.Menus, b.Quantity);
        public Sheet Weigh(ProductionRun run) => Weigh(run.Id, run.Menus, 1);
        public Sheet WeighRun(string id, List<RunItem> items) =>
            Weigh(id, items.Select(i => new Menu(i.RecipeId, i.Version, i.Scale)).ToList(), 1);
        public decimal Cost(Recipe recipe) =>
            Weigh(recipe.Id, [new(recipe.Id, recipe.Version, 1)], 1).Cost;

        private Sheet Weigh(string id, List<Menu> menus, int quantity, Dog? dog = null)
        {
            var byMenu = menus.Select(m => Scale(m, quantity).ToList()).ToList();
            var parts = Merge(byMenu.SelectMany(menu => menu));
            var raw = parts.Select(Raw).ToList();
            List<string> warnings = [];
            decimal cost = 0;
            foreach (var part in raw)
            {
                var ingredient = ingredients[part.IngredientId];
                cost += part.Grams * ingredient.PackPrice / ingredient.PackGrams;
                if (dog?.Allergies.Contains(ingredient.Id) == true) warnings.Add($"알레르기 · {ingredient.Name}");
                else if (dog?.Avoid.Contains(ingredient.Id) == true) warnings.Add(ingredient.Name);
            }
            if (!string.IsNullOrWhiteSpace(dog?.MedicalNote)) warnings.Add("질환 메모 확인 필요");
            // 단가를 먼저 반올림하지 않고 계량표 한 건의 합계만 원 단위로 반올림한다.
            return new(id, parts, decimal.Round(cost, 0, MidpointRounding.AwayFromZero), warnings, byMenu)
            {
                RawParts = raw,
                RawByMenu = byMenu.Select(menu => menu.Select(Raw).ToList()).ToList()
            };
        }
    }

    private static DateOnly Date(string value)
    {
        Require(value is { Length: 10 }, "날짜를 확인해 주세요.");
        Require(DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None,
            out var date), "날짜를 확인해 주세요.");
        return date;
    }

    private static void Require(bool ok, string message)
    {
        if (!ok) throw new ArgumentException(message);
    }
}
