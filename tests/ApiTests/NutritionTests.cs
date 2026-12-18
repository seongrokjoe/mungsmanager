using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string RecipeAnalysis = "/api/recipes/chicken-bowl/nutrition?version=1";
    private const string ClassAnalysis = "/api/bookings/class-1/nutrition";

    [Fact]
    public async Task StaffCanInspectExampleNutritionButCannotSaveIt()
    {
        using var anonymous = host.CreateClient();
        await Check(await anonymous.GetAsync(RecipeAnalysis), Unauthorized);
        await Check(await anonymous.GetAsync(ClassAnalysis), Unauthorized);
        using var staff = await SignedIn("staff");
        var state = await Read(staff);
        Assert.All(state.Workshop.Ingredients, item => Assert.Equal("가상 예시", item.Nutrition!.Source));
        var report = await staff.GetFromJsonAsync<NutritionReport>(RecipeAnalysis + "&scale=2&feed=50");
        Assert.Equal(1100, report!.InputGrams);
        Assert.Equal(1086, report.Total!.EnergyKcal);
        Assert.Equal(49.364m, report.PerFeed!.EnergyKcal);
        Assert.Equal(100, report.CoveragePercent);
        Assert.Contains("가상 예시 값 포함", report.Limitations);
        Assert.Contains("조리 중 영양 손실 미반영", report.Limitations);
        Assert.Contains("권장 식단 판정 아님", report.Limitations);
        var booking = await staff.GetFromJsonAsync<JsonElement>(ClassAnalysis);
        Assert.Equal(2, booking.GetProperty("menus").GetArrayLength());
        Assert.Equal(1.5m, booking.GetProperty("menus")[0].GetProperty("scale").GetDecimal());
        Assert.Equal(935m, booking.GetProperty("cookedGrams").GetDecimal());
        Assert.False(booking.TryGetProperty("weight", out _));
        Assert.False(booking.TryGetProperty("cost", out _));
        Assert.Equal(JsonValueKind.Null, booking.GetProperty("perFeed").ValueKind);
        await Check(await staff.PostAsJsonAsync("/api/ingredients", new
        {
            revision = 1, requestId = "no", ingredient = state.Workshop.Ingredients[0] with { Nutrition = null }
        }), Forbidden);
        Assert.Equal(1, (await Read(staff)).Revision);
    }

    [Fact]
    public async Task BookingKeepsPinnedVersionScaleAndYieldAfterRecipeEdit()
    {
        using var client = await SignedIn();
        var state = await Read(client);
        var before = await client.GetStringAsync(ClassAnalysis);
        var recipe = state.Workshop.Recipes[0] with { Yield = 0.5m, Parts = [new("chicken", 100)] };
        await Check(await client.PostAsJsonAsync("/api/recipes",
            new { revision = 1, requestId = "version-two", recipe }), OK);
        Assert.Equal(before, await client.GetStringAsync(ClassAnalysis));
        var next = await client.GetFromJsonAsync<NutritionReport>("/api/recipes/chicken-bowl/nutrition?version=2");
        Assert.Equal(50m, next!.CookedGrams);
        Assert.Equal(240, next.Per100g!.EnergyKcal);
        Assert.Equal(550, (await client.GetFromJsonAsync<NutritionReport>(RecipeAnalysis))!.CookedGrams);
    }

    [Fact]
    public async Task NutritionCanBeSavedRetainedByLegacyEditAndCleared()
    {
        using var admin = await SignedIn("admin");
        var original = (await Read(admin)).Workshop.Ingredients[0];
        var nutrition = new IngredientNutrition(" 직접 입력 ", "cooked", new(150, 70, 20, 5, 2, 1, 2, 20, 50));
        var request = new { revision = 1, requestId = "set", ingredient = original with { Nutrition = nutrition } };
        await Check(await admin.PostAsJsonAsync("/api/ingredients", request), OK);
        await Check(await admin.PostAsJsonAsync("/api/ingredients", request), OK);
        using var owner = await SignedIn();
        var legacy = new
        {
            original.Id, original.Name, original.Stock, original.Safety, original.Incoming,
            original.PackGrams, original.PackPrice, original.Supplier, storage = "냉장"
        };
        await Check(await owner.PostAsJsonAsync("/api/ingredients",
            new { revision = 2, requestId = "legacy", ingredient = legacy }), OK);
        var report = await owner.GetFromJsonAsync<NutritionReport>(RecipeAnalysis);
        Assert.Equal(nutrition with { Source = "직접 입력" }, report!.Ingredients[0].Nutrition);
        Assert.Equal(663, report.Total!.EnergyKcal);
        await Check(await owner.PostAsJsonAsync("/api/ingredients", new
        {
            revision = 3, requestId = "clear", ingredient = original with { Nutrition = null }
        }), OK);
        var missing = await owner.GetFromJsonAsync<NutritionReport>(RecipeAnalysis);
        Assert.Equal(27.27m, missing!.CoveragePercent);
        Assert.Equal(72.73m, Assert.Single(missing.MissingIngredients).WeightPercent);
        Assert.Null(missing.CalciumPhosphorusRatio);
        Assert.Contains(missing.Limitations, s => s.Contains("과소 추정"));
    }

    [Fact]
    public async Task LegacySnapshotIsNotBackfilledWithExampleValues()
    {
        using (var client = await SignedIn()) await Read(client);
        host.Dispose();
        using (var db = new SqliteConnection($"Data Source={Path.Combine(directory.FullName, "mungs.db")}"))
        {
            db.Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = """
                UPDATE WorkshopRevisions SET Snapshot = json_remove(Snapshot,
                    '$.ingredients[0].nutrition', '$.ingredients[1].nutrition', '$.ingredients[2].nutrition')
                """;
            cmd.ExecuteNonQuery();
        }
        host = new App(directory.FullName);
        using var restarted = await SignedIn();
        Assert.Null((await Read(restarted)).Workshop.Ingredients[0].Nutrition);
        var report = await restarted.GetFromJsonAsync<NutritionReport>(RecipeAnalysis + "&feed=30");
        Assert.Equal(0, report!.CoveragePercent);
        Assert.Equal(3, report.MissingIngredients.Count);
        Assert.Null(report.Total);
        Assert.Null(report.RawTotal);
        Assert.Null(report.Per100g);
        Assert.Null(report.PerFeed);
        Assert.Contains(report.Limitations, s => s.Contains("계산 불가"));
    }

    [Fact]
    public async Task RejectsInvalidNutrientsWithoutChangingIngredient()
    {
        using var owner = await SignedIn();
        var item = (await Read(owner)).Workshop.Ingredients[0];
        var data = item.Nutrition!;
        var n = data.Per100g;
        IngredientNutrition[] invalid = [
            data with { Source = " " }, data with { Basis = "unknown" },
            data with { Per100g = n with { EnergyKcal = -1 } },
            data with { Per100g = n with { EnergyKcal = 901 } },
            data with { Per100g = n with { MoistureG = null } },
            data with { Per100g = n with { MoistureG = 75 } },
            data with { Per100g = n with { NfeG = -0.001m } },
            data with { Per100g = n with { CalciumMg = -1 } },
            data with { Per100g = n with { PhosphorusMg = 1000 } }
        ];
        foreach (var nutrition in invalid)
            await Check(await owner.PostAsJsonAsync("/api/ingredients", new
            {
                revision = 1, requestId = "invalid", ingredient = item with { Nutrition = nutrition }
            }), BadRequest);
        var after = await Read(owner);
        Assert.Equal(1, after.Revision);
        Assert.Equal(item, after.Workshop.Ingredients[0]);
    }

    [Fact]
    public async Task RequiresExactVersionAndPositiveScaleAndFeed()
    {
        using var client = await SignedIn();
        foreach (var url in new[] { "/api/recipes/chicken-bowl/nutrition", "/api/recipes/missing/nutrition?version=1",
            "/api/recipes/chicken-bowl/nutrition?version=99", RecipeAnalysis + "&scale=0", RecipeAnalysis + "&feed=-1",
            RecipeAnalysis + "&scale=0.0001", ClassAnalysis + "?feed=0", "/api/bookings/missing/nutrition" })
            await Check(await client.GetAsync(url), BadRequest);
    }
}
