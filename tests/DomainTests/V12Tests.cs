using Mungs;

namespace DomainTests;

public sealed class V12Tests : Fixtures
{
    [Fact]
    public void SplitRequiresUniqueOwnedDogsAndLeavesAtLeastOneDog()
    {
        var w = Data() with
        {
            Owners = [new("a", "가상 보호자"), new("b", "다른 보호자")],
            Dogs = [Data().Dogs[0] with { OwnerId = "a" }, Data().Dogs[0] with { Id = "two", OwnerId = "a" },
                Data().Dogs[0] with { Id = "three", OwnerId = "b", Owner = "다른 보호자" }]
        };
        var owner = new { name = "새 보호자", contact = "가상 연락처" };
        foreach (string[] ids in new string[][] { [], ["dog", "dog"], ["dog", "two"], ["three"], ["missing"] })
            Assert.Throws<ArgumentException>(() => Apply(w, "owners/a/split", new { dogIds = ids, owner }));
        foreach (var name in new[] { " ", "다른 보호자" })
            Assert.Throws<ArgumentException>(() => Apply(w, "owners/a/split", new { dogIds = new[] { "dog" }, owner = new { name } }));
        foreach (var targetId in new[] { "a", "missing", "" })
            Assert.Throws<ArgumentException>(() => Apply(w, "owners/a/merge", new { targetId }));
        Assert.Throws<ArgumentException>(() => Apply(w, "owners/missing/merge", new { targetId = "b" }));
        Assert.Equal(2, w.Owners.Count);
        var merged = Apply(w, "owners/a/merge", new { targetId = "b" });
        Assert.All(merged.Dogs, d => Assert.Equal(("b", "다른 보호자"), (d.OwnerId, d.Owner)));
        Assert.Single(merged.Owners);
    }

    [Fact]
    public void LegacyDogsUseFirstNamesakeButAnExplicitIdStillSelectsTheSecond()
    {
        var w = Data();
        var dog = w.Dogs.Single();
        w = w with { Owners = [new("first", dog.Owner), new("second", dog.Owner, "010-0000-2211")] };
        var restored = System.Text.Json.JsonSerializer.Deserialize<Workshop>(System.Text.Json.JsonSerializer.Serialize(w))!;
        Assert.Equal("first", restored.Dogs.Single().OwnerId);
        var linked = Apply(restored, "dogs", new { dog = dog with { OwnerId = "second" } });
        Assert.Equal("second", linked.Dogs.Single().OwnerId);
        var legacy = Apply(linked, "dogs", new { dog = new { dog.Id, dog.Owner, dog.Name, dog.Breed, dog.Weight, dog.Avoid, dog.Note } });
        Assert.Equal("first", legacy.Dogs.Single().OwnerId);
        Assert.Equal(2, legacy.Owners.Count);
    }

    [Fact]
    public void OmittedPricePreservesNullOrValueWhileExplicitNullClearsIt()
    {
        var w = Apply(Data(), "settings", new { defaultClassPrice = 10_000_000 });
        object WithoutPrice(string id) => new { booking = new { id, Lesson.Date, Lesson.Time, Lesson.DogId,
            Lesson.Staff, Lesson.Note, Lesson.Status, Lesson.Menus } };
        Assert.Null(Apply(w, "bookings", WithoutPrice(Lesson.Id)).Bookings[0].Price);
        Assert.Equal(10_000_000, Apply(w, "bookings", WithoutPrice("")).Bookings.Last().Price);
        w = Apply(w, "bookings", new { booking = Lesson with { Price = 0 } });
        Assert.Equal(0, Apply(w, "bookings", WithoutPrice(Lesson.Id)).Bookings[0].Price);
        Assert.Null(Apply(w, "bookings", new { booking = Lesson }).Bookings[0].Price);
        Assert.Null(Apply(w, "bookings", new { booking = Lesson with { Id = "" } }).Bookings.Last().Price);
        Assert.Throws<ArgumentException>(() => Apply(w, "settings"));
    }

    [Fact]
    public void WonAmountsRejectNegativeFractionalAndExcessValues()
    {
        var w = Data();
        foreach (var value in new[] { -1m, 0.1m, 10_000_001m })
        {
            Assert.Throws<ArgumentException>(() => Apply(w, "settings", new { defaultClassPrice = value }));
            Assert.Throws<ArgumentException>(() => Apply(w, "bookings", new { booking = Lesson with { Price = value } }));
            Assert.Throws<ArgumentException>(() => Domain.PreviewReceipt(w, 1, new("가상", Day, [new("품목", 1, 100)], value)));
        }
    }

    private static readonly DateTimeOffset Midnight = new(2026, 12, 30, 15, 0, 0, TimeSpan.Zero);
    private static ProductionRun Run(string id, int hour, decimal cost, int units, int other = 0)
    {
        List<RunItem> items = [new("p", "bowl", 1, 10, 10, 1, 10, units)];
        if (other > 0) items.Add(new("q", "ball", 1, 10, 10, 1, 10, other));
        return new(id, id, Day, Day, "completed", items, "", new(id, [], cost, []), Midnight.AddHours(hour));
    }

