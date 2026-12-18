using System.Globalization;
using System.Text.Json;

namespace Mungs;

public static partial class Domain
{
    private static readonly JsonSerializerOptions Input = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        AllowDuplicateProperties = false
    };

    private record StockChange(string IngredientId, string Kind, decimal Grams, string Note = "");

    public static Workshop Apply(Workshop w, string action, JsonElement payload)
    {
        Require(payload.ValueKind == JsonValueKind.Object, "요청 형식을 확인해 주세요.");

        T Read<T>(string? field = null) where T : class
        {
            var json = payload;
            if (field != null && !payload.TryGetProperty(field, out json))
                throw new ArgumentException("저장할 정보가 빠졌어요.");
            try
            {
                return json.Deserialize<T>(Input) ?? throw new ArgumentException("저장할 정보가 비어 있어요.");
            }
            catch (JsonException ex)
            {
                throw new ArgumentException("필수 입력 항목과 숫자 형식을 확인해 주세요.", ex);
            }
        }

        var next = action.Split('/') switch
        {
            ["ingredients"] => SaveIngredient(w, Read<Ingredient>("ingredient")),
            ["stock"] => Stock(w, Read<StockChange>()),
            ["dogs"] => SaveDog(w, Read<Dog>("dog")),
            ["recipes"] => SaveRecipe(w, Read<Recipe>("recipe")),
            ["bookings"] => SaveBooking(w, Read<Booking>("booking")),
            ["batches"] => SaveBatch(w, Read<Batch>("batch")),
            ["bookings", var id, "cancel"] => CloseBooking(w, id, false),
            ["bookings", var id, "complete"] => CloseBooking(w, id, true),
            ["batches", var id, "cancel"] => CloseBatch(w, id, false),
            ["batches", var id, "complete"] => CloseBatch(w, id, true),
            _ => throw new ArgumentException("지원하지 않는 작업이에요.")
        };

        // 한 건의 과도한 입력으로 이후 기간별 장보기 목록 계산이 불가능해지지 않도록 검사한다.
        if (action is "bookings" or "batches" or "ingredients")
        {
            var ingredients = next.Ingredients.ToDictionary(i => i.Id);
            foreach (var part in Reserved(next))
            {
                var i = ingredients[part.IngredientId];
                Require(part.Grams + i.Safety <= int.MaxValue * i.PackGrams,
                    $"{i.Name} 구매 수량이 너무 많아요. 생산 수량과 배수를 확인해 주세요.");
            }
        }
        return next;
    }

    private static string Text(string value, string field, int limit = 100, bool optional = false)
    {
        var s = value.Trim();
        Require(optional || s.Length > 0, $"{field} 항목을 입력해 주세요.");
        Require(s.Length <= limit, $"{field} 항목은 {limit}자까지 입력할 수 있어요.");
        return s;
    }

    private static decimal Measure(decimal value, string field, bool allowZero = false)
    {
        Require(value >= (allowZero ? 0 : 0.001m) && value <= 100_000_000 && decimal.Round(value, 3) == value,
            $"{field} 항목은 {(allowZero ? 0 : 0.001m)} 이상 100,000,000 이하, 소수점 셋째 자리까지 입력해 주세요.");
        return value;
    }

    private static string Id(string input) => input == "" ? Guid.NewGuid().ToString("N") : input;

    private static T? Previous<T>(IEnumerable<T> list, string id, Func<T, string> key) where T : class =>
        id == "" ? null : list.FirstOrDefault(x => key(x) == id)
            ?? throw new ArgumentException("해당 항목을 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.");

    private static List<T> Put<T>(List<T> list, T? previous, T item) where T : class =>
        previous is null ? [..list, item] : list.Select(x => ReferenceEquals(x, previous) ? item : x).ToList();

    private static Workshop SaveIngredient(Workshop w, Ingredient i)
    {
        var old = Previous(w.Ingredients, i.Id, x => x.Id);
        var name = Text(i.Name, "재료명");
        if (old != null && old.Name != name)
            Require(!w.Recipes.Any(r => r.Parts.Any(p => p.IngredientId == old.Id))
                && !w.Dogs.Any(d => d.Avoid.Contains(old.Id)),
                "레시피나 주의 재료에 연결된 이름은 바꿀 수 없어요. 다른 재료는 새로 등록해 주세요.");
        Require(!w.Ingredients.Any(x => x.Id != i.Id && x.Name.Equals(name, StringComparison.OrdinalIgnoreCase)),
            "이미 등록된 재료 이름이에요.");
        Require(i.PackGrams >= 1, "포장 중량은 1g 이상이어야 해요.");
        Require(i.PackPrice is >= 0 and <= 1_000_000_000 && decimal.Truncate(i.PackPrice) == i.PackPrice,
            "포장 가격은 0원 이상 10억 원 이하의 정수로 입력해 주세요.");
        var saved = i with
        {
            Id = Id(i.Id), Name = name,
            Stock = old?.Stock ?? Measure(i.Stock, "보유량", true),
            Incoming = old?.Incoming ?? Measure(i.Incoming, "입고 예정량", true),
            Safety = Measure(i.Safety, "안전재고", true),
            PackGrams = Measure(i.PackGrams, "포장 중량"),
            Supplier = Text(i.Supplier, "구매처", optional: true),
            Storage = Text(i.Storage, "보관 방법", optional: true)
        };
        return w with { Ingredients = Put(w.Ingredients, old, saved) };
    }

    private static Workshop Stock(Workshop w, StockChange input)
    {
        var i = Previous(w.Ingredients, input.IngredientId, x => x.Id)
            ?? throw new ArgumentException("재료를 선택해 주세요.");
        Text(input.Note, "메모", 1000, true);
        var grams = Measure(input.Grams, "수량", input.Kind is "count" or "incoming");
        var saved = input.Kind switch
        {
            "receive" => i with { Stock = i.Stock + grams, Incoming = Math.Max(0, i.Incoming - grams) },
            "count" => i with { Stock = grams },
            "incoming" => i with { Incoming = grams },
            "discard" => i with { Stock = i.Stock - grams },
            _ => throw new ArgumentException("재고 처리 방법을 선택해 주세요.")
        };
        Require(saved.Stock >= 0, $"{i.Name} 보유량을 초과해 폐기할 수 없어요.");
        Require(saved.Stock <= 100_000_000, $"{i.Name} 보유량이 너무 많아요. 단위를 확인해 주세요.");
        return w with { Ingredients = Put(w.Ingredients, i, saved) };
    }

    private static Workshop SaveDog(Workshop w, Dog dog)
    {
        var old = Previous(w.Dogs, dog.Id, x => x.Id);
        Require(dog.Avoid.All(id => w.Ingredients.Any(i => i.Id == id)), "등록된 재료에서 주의 재료를 선택해 주세요.");
        var saved = dog with
        {
            Id = Id(dog.Id), Owner = Text(dog.Owner, "보호자명"), Name = Text(dog.Name, "강아지 이름"),
            Breed = Text(dog.Breed, "품종", optional: true), Weight = Measure(dog.Weight, "체중"),
            Avoid = dog.Avoid.Distinct().ToList(), Note = Text(dog.Note, "특이사항", 1000, true)
        };
        return w with { Dogs = Put(w.Dogs, old, saved) };
    }

    private static Workshop SaveRecipe(Workshop w, Recipe recipe)
    {
        var old = Previous(w.Recipes.OrderByDescending(x => x.Version), recipe.Id, x => x.Id);
        Require(old == null || old.Version == recipe.Version, "최신 버전의 레시피를 열고 수정해 주세요.");
        Require(recipe.Parts.Count > 0, "레시피에 재료를 한 가지 이상 넣어 주세요.");
        var ids = new HashSet<string>();
        foreach (var part in recipe.Parts)
        {
            if (part == null || !w.Ingredients.Any(i => i.Id == part.IngredientId))
                throw new ArgumentException("등록된 재료를 선택해 주세요.");
            Require(ids.Add(part.IngredientId), "같은 재료는 한 줄에 합쳐서 입력해 주세요.");
            Measure(part.Grams, "재료 중량");
        }
        var saved = recipe with
        {
            Id = Id(recipe.Id), Version = (old?.Version ?? 0) + 1,
            Name = Text(recipe.Name, "레시피명"), Method = Text(recipe.Method, "조리 방법", 10_000, true)
        };
        return w with { Recipes = [..w.Recipes, saved] };
    }

    private static void CheckMenus(Workshop w, List<Menu> menus, List<Menu>? previous)
    {
        Require(menus.Count > 0, "레시피를 한 가지 이상 선택해 주세요.");
        var ids = new HashSet<string>();
        foreach (var menu in menus)
        {
            if (menu == null) throw new ArgumentException("레시피를 선택해 주세요.");
            Measure(menu.Scale, "배수");
            Require(ids.Add(menu.RecipeId), "같은 레시피는 한 줄에 합쳐서 입력해 주세요.");
            var latest = w.Recipes.Where(r => r.Id == menu.RecipeId).MaxBy(r => r.Version);
            Require(latest != null && (latest.Version == menu.Version ||
                previous?.Any(m => m.RecipeId == menu.RecipeId && m.Version == menu.Version) == true),
                "레시피 정보를 확인하고 최신 버전을 선택해 주세요.");
        }
    }

    private static void CheckPlanned(string status) =>
        Require(status == "planned", "이미 완료하거나 취소한 일정은 변경할 수 없어요.");

    private static Workshop SaveBooking(Workshop w, Booking b)
    {
        var old = Previous(w.Bookings, b.Id, x => x.Id);
        if (old != null) CheckPlanned(old.Status);
        CheckPlanned(b.Status);
        Date(b.Date);
        Require(b.Time.Length == 5 && TimeOnly.TryParseExact(b.Time, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _),
            "예약 시간을 확인해 주세요.");
        Require(w.Dogs.Any(d => d.Id == b.DogId), "등록된 강아지를 선택해 주세요.");
        CheckMenus(w, b.Menus, old?.Menus);
        var saved = b with
        {
            Id = Id(b.Id), Staff = Text(b.Staff, "담당자"), Note = Text(b.Note, "특이사항", 1000, true),
            Completion = null
        };
        return w with { Bookings = Put(w.Bookings, old, saved) };
    }

    private static Workshop SaveBatch(Workshop w, Batch b)
    {
        var old = Previous(w.Batches, b.Id, x => x.Id);
        if (old != null) CheckPlanned(old.Status);
        CheckPlanned(b.Status);
        Date(b.Date);
        Require(b.Quantity > 0, "생산 수량은 1개 이상이어야 해요.");
        CheckMenus(w, b.Menus, old?.Menus);
        var saved = b with { Id = Id(b.Id), Name = Text(b.Name, "제품명"), Completion = null };
        var alreadyScheduled = w.Batches
            .Where(x => x.Id != b.Id && x.Name == saved.Name && x.Status != "cancelled" &&
                x.Date.StartsWith(b.Date[..7], StringComparison.Ordinal))
            .Sum(x => (long)x.Quantity);
        Require(alreadyScheduled + b.Quantity <= int.MaxValue, "이 제품의 월 생산 수량이 너무 많아요.");
        return w with { Batches = Put(w.Batches, old, saved) };
    }

    private static Workshop CloseBooking(Workshop w, string id, bool complete)
    {
        var b = Previous(w.Bookings, id, x => x.Id) ?? throw new ArgumentException("예약을 선택해 주세요.");
        CheckPlanned(b.Status);
        var sheet = complete ? new Kitchen(w).Weigh(b) : null;
        var saved = b with { Status = complete ? "completed" : "cancelled", Completion = sheet };
        return w with { Bookings = Put(w.Bookings, b, saved), Ingredients = Consume(w, sheet) };
    }

    private static Workshop CloseBatch(Workshop w, string id, bool complete)
    {
        var b = Previous(w.Batches, id, x => x.Id) ?? throw new ArgumentException("생산 일정을 선택해 주세요.");
        CheckPlanned(b.Status);
        var sheet = complete ? new Kitchen(w).Weigh(b) : null;
        var saved = b with { Status = complete ? "completed" : "cancelled", Completion = sheet };
        return w with { Batches = Put(w.Batches, b, saved), Ingredients = Consume(w, sheet) };
    }

    private static List<Ingredient> Consume(Workshop w, Sheet? sheet)
    {
        if (sheet == null) return w.Ingredients;
        var grams = sheet.Parts.ToDictionary(p => p.IngredientId, p => p.Grams);
        return w.Ingredients.Select(i =>
        {
            var stock = i.Stock - grams.GetValueOrDefault(i.Id);
            Require(stock >= 0, $"{i.Name} 재고가 {-stock:0.######}g 부족해요. 먼저 입고를 처리해 주세요.");
            return i with { Stock = stock };
        }).ToList();
    }
}
