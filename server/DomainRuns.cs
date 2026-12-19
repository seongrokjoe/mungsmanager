using System.Globalization;

namespace Mungs;

public static partial class Domain
{
    internal static string InferCategory(string name)
    {
        bool Has(params string[] terms) => terms.Any(t => name.Contains(t, StringComparison.Ordinal));
        if (Has("닭", "소", "돼지", "오리", "양고기", "연어", "생선", "고기", "육", "간", "염통")) return "meat";
        if (Has("쌀", "현미", "귀리", "보리", "퀴노아", "밥", "오트")) return "grain";
        return Has("호박", "당근", "브로콜리", "고구마", "감자", "양배추", "배추", "시금치", "오이", "사과",
            "바나나", "블루베리", "딸기", "토마토", "파프리카", "비트", "케일", "완두", "애호박", "양상추",
            "수박", "배", "복숭아", "망고", "무", "상추", "버섯", "샐러리", "셀러리", "청경채") ? "vegetable" : "other";
    }

    private record NoteInput(string Id, string Date, string Text);
    private static Workshop SaveDayNote(Workshop w, NoteInput note, string actor, DateTimeOffset now)
    {
        Date(note.Date);
        var old = Previous(w.DayNotes, note.Id, n => n.Id);
        Require(w.DayNotes.Count(n => n.Date == note.Date && n.Id != note.Id) < 20, "날짜별 메모는 최대 20건입니다.");
        var saved = new DayNote(Id(note.Id), note.Date, Text(note.Text, "날짜 메모", 200), actor, now.ToOffset(TimeSpan.FromHours(9)));
        return w with { DayNotes = Put(w.DayNotes, old, saved) };
    }

    private static Workshop DeleteDayNote(Workshop w, string id)
    {
        Require(w.DayNotes.Any(n => n.Id == id), "날짜 메모를 찾을 수 없어요.");
        return w with { DayNotes = w.DayNotes.Where(n => n.Id != id).ToList() };
    }

    private record RunInput(string Id, string StartDate, string EndDate, List<ItemInput> Items,
        string? Name = null, string Note = "");
    private record ItemInput(string ProductId, int TargetQuantity, decimal Scale);
    private record ProducedInput(string ProductId, int ProducedQuantity);

    private static List<RunItem> PinItems(Workshop w, ProductionRun? old, List<ItemInput> items)
    {
        Require(items.Count is >= 1 and <= 10, "생산 제품은 1~10개를 선택해 주세요.");
        HashSet<string> seen = [];
        List<RunItem> result = [];
        foreach (var item in items)
        {
            if (item == null || !seen.Add(item.ProductId)) throw new ArgumentException("제품 누락이나 중복을 확인해 주세요.");
            Require(item.TargetQuantity is >= 1 and <= 100000 && item.Scale is >= 0.001m and <= 10000,
                "목표는 1~100000개, 배수는 0.001~10000으로 입력해 주세요.");
            var product = w.Products.SingleOrDefault(p => p.Id == item.ProductId);
            if (product is not { Active: true, RecipeId: not null, UnitsPerBatch: >= 1 and <= 100000 })
                throw new ArgumentException("레시피와 1배당 개수가 지정된 활성 제품을 선택해 주세요.");
            var pin = old?.Items.SingleOrDefault(i => i.ProductId == item.ProductId);
            var recipeId = pin?.RecipeId ?? product.RecipeId;
            var version = pin?.Version ?? w.Recipes.Where(r => r.Id == recipeId).MaxBy(r => r.Version)?.Version
                ?? throw new ArgumentException("제품 레시피를 찾을 수 없어요.");
            var units = pin?.UnitsPerBatch ?? product.UnitsPerBatch.Value;
            result.Add(new(item.ProductId, recipeId, version, units, item.TargetQuantity, item.Scale,
                (int)decimal.Floor(item.Scale * units)));
        }
        return result;
    }

    private static Workshop SaveRun(Workshop w, RunInput input)
    {
        var old = Previous(w.ProductionRuns, input.Id, r => r.Id);
        if (old != null) CheckPlanned(old.Status);
        var start = Date(input.StartDate);
        Require(Date(input.EndDate).DayNumber - start.DayNumber is >= 0 and < 14, "생산 기간은 시작일부터 최대 14일입니다.");
        var saved = new ProductionRun(Id(input.Id), Text(input.Name ?? $"{start.Month}월 생산", "생산명", 60),
            input.StartDate, input.EndDate, "planned", PinItems(w, old, input.Items), Text(input.Note, "생산 메모", 1000, true));
        return w with { ProductionRuns = Put(w.ProductionRuns, old, saved) };
    }

