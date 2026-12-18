namespace Mungs;

public record SupplierProduct(string Id, string IngredientId, string Supplier, string Name,
    decimal PackGrams, decimal PackPrice, string Url = "", int LeadDays = 0, int Priority = 1,
    decimal ShippingFee = 0, decimal FreeShippingThreshold = 0, bool SoldOut = false, bool Active = true)
{
    public bool IsDefault => Id == "default-" + IngredientId;
}

public record PriceChange(DateTimeOffset At, string IngredientId, string ProductId, string Supplier, string Name,
    decimal OldPrice, decimal NewPrice, decimal OldPackGrams, decimal NewPackGrams, string Source)
{
    public decimal OldUnitPrice => OldPrice / OldPackGrams;
    public decimal NewUnitPrice => NewPrice / NewPackGrams;
}

public static partial class Domain
{
    private record CatalogInput(string Source = "manual");

    private static string CatalogSource(CatalogInput input) => input.Source is "manual" or "mock"
        ? input.Source : throw new ArgumentException("가격 출처를 확인해 주세요.");

    private static SupplierProduct DefaultProduct(Ingredient i) =>
        new("default-" + i.Id, i.Id, i.Supplier, i.Name, i.PackGrams, i.PackPrice);

    // 이전 스냅샷을 반복해서 읽어도 같은 ID를 사용한다.
    public static Workshop InitializeCatalog(Workshop w) =>
        w.Catalog.Count == 0 ? w with { Catalog = w.Ingredients.Select(DefaultProduct).ToList() } : w;

    private static Workshop SyncDefaultProduct(Workshop w, Ingredient? old, Ingredient saved, DateTimeOffset now)
    {
        if (old == null) return w with { Catalog = [..w.Catalog, DefaultProduct(saved)] };
        var product = w.Catalog.Single(p => p.IsDefault && p.IngredientId == saved.Id);
        return UpdateProduct(w, product, product with
        {
            Name = product.Name == old.Name ? saved.Name : product.Name,
            PackGrams = saved.PackGrams, PackPrice = saved.PackPrice, Supplier = saved.Supplier
        }, "manual", now);
    }

    private static Workshop SaveCatalog(Workshop w, SupplierProduct p, string source, DateTimeOffset now)
    {
        var old = Previous(w.Catalog, p.Id, x => x.Id);
        Require(w.Ingredients.Any(i => i.Id == p.IngredientId) && (old == null || old.IngredientId == p.IngredientId),
            "상품의 재료를 확인해 주세요.");
        Require(p.Priority >= 1 && p.LeadDays >= 0, "우선순위는 1 이상, 배송 소요일은 0 이상이어야 해요.");
        Require(p.PackGrams >= 1, "포장 중량은 1g 이상이어야 해요.");
        Measure(p.PackGrams, "포장 중량");
        foreach (var amount in new[] { p.PackPrice, p.ShippingFee, p.FreeShippingThreshold })
            Require(amount is >= 0 and <= 1_000_000_000 && decimal.Truncate(amount) == amount,
                "가격, 배송비와 무료배송 기준은 0원 이상 10억 원 이하의 정수로 입력해 주세요.");
        var saved = p with
        {
            Id = Id(p.Id), Supplier = Text(p.Supplier, "구매처", optional: old?.IsDefault == true),
            Name = Text(p.Name, "상품명"), Url = Text(p.Url, "상품 주소", 2048, true)
        };
        if (saved.IsDefault)
            w = w with { Ingredients = w.Ingredients.Select(i => i.Id != saved.IngredientId ? i :
                i with { PackGrams = saved.PackGrams, PackPrice = saved.PackPrice, Supplier = saved.Supplier }).ToList() };
        return UpdateProduct(w, old, saved, source, now);
    }

    private static Workshop UpdateProduct(Workshop w, SupplierProduct? old, SupplierProduct saved,
        string source, DateTimeOffset now)
    {
        var next = w with { Catalog = Put(w.Catalog, old, saved) };
        if (old == null || old.PackPrice == saved.PackPrice && old.PackGrams == saved.PackGrams) return next;
        var change = new PriceChange(now.ToOffset(TimeSpan.FromHours(9)), saved.IngredientId, saved.Id,
            saved.Supplier, saved.Name, old.PackPrice, saved.PackPrice, old.PackGrams, saved.PackGrams, source);
        return next with { PriceHistory = [change, ..w.PriceHistory] };
    }
}
