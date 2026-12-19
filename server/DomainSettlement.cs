namespace Mungs;

public static partial class Domain
{
    public record SettlementClasses(int Count, int Priced, decimal Revenue, decimal MaterialCost, decimal Profit);
    public record SettlementProduct(string ProductId, string Name, int Orders, long Quantity, decimal Revenue,
        decimal? UnitMaterialCost, decimal MaterialCost, decimal Profit, decimal Margin);
    public record SettlementStore(int Orders, decimal Revenue, decimal CancelledAmount, decimal ReturnedAmount);
    public record SettlementPurchases(int Receipts, decimal ReceiptTotal);
    public record SettlementReport(string From, string To, SettlementClasses Classes, List<SettlementProduct> Products,
        SettlementStore Store, SettlementPurchases Purchases, decimal Revenue, decimal MaterialCost,
        decimal GrossProfit, decimal Margin, List<string> Limitations);

    private static decimal SettlementMargin(decimal profit, decimal revenue) => revenue == 0 ? 0 :
        decimal.Round(profit * 100 / revenue, 2, MidpointRounding.AwayFromZero);

    private record ProductionCost(string ProductId, DateTimeOffset At, decimal Cost, int Units);

    private static IEnumerable<ProductionCost> ProductionCosts(Workshop w)
    {
        foreach (var run in w.ProductionRuns.Where(r => r.Status == "completed" && r.Completion != null))
        {
            var at = run.CompletedAt ?? new DateTimeOffset(Date(run.EndDate).ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(9));
            var total = run.Items.Sum(i => (decimal)(i.ProducedQuantity ?? 0));
            // 월간 보고서와 같이 여러 제품의 계량표 원가를 실제 생산 개수에 비례해 배분한다.
            foreach (var item in run.Items)
                if (item.ProducedQuantity is > 0)
                    yield return new(item.ProductId, at, run.Completion!.Cost * item.ProducedQuantity.Value / total,
                        item.ProducedQuantity.Value);
        }
    }

    private static DateTimeOffset OrderTime(CommerceOrder order) => order.OrderedAt ?? order.ChangedAt;

    private static (decimal Cost, decimal? UnitCost) OrderCosts(IEnumerable<CommerceOrder> sales,
        IEnumerable<ProductionCost> history)
    {
        using var orders = sales.OrderBy(OrderTime).GetEnumerator();
        var more = orders.MoveNext();
        decimal cost = 0, produced = 0, sold = 0, materials = 0;
        var missing = false;

        // 같은 원가가 적용되는 주문 수량을 먼저 합산한 뒤 나눠 단위 원가의 중간 반올림을 피한다.
        void Accumulate(DateTimeOffset? before)
        {
            decimal quantity = 0;
            while (more && (before == null || OrderTime(orders.Current) < before))
            {
                quantity += orders.Current.Quantity;
                more = orders.MoveNext();
            }
            if (quantity == 0) return;
            sold += quantity;
            if (produced == 0) missing = true;
            else materials += cost * quantity / produced;
        }

        foreach (var batch in history)
        {
            Accumulate(batch.At);
            if (!more) break;
            cost += batch.Cost;
            produced += batch.Units;
        }
        Accumulate(null);
        return (materials, missing || sold == 0 ? null : materials / sold);
    }

    public static SettlementReport Settlement(Workshop w, string from, string to)
    {
        var start = Date(from);
        var end = Date(to);
        Require(end.DayNumber - start.DayNumber is >= 0 and < 366, "정산 기간은 시작일부터 최대 366일까지 선택해 주세요.");
        bool InPeriod(DateOnly day) => day >= start && day <= end;
        static DateOnly Korea(DateTimeOffset time) => DateOnly.FromDateTime(time.ToOffset(TimeSpan.FromHours(9)).DateTime);

        var limitations = new List<string> { "인건비, 포장비, 수수료, 배송비 수입은 반영하지 않았어요." };
        var lessons = w.Bookings.Where(b => b.Status == "completed" && InPeriod(Date(b.Date))).ToList();
        var fees = lessons.Sum(b => b.Price ?? 0);
        var lessonCost = lessons.Sum(b => b.Completion?.Cost ?? 0);
        var classes = new SettlementClasses(lessons.Count, lessons.Count(b => b.Price.HasValue), fees, lessonCost, fees - lessonCost);
        if (classes.Priced < classes.Count) limitations.Add("수업료 미입력 건은 재료비만 반영했어요.");

        var catalog = w.Products.ToDictionary(p => p.Name);
        var history = ProductionCosts(w).OrderBy(c => c.At).ToLookup(c => c.ProductId);
        var orders = CurrentOrders(w).Where(o => InPeriod(Korea(OrderTime(o)))).ToList();
        decimal Amount(CommerceOrder o) => o.Amount ?? (catalog.GetValueOrDefault(o.Product)?.Price ?? 0) * o.Quantity;
        var products = new List<SettlementProduct>();
        var sales = orders.Where(o => o.Status is not ("취소" or "반품완료"));
        foreach (var group in sales.GroupBy(o => o.Product))
        {
            var product = catalog.GetValueOrDefault(group.Key);
            var id = product?.Id ?? "";
            if (product == null && group.Any(o => o.Amount == null))
                limitations.Add($"{group.Key} 주문 중 주문 금액과 판매가가 모두 없는 건은 매출에서 제외했어요.");
            var (cost, unitCost) = OrderCosts(group, history[id]);
            if (unitCost == null)
                limitations.Add($"{group.Key} 주문 중 주문 시점까지 완료된 생산 기록이 없는 건은 단위 재료비를 알 수 없어 원가에서 제외했어요.");
            var amount = group.Sum(Amount);
            products.Add(new(id, group.Key, group.Count(), group.Sum(o => (long)o.Quantity), amount,
                unitCost, cost, amount - cost, SettlementMargin(amount - cost, amount)));
        }

        var store = new SettlementStore(orders.Count, products.Sum(p => p.Revenue),
            orders.Where(o => o.Status == "취소").Sum(Amount), orders.Where(o => o.Status == "반품완료").Sum(Amount));
        var receipts = w.Receipts.Where(r => InPeriod(Korea(r.ConfirmedAt))).ToList();
        var purchases = new SettlementPurchases(receipts.Count, receipts.Sum(r => r.ShippingFee + r.Lines.Sum(l => l.Item.Amount)));
        var revenue = fees + store.Revenue;
        var materials = lessonCost + products.Sum(p => p.MaterialCost);
        var profit = revenue - materials;
        return new(from, to, classes, products, store, purchases, revenue, materials, profit,
            SettlementMargin(profit, revenue), limitations);
    }
}