    private static Workshop CloseRun(Workshop w, string id, bool complete, List<ProducedInput>? actual, string actor, DateTimeOffset now)
    {
        var run = Previous(w.ProductionRuns, id, r => r.Id) ?? throw new ArgumentException("생산 기간을 선택해 주세요.");
        CheckPlanned(run.Status);
        if (!complete)
            return w with { ProductionRuns = Put(w.ProductionRuns, run, run with { Status = "cancelled" }) };
        if (actual != null)
            Require(actual.Count == run.Items.Count && actual.All(a => a != null && a.ProducedQuantity >= 0)
                && run.Items.All(i => actual.Count(a => a.ProductId == i.ProductId) == 1), "제품별 실제 생산 개수를 확인해 주세요.");
        var items = run.Items.Select(i => i with
        {
            ProducedQuantity = actual?.Single(a => a.ProductId == i.ProductId).ProducedQuantity ?? i.ExpectedQuantity
        }).ToList();
        var sheet = new Kitchen(w).Weigh(run);
        var saved = run with { Status = "completed", Items = items, Completion = sheet, CompletedAt = now.ToOffset(TimeSpan.FromHours(9)) };
        var lots = items.Select(i => new FinishedLot(Id(""), i.ProductId, w.Products.Single(p => p.Id == i.ProductId).Name,
            run.EndDate, i.ProducedQuantity!.Value, i.ProducedQuantity.Value, null, run.Id));
        return Consume(w, sheet, actor, batchId: run.Id) with
        {
            ProductionRuns = Put(w.ProductionRuns, run, saved), FinishedLots = [..w.FinishedLots, ..lots]
        };
    }

    private static ItemInput ParsePreviewItem(string entry)
    {
        var fields = entry.Split(':');
        if (fields.Length != 3 ||
            !int.TryParse(fields[1], NumberStyles.None, CultureInfo.InvariantCulture, out var target) ||
            !decimal.TryParse(fields[2], NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var scale))
            throw new ArgumentException("제품ID:목표:배수 형식을 확인해 주세요.");
        return new(fields[0], target, scale);
    }

    public record RunNeed(string IngredientId, string Category, decimal Required, decimal Stock,
        decimal Incoming, decimal ReservedBefore, decimal Shortage);

    public static object PreviewRun(Workshop w, DateOnly today, string? runId, string? startDate, string? items, bool staff)
    {
        var run = Previous(w.ProductionRuns, runId ?? "", r => r.Id);
        var start = Date(startDate is null or "" ? run?.StartDate ?? DayKey(today) : startDate);
        var selected = string.IsNullOrEmpty(items) ? run?.Items : PinItems(w, run, items.Split(',').Select(ParsePreviewItem).ToList());
        if (selected == null) throw new ArgumentException("생산할 제품을 선택해 주세요.");
        var kitchen = new Kitchen(w);
        var sheet = string.IsNullOrEmpty(items) && run?.Completion != null ? run.Completion :
            kitchen.WeighRun(runId ?? "", selected);
        var needs = RunNeeds(w, today, runId, start, sheet);
        var cost = staff ? 0 : sheet.Cost;
        var amount = staff ? 0 : Purchasing.Plan(InitializeCatalog(w), [], needs.Select(n =>
            new Need(n.IngredientId, 0, n.Required, n.Required, n.Shortage, 0, 0)).ToList(), cost).Amount;
        return RunPreview(selected, sheet, needs, cost, amount);
    }

    private static List<RunNeed> RunNeeds(Workshop w, DateOnly today, string? runId, DateOnly start, Sheet sheet)
    {
        var reservations = new Dictionary<string, decimal>();
        if (start > today)
        {
            var others = w with { ProductionRuns = w.ProductionRuns.Where(r => r.Id != runId).ToList() };
            reservations = Calculate(others, DayKey(today), DayKey(start.AddDays(-1))).Needs.ToDictionary(n => n.IngredientId, n => n.Required);
        }
        var ingredients = w.Ingredients.ToDictionary(i => i.Id);
        return sheet.RawParts.Select(part =>
        {
            var i = ingredients[part.IngredientId];
            var before = reservations.GetValueOrDefault(i.Id);
            var shortage = Math.Max(0, part.Grams + before + i.Safety - i.Stock - i.Incoming);
            return new RunNeed(i.Id, i.Category, part.Grams, i.Stock, i.Incoming, before, shortage);
        }).ToList();
    }

    private static object RunPreview(List<RunItem> selected, Sheet sheet, List<RunNeed> needs, decimal cost, decimal amount)
    {
        return new
        {
            items = selected.Select(i =>
            {
                var exactScale = (decimal)i.TargetQuantity / i.UnitsPerBatch;
                decimal[] scales = [decimal.Floor(exactScale * 2) / 2, decimal.Ceiling(exactScale * 2) / 2, decimal.Ceiling(exactScale)];
                return new
                {
                    i.ProductId, i.RecipeId, i.Version, i.UnitsPerBatch, i.TargetQuantity, i.Scale, i.ExpectedQuantity,
                    surplus = i.ExpectedQuantity - i.TargetQuantity, exactScale,
                    suggestions = scales.Where(s => s > 0).Distinct().Select(scale => new { scale, quantity = decimal.Floor(scale * i.UnitsPerBatch) })
                };
            }),
            sheet = new { sheet.Parts, sheet.RawParts, cost }, needs, cost, amount
        };
    }
}
