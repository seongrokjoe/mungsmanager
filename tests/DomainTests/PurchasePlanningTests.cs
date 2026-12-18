using System.Text.Json;
using Mungs;

namespace DomainTests;

public class PurchasePlanningTests
{
    private const string Day = "2026-12-18";

    private static Workshop Data() => Domain.InitializeCatalog(new Workshop(
        [new("a", "단호박", 0, 501, 0, 1000, 5000, "첫째", ""),
         new("b", "당근", 0, 250, 0, 500, 5000, "둘째", "")], [], [], [], []));

    private static Workshop Request(Workshop w) => Purchasing.Change(w, "purchases",
        JsonSerializer.SerializeToElement(new { from = Day, to = Day }), "직원", 200_000);

    private static Workshop Approve(Workshop w, decimal limit) => Purchasing.Change(w,
        $"purchases/{w.Purchases.Single().Id}/approve", default, "대표", limit);

    [Theory]
    [InlineData(0, 3000, 0)]
    [InlineData(10000, 0, 0)]
    [InlineData(13100, 3000, 3100)]
    public void ShippingIsChargedOncePerSupplierIncludingExactThreshold(int threshold, int fee, int remaining)
    {
        var w = Data();
        w = w with { Catalog = w.Catalog.Select(p => p with
            { Supplier = "농장", ShippingFee = 3000, FreeShippingThreshold = threshold }).ToList() };
        var plan = Domain.Calculate(w, Day, Day);
        var group = Assert.Single(plan.SupplierTotals);
        Assert.Equal(10000, group.Subtotal);
        Assert.Equal(fee, group.ShippingFee);
        Assert.Equal(remaining, group.Remaining);
        if (remaining > 0) Assert.Contains("3,100원", group.Reason);
        Assert.Equal(10000 + fee, plan.Amount);
        Assert.Equal(plan.Amount, group.Amount);
        var request = Request(w);
        Assert.Throws<ArgumentException>(() => Approve(request, plan.Amount - 1));
        Assert.Equal(1000, Approve(request, plan.Amount).Ingredients[0].Incoming);
    }

    [Fact]
    public void MovingBothToOneSupplierUnlocksFreeShippingEvenIfEachMoveAloneCostsMore()
    {
        var w = Data();
        w.Catalog.Add(new("a2", "a", "묶음", "단호박 소포장", 500, 2400, Priority: 2,
            ShippingFee: 3000, FreeShippingThreshold: 9500));
        w.Catalog.Add(new("b2", "b", "묶음", "당근 소포장", 250, 4700, Priority: 2,
            ShippingFee: 3000, FreeShippingThreshold: 9500));
        var plan = Domain.Calculate(w, Day, Day);
        Assert.Equal(9500, plan.Amount);
        Assert.Equal("묶음", Assert.Single(plan.SupplierTotals).Supplier);
        Assert.Equal(2, plan.Needs[0].Packs);
        Assert.Equal(4800, plan.Needs[0].Amount);
        Assert.All(plan.PurchaseLines, line => Assert.Contains("총액", line.Reason));
        var request = Request(w);
        Assert.Equal(plan.PurchaseLines, request.Purchases[0].Lines);
        var done = Approve(request, 9500);
        Assert.Equal([1000m, 250m], done.Ingredients.Select(i => i.Incoming));
        Assert.All(done.StockMovements, m => Assert.Equal(request.Purchases[0].Id, m.PurchaseId));
    }

    [Fact]
    public void ExcludesSoldOutAndInactiveAndBlocksIncompleteOrders()
    {
        var w = Data();
        w.Catalog[0] = w.Catalog[0] with { SoldOut = true };
        w.Catalog.Add(new("a0", "a", "미사용", "단호박", 500, 1, Active: false));
        var plan = Domain.Calculate(w, Day, Day);
        Assert.Equal("a", Assert.Single(plan.Unavailable).IngredientId);
        Assert.Equal(501, plan.Needs[0].Shortage);
        Assert.Equal(0, plan.Needs[0].Packs);
        var answer = Assistant.Interpret("오늘 장보기", w, 1, DateOnly.Parse(Day), true);
        Assert.Contains("품절", answer.Text);
        Assert.DoesNotContain("구매 예상", answer.Text);
        Assert.Throws<ArgumentException>(() => Request(w));
        w.Catalog.Add(new("a2", "a", "셋째", "단호박", 300, 5000, Priority: 2));
        var line = Request(w).Purchases[0].Lines[0];
        Assert.Equal("a2", line.ProductId);
        Assert.Contains("1순위 상품이 품절", line.Reason);
        Assert.Contains("2순위", line.Reason);
        Assert.Equal(2, line.Packs);
    }

    [Fact]
    public void EqualDeliveredPriceKeepsPriorityButApprovalRechecksIndividualPricesAndFees()
    {
        var w = Data();
        w.Catalog.Add(new("a2", "a", "셋째", "단호박", 600, 3000, Priority: 2, ShippingFee: 2000));
        Assert.Equal("default-a", Request(w).Purchases[0].Lines[0].ProductId);
        w.Catalog[2] = w.Catalog[2] with { ShippingFee = 1500 };
        var request = Request(w);
        Assert.Equal("a2", request.Purchases[0].Lines[0].ProductId);
        request.Catalog[2] = request.Catalog[2] with { PackPrice = 3500, ShippingFee = 1000 };
        Assert.Throws<ArgumentException>(() => Approve(request, 200_000));
        Assert.All(request.Ingredients, i => Assert.Equal(0, i.Incoming));
    }

    [Fact]
    public void LegacyPendingRequestRequiresSameDefaultProductAndPrice()
    {
        var w = Request(Data());
        var old = w.Purchases[0];
        w.Purchases[0] = old with { Lines = old.Lines.Select(l =>
            new PurchaseLine(l.IngredientId, l.Supplier, l.PackGrams, l.PackPrice, l.Packs)).ToList(), SupplierTotals = [] };
        Assert.Equal("Completed", Approve(w, 10000).Purchases[0].Status);
        w.Catalog[0] = w.Catalog[0] with { SoldOut = true };
        w.Catalog.Add(w.Catalog[0] with { Id = "new", SoldOut = false });
        Assert.Throws<ArgumentException>(() => Approve(w, 10000));
    }
}