    [Fact]
    public void SettlementUsesActualUnitsAtEachOrderAndKeepsCashOutflowSeparate()
    {
        var lesson = Lesson with { Status = "completed", Completion = new("a", [], 10, []), Price = 110 };
        var receipt = new ConfirmedReceipt("r", "가상", Next, [new(new("가상", 2, 1001), "exact", null, null,
            null, 200, 501)], Midnight, "대표", 3000);
        var w = Data() with
        {
            Bookings = [lesson, lesson with { Id = "free", Price = 0 }, lesson with { Id = "old", Price = null },
                lesson with { Id = "future", Date = Next }, lesson with { Id = "cancel", Status = "cancelled" }, Lesson],
            Receipts = [receipt, receipt with { Id = "other", ConfirmedAt = Midnight.AddDays(1) }],
            Products = [new("p", "제품", 110, []), new("q", "기타", 50, [])],
            ProductionRuns = [Run("future", 23, 999, 1), Run("two", 4, 140, 4), Run("one", -1, 80, 2, 2),
                Run("zero", 1, 100, 0), Run("cancel", 1, 100, 5) with { Status = "cancelled" }],
            CommerceOrders = [
                new("later", "제품", 2, "배송완료", Midnight.AddHours(6), Amount: 220),
                new("early", "제품", 1, "결제완료", Midnight.AddDays(3), OrderedAt: Midnight),
                new("cancel", "제품", 3, "취소", Midnight, Amount: 280),
                new("return", "기타", 4, "반품완료", Midnight.AddDays(1).AddTicks(-1)),
                new("before", "제품", 1, "출고", Midnight, OrderedAt: Midnight.AddTicks(-1)),
                new("after", "제품", 1, "출고", Midnight.AddDays(1))]
        };
        var report = Domain.Settlement(w, Day, Day);
        Assert.Equal(new Domain.SettlementClasses(3, 2, 110, 30, 80), report.Classes);
        Assert.Equal(new Domain.SettlementStore(4, 330, 280, 200), report.Store);
        // 첫 주문은 40원 / 2개, 다음 주문은 (40 + 140)원 / (2 + 4)개다.
        Assert.Equal(new Domain.SettlementProduct("p", "제품", 2, 3, 330, 80m / 3, 80, 250, 75.76m),
            Assert.Single(report.Products));
        Assert.Equal(new Domain.SettlementPurchases(1, 4001), report.Purchases);
        Assert.Equal((440m, 110m, 330m, 75m), (report.Revenue, report.MaterialCost, report.GrossProfit, report.Margin));
        foreach (var key in new[] { "인건비", "포장비", "수수료", "배송비 수입" })
            Assert.Contains(report.Limitations, s => s.Contains(key));
    }

    [Fact]
    public void MissingUnitCostNeverUsesFutureRunsAndIdentifiesProduct()
    {
        var w = Data() with
        {
            Products = [new("p", "화식", 100, [])],
            ProductionRuns = [Run("later", 1, 90, 3)],
            CommerceOrders = [new("early", "화식", 2, "배송완료", Midnight)]
        };
        var report = Domain.Settlement(w, Day, Day);
        Assert.Null(Assert.Single(report.Products).UnitMaterialCost);
        Assert.Contains(report.Limitations, s => s.Contains("화식") && s.Contains("단위 재료비"));
        Assert.Equal(200, report.Revenue);
        Assert.Equal(0, report.MaterialCost);
        w.CommerceOrders.Add(new("late", "화식", 1, "배송완료", Midnight.AddHours(2)));
        var mixed = Assert.Single(Domain.Settlement(w, Day, Day).Products);
        Assert.Null(mixed.UnitMaterialCost);
        Assert.Equal(30, mixed.MaterialCost);
    }

    [Fact]
    public void OrdersAtSameCostShareTheUnroundedProductionTotal()
    {
        var w = Data() with
        {
            Products = [new("p", "화식", 100, [])],
            ProductionRuns = [Run("thirds", -1, 100, 3)],
            CommerceOrders = Enumerable.Range(1, 3).Select(i =>
                new CommerceOrder($"order-{i}", "화식", 1, "배송완료", Midnight.AddHours(i))).ToList()
        };
        var report = Domain.Settlement(w, Day, Day);
        Assert.Equal(100, report.MaterialCost);
        Assert.Equal(100m / 3, Assert.Single(report.Products).UnitMaterialCost);
        Assert.Equal(66.67m, report.Margin);
    }

    [Fact]
    public void MarginRoundsMidpointsAwayFromZeroAndHandlesZeroRevenue()
    {
        var lesson = Lesson with { Status = "completed", Completion = new("a", [], 1, []) };
        foreach (var (price, margin) in new[] { (0, 0m), (20_000, 100m), (32, 96.88m) })
        {
            var report = Domain.Settlement(Data() with { Bookings = [lesson with { Price = price }] }, Day, Day);
            Assert.Equal(margin, report.Margin);
        }
    }
}
