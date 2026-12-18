using System.Text.Json;

namespace Mungs;

public record IngredientNutrition(string Source, string Basis, Nutrients Per100g);

public record Nutrients(decimal EnergyKcal, decimal? MoistureG, decimal ProteinG, decimal FatG,
    decimal NfeG, decimal FiberG, decimal AshG, decimal CalciumMg, decimal PhosphorusMg)
{
    // 중간 계산은 반올림하지 않는다. 수분은 완성품 추정이 불가능할 때만 null이다.
    internal Nutrients Portion(decimal grams, decimal basis)
    {
        decimal For(decimal amount) => amount * grams / basis;
        return new(For(EnergyKcal), MoistureG is decimal water ? For(water) : null,
            For(ProteinG), For(FatG), For(NfeG), For(FiberG), For(AshG), For(CalciumMg), For(PhosphorusMg));
    }

    internal Nutrients Plus(Nutrients other) => new(EnergyKcal + other.EnergyKcal, MoistureG + other.MoistureG,
        ProteinG + other.ProteinG, FatG + other.FatG, NfeG + other.NfeG, FiberG + other.FiberG,
        AshG + other.AshG, CalciumMg + other.CalciumMg, PhosphorusMg + other.PhosphorusMg);

    internal Nutrients Display()
    {
        static decimal Round(decimal value) => decimal.Round(value, 3, MidpointRounding.AwayFromZero);
        return new(Round(EnergyKcal), MoistureG is decimal water ? Round(water) : null,
            Round(ProteinG), Round(FatG), Round(NfeG), Round(FiberG), Round(AshG), Round(CalciumMg), Round(PhosphorusMg));
    }
}

public record NutritionMenu(string RecipeId, int Version, string Name, decimal Scale, decimal Yield,
    decimal InputGrams, decimal CookedGrams);
public record NutritionIngredient(string IngredientId, string Name, decimal RawGrams, decimal InputGrams,
    IngredientNutrition? Nutrition);
public record MissingIngredient(string IngredientId, string Name, decimal InputGrams, decimal WeightPercent);
public record NutritionReport(List<NutritionMenu> Menus, List<NutritionIngredient> Ingredients,
    decimal RawGrams, decimal InputGrams, decimal CookedGrams, Nutrients? RawTotal, Nutrients? Total,
    Nutrients? Per100g, decimal? FeedGrams, Nutrients? PerFeed, decimal? ProteinDmPercent, decimal? FatDmPercent,
    decimal? CalciumPhosphorusRatio, decimal CoveragePercent, List<MissingIngredient> MissingIngredients,
    List<string> Limitations);

public static partial class Domain
{
    public static Workshop ApplyIngredient(Workshop w, JsonElement body, string actor, DateTimeOffset now)
    {
        var next = Apply(w, "ingredients", body, actor, now: now);
        var input = body.GetProperty("ingredient");
        var id = input.GetProperty("id").GetString();
        var saved = id == "" ? next.Ingredients[^1] : next.Ingredients.Single(i => i.Id == id);
        if (!input.TryGetProperty("nutrition", out _))
        {
            // 구버전 재고 화면에서 가격 등을 편집해도 영양 정보를 지우지 않는다.
            var existing = w.Ingredients.FirstOrDefault(i => i.Id == id)?.Nutrition;
            if (existing == null) return next;
            return next with { Ingredients = Put(next.Ingredients, saved, saved with { Nutrition = existing }) };
        }
        if (saved.Nutrition is not { } nutrition) return next;
        var source = Text(nutrition.Source, "영양 정보 출처", 200);
        Require(nutrition.Basis is "raw" or "cooked", "영양 정보의 기준 상태를 확인해 주세요.");
        var n = nutrition.Per100g;
        Require(n.EnergyKcal is >= 0 and <= 900, "100g당 에너지는 0~900kcal로 입력해 주세요.");
        Require(n.MoistureG is >= 0 and <= 100 && n.ProteinG >= 0 && n.FatG >= 0 &&
            n.NfeG >= 0 && n.FiberG >= 0 && n.AshG >= 0 &&
            n.MoistureG + n.ProteinG + n.FatG + n.NfeG + n.FiberG + n.AshG <= 100,
            "성분은 0 이상, 수분·조단백·조지방·NFE·조섬유·회분 합계는 100g 이하로 입력해 주세요.");
        Require(n.CalciumMg >= 0 && n.PhosphorusMg >= 0 && n.CalciumMg + n.PhosphorusMg <= n.AshG * 1000,
            "칼슘과 인은 0 이상이며 합계가 회분 중량을 넘을 수 없어요. mg 단위를 확인해 주세요.");
        var normalized = saved with { Nutrition = nutrition with { Source = source } };
        return next with { Ingredients = Put(next.Ingredients, saved, normalized) };
    }

    public static NutritionReport RecipeNutrition(Workshop w, string id, int version, decimal scale = 1, decimal? feed = null)
    {
        Measure(scale, "배수");
        return AnalyzeNutrition(w, [new(id, version, scale)], feed, null);
    }

