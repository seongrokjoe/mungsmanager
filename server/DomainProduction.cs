namespace Mungs;

public static partial class Domain
{
    internal static DateOnly KoreanDay(TimeProvider clock) =>
        DateOnly.FromDateTime(clock.GetUtcNow().ToOffset(TimeSpan.FromHours(9)).Date);

    private static void CheckMonth(string month)
    {
        Require(month is { Length: 7 }, "월을 yyyy-MM 형식으로 입력해 주세요.");
        Date(month + "-01");
    }

    // 이전 스냅샷을 읽을 때마다 같은 ID를 사용한다. 과거 제조 건의 원재료는 이미 차감됐다.
    internal static Workshop InitializeProduction(Workshop w, DateOnly created)
    {
        var catalog = MockSetup.Catalog().Where(p =>
            !w.Products.Any(old => old.Id == p.Id || old.Name == p.Name) &&
            p.Menus.All(m => w.Recipes.Any(r => r.Id == m.RecipeId && r.Version == m.Version)));
        var tracked = w.FinishedLots.Select(l => l.BatchId).ToHashSet();
        var restored = w.Batches.Where(b => b.Status == "completed" && b.Completion != null && !tracked.Contains(b.Id))
            .Select(b => Finished(b, "legacy-" + b.Id, null));
        return LinkProducts(w with
        {
            MockOrderMonth = DayKey(created)[..7], Products = [..w.Products, ..catalog],
            FinishedLots = [..w.FinishedLots, ..restored]
        });
    }

    private static FinishedLot Finished(Batch batch, string id, string? expiresAt) =>
        new(id, batch.ProductId, batch.Name, batch.Date, batch.Quantity, batch.Quantity, expiresAt, batch.Id);

    private static Workshop LinkProducts(Workshop w)
    {
        var ids = w.Products.ToDictionary(p => p.Name, p => p.Id, StringComparer.Ordinal);
        return w with
        {
            Batches = w.Batches.Select(b => b.ProductId == null ? b with { ProductId = ids.GetValueOrDefault(b.Name) } : b).ToList(),
            FinishedLots = w.FinishedLots.Select(l => l.ProductId == null
                ? l with { ProductId = ids.GetValueOrDefault(l.ProductName) } : l).ToList()
        };
    }

    private record ProductInput(string Id, string Name, decimal Price, List<Menu>? Menus = null,
        bool Active = true, string? RecipeId = null, int? UnitsPerBatch = null);

    private static Workshop SaveProduct(Workshop w, ProductInput product)
    {
        var old = Previous(w.Products, product.Id, p => p.Id);
        var name = Text(product.Name, "제품명");
        Require(!w.Products.Any(p => p.Id != product.Id && p.Name == name), "이미 등록한 제품명이에요.");
        if (old != null && old.Name != name)
            Require(!w.Batches.Any(b => b.ProductId == old.Id) && !CurrentOrders(w).Any(o => o.Product == old.Name)
                && !w.ProductionRuns.Any(r => r.Items.Any(i => i.ProductId == old.Id)),
                "생산이나 주문에 사용한 제품명은 변경할 수 없어요.");
        Require(product.Price is >= 0 and <= 1_000_000_000 && decimal.Truncate(product.Price) == product.Price,
            "판매가는 0원 이상 10억 원 이하의 정수로 입력해 주세요.");
        if (product.Menus != null) CheckMenus(w, product.Menus, old?.Menus);
        var menus = product.Menus ?? old?.Menus;
        var recipe = w.Recipes.Where(r => r.Id == product.RecipeId).MaxBy(r => r.Version);
        if (product.Menus == null || product.RecipeId != null || product.UnitsPerBatch != null)
        {
            Require(recipe != null && product.UnitsPerBatch is >= 1 and <= 100000,
                "레시피와 1배당 생산 개수(1~100000)를 확인해 주세요.");
            menus ??= [new(recipe!.Id, recipe.Version, 1m / product.UnitsPerBatch!.Value)];
        }
        var saved = new SalesProduct(Id(product.Id), name, product.Price, menus!, product.Active);
        if (recipe != null) saved = saved with { RecipeId = recipe.Id, UnitsPerBatch = product.UnitsPerBatch };
        return LinkProducts(w with { Products = Put(w.Products, old, saved) });
    }

    private static Workshop SaveTarget(Workshop w, ProductionTarget target)
    {
        CheckMonth(target.Month);
        Require(target.Quantity >= 0, "월 목표는 0개 이상이어야 해요.");
        Require(w.Products.Any(p => p.Id == target.ProductId), "판매 제품을 확인해 주세요.");
        var old = w.ProductionTargets.SingleOrDefault(t => t.ProductId == target.ProductId && t.Month == target.Month);
        return w with { ProductionTargets = Put(w.ProductionTargets, old, target) };
    }

    private static Workshop Ship(Workshop w, string orderId, DateOnly today)
    {
        var order = CurrentOrders(w).SingleOrDefault(o => o.Id == orderId)
            ?? throw new ArgumentException("가상 주문을 확인해 주세요.");
        Require(order.Status is "결제완료" or "발주확인" && !w.Shipments.Any(s => s.OrderId == orderId),
            "취소했거나 이미 출고한 주문이에요.");
        var date = DayKey(today);
        Require(string.CompareOrdinal(w.MockOrderMonth, date[..7]) <= 0, "주문 월 이전에는 출고할 수 없어요.");
        var product = w.Products.SingleOrDefault(p => p.Name == order.Product)
            ?? throw new ArgumentException("주문과 같은 이름의 제품을 등록해 주세요.");
        var lots = w.FinishedLots.ToList();
        var candidates = lots.Index().Where(x => x.Item.ProductId == product.Id && x.Item.Remaining > 0 &&
            string.CompareOrdinal(x.Item.ProducedAt, date) <= 0)
            .OrderBy(x => x.Item.ProducedAt, StringComparer.Ordinal);
        var needed = order.Quantity;
        List<ShipmentLine> lines = [];
        foreach (var (index, lot) in candidates)
        {
            var take = Math.Min(lot.Remaining, needed);
            lots[index] = lot with { Remaining = lot.Remaining - take };
            lines.Add(new(lot.Id, take));
            needed -= take;
            if (needed == 0) break;
        }
        Require(needed == 0, $"출고할 완제품이 {needed}개 부족해요.");
        var shipment = new Shipment(order.Id, product.Id, date, product.Price, lines);
        return w with { FinishedLots = lots, Shipments = [..w.Shipments, shipment] };
    }
}