    public static NutritionReport BookingNutrition(Workshop w, string id, decimal? feed = null)
    {
        var booking = w.Bookings.SingleOrDefault(b => b.Id == id)
            ?? throw new ArgumentException("예약을 찾을 수 없어요.");
        return AnalyzeNutrition(w, booking.Menus, feed, booking.Completion);
    }

    private static NutritionReport AnalyzeNutrition(Workshop w, List<Menu> selection, decimal? feed, Sheet? completion)
    {
        if (feed.HasValue) Measure(feed.Value, "급여량");
        var recipes = w.Recipes.ToDictionary(r => (r.Id, r.Version));
        var ingredients = w.Ingredients.ToDictionary(i => i.Id);
        List<NutritionMenu> menus = [];
        List<Part> parts = [];
        foreach (var menu in selection)
        {
            if (!recipes.TryGetValue((menu.RecipeId, menu.Version), out var recipe))
                throw new ArgumentException("레시피와 버전을 확인해 주세요.");
            var grams = recipe.Parts.Sum(p => p.Grams) * menu.Scale;
            menus.Add(new(recipe.Id, recipe.Version, recipe.Name, menu.Scale, recipe.Yield, grams, grams * recipe.Yield));
            parts.AddRange(recipe.Parts.Select(p => p with { Grams = p.Grams * menu.Scale }));
        }

        // v3 계량표와 동일한 합산·손실률 규칙. 손질 폐기분은 급여량에 포함하지 않는다.
        var raw = (completion?.RawParts ?? new Kitchen(w).Parts(selection, 1)).ToDictionary(p => p.IngredientId);
        var inputGrams = menus.Sum(m => m.InputGrams);
        var cookedGrams = menus.Sum(m => m.CookedGrams);
        List<NutritionIngredient> lines = [];
        List<MissingIngredient> missing = [];
        Nutrients? total = null, rawTotal = null;
        static decimal Round(decimal value) => decimal.Round(value, 2, MidpointRounding.AwayFromZero);
        foreach (var part in Merge(parts))
        {
            var ingredient = ingredients[part.IngredientId];
            var rawGrams = raw[ingredient.Id].Grams;
            lines.Add(new(ingredient.Id, ingredient.Name, rawGrams, part.Grams, ingredient.Nutrition));
            if (ingredient.Nutrition is not { } nutrition)
            {
                missing.Add(new(ingredient.Id, ingredient.Name, part.Grams, Round(part.Grams * 100 / inputGrams)));
                continue;
            }
            var netValues = nutrition.Per100g.Portion(part.Grams, 100);
            var rawValues = nutrition.Per100g.Portion(rawGrams, 100);
            total = total?.Plus(netValues) ?? netValues;
            rawTotal = rawTotal?.Plus(rawValues) ?? rawValues;
        }

        List<string> limitations = ["조리 중 영양 손실 미반영", "권장 식단 판정 아님"];
        if (lines.Any(l => l.Nutrition?.Source == "가상 예시")) limitations.Add("가상 예시 값 포함");
        if (completion != null) limitations.Add("완료 당시 계량표와 현재 재료 영양 정보 사용");
        decimal coverage = 100;
        decimal? proteinDm = null, fatDm = null, calciumPhosphorus = null;
        var cooked = total;
        if (missing.Count > 0)
        {
            // 표시 반올림으로 일부 누락이 전체 누락 또는 전체 등록으로 보이지 않게 한다.
            coverage = total == null ? 0 :
                Math.Clamp(Round((inputGrams - missing.Sum(m => m.InputGrams)) * 100 / inputGrams), 0.01m, 99.99m);
            limitations.Add("영양 정보 누락으로 합계와 환산값이 과소 추정됨");
            if (total == null) limitations.Add("영양 정보가 없어 계산 불가");
            else cooked = total with { MoistureG = null };
        }
        else if (total != null)
        {
            var dry = inputGrams - total.MoistureG!.Value;
            if (dry > 0)
            {
                proteinDm = Round(total.ProteinG * 100 / dry);
                fatDm = Round(total.FatG * 100 / dry);
            }
            else limitations.Add("건물 중량이 0g이므로 건물 기준 비율 계산 불가");
            if (total.PhosphorusMg > 0)
                calciumPhosphorus = Round(total.CalciumMg / total.PhosphorusMg);
            else limitations.Add("인 함량이 0mg이므로 칼슘과 인의 비율 계산 불가");
            cooked = total with { MoistureG = cookedGrams >= dry ? cookedGrams - dry : null };
            if (cookedGrams < dry) limitations.Add("완성 중량이 건물 중량보다 작아 성분 농도와 수율 확인 필요");
            else if (menus.Any(m => m.Yield != 1)) limitations.Add("조리 중 중량 변화는 수분 변화로 가정");
        }

        return new(menus, lines, lines.Sum(l => l.RawGrams), inputGrams, cookedGrams,
            rawTotal?.Display(), total?.Display(), cooked?.Portion(100, cookedGrams).Display(), feed,
            feed is decimal gramsToFeed ? cooked?.Portion(gramsToFeed, cookedGrams).Display() : null,
            proteinDm, fatDm, calciumPhosphorus, coverage, missing, limitations);
    }
}
