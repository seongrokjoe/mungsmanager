namespace Mungs;

public static partial class Domain
{
    public record ProductMonth(string? ProductId, string Name, int Target, long Planned, long Completed,
        int Ordered, int Cancelled, int Shipped, int Open, long Stock, long Available, int LegacyShipped);
    public record MonthlyProduction(string Month, List<ProductMonth> Products);

    public static MonthlyProduction Monthly(Workshop w, string month)
    {
        CheckMonth(month);
        bool InMonth(string date) => date.StartsWith(month + "-", StringComparison.Ordinal);
        var batches = w.Batches.Where(b => InMonth(b.Date) && b.Status != "cancelled").ToLookup(b => b.Name);
        var runs = w.ProductionRuns.Where(r => InMonth(r.StartDate) && r.Status != "cancelled")
            .SelectMany(r => r.Items).ToLookup(i => i.ProductId);
        var orders = CurrentOrders(w).ToLookup(o => o.Product);
        var historical = MockSetup.SampleOrders().Where(o => o.Status == "배송완료").Select(o => o.Id).ToHashSet();
        var products = w.Products.ToDictionary(p => p.Name);
        var targets = w.ProductionTargets.Where(t => t.Month == month).ToDictionary(t => t.ProductId);
        var orderMonth = w.MockOrderMonth == month;
        var hasOrders = string.CompareOrdinal(w.MockOrderMonth, month) <= 0;

        // LOT의 현재 잔량에 조회 월 이후 출고분을 더해서 월말 재고를 복원한다.
        var future = w.Shipments.Where(s => string.CompareOrdinal(s.ShippedAt[..7], month) > 0)
            .SelectMany(s => s.Lines).ToLookup(l => l.LotId);
        var lots = w.FinishedLots.Where(l => string.CompareOrdinal(l.ProducedAt[..7], month) <= 0).ToLookup(l => l.ProductName);
        var dispatched = w.Shipments.Where(s => string.CompareOrdinal(s.ShippedAt[..7], month) <= 0)
            .ToDictionary(s => s.OrderId);
        var names = products.Keys.Union(batches.Select(g => g.Key)).Union(lots.Select(g => g.Key))
            .Union(orders.Select(g => g.Key));
        var rows = names.Select(name =>
        {
            var id = products.GetValueOrDefault(name)?.Id;
            var target = id == null ? 0 : targets.GetValueOrDefault(id)?.Quantity ?? 0;
            var planned = batches[name].Where(b => b.Status == "planned").Sum(b => (long)b.Quantity);
            var completed = batches[name].Where(b => b.Status == "completed").Sum(b => (long)b.Quantity);
            if (id != null)
            {
                planned += runs[id].Where(i => i.ProducedQuantity == null).Sum(i => (long)i.ExpectedQuantity);
                completed += runs[id].Sum(i => (long)(i.ProducedQuantity ?? 0));
            }
            var ordered = orderMonth ? orders[name].Sum(o => o.Quantity) : 0;
            var cancelled = orderMonth ? orders[name].Where(o => o.Status == "취소").Sum(o => o.Quantity) : 0;
            var legacy = orderMonth ? orders[name].Where(o => historical.Contains(o.Id)).Sum(o => o.Quantity) : 0;
            var shipped = legacy + orders[name].Where(o => dispatched.TryGetValue(o.Id, out var s) && InMonth(s.ShippedAt))
                .Sum(o => o.Quantity);
            var open = hasOrders ? orders[name].Where(o => o.Status != "취소" &&
                !dispatched.ContainsKey(o.Id) && !historical.Contains(o.Id))
                .Sum(o => o.Quantity) : 0;
            var stock = lots[name].Sum(l => (long)l.Remaining + future[l.Id].Sum(line => line.Quantity));
            return new ProductMonth(id, name, target, planned, completed, ordered, cancelled, shipped,
                open, stock, stock - open, legacy);
        }).ToList();
        return new(month, rows);
    }

    public record ProductSales(string ProductId, string Name, int Shipped, decimal Revenue,
        decimal MaterialCost, decimal GrossProfit, decimal Margin);
    public record MonthlyReport(string Month, decimal ClassMaterialCost, decimal ProductionMaterialCost,
        decimal ClassRevenue, List<ProductSales> Products, decimal Revenue, decimal ShippedMaterialCost,
        decimal GrossProfit, decimal Margin);

    public static MonthlyReport Report(Workshop w, string month)
    {
        CheckMonth(month);
        bool InMonth(string date) => date.StartsWith(month + "-", StringComparison.Ordinal);
        static decimal Margin(decimal profit, decimal sales) => sales == 0 ? 0 :
            decimal.Round(profit * 100 / sales, 2, MidpointRounding.AwayFromZero);

        var classes = w.Bookings.Where(b => InMonth(b.Date) && b.Status == "completed").Sum(b => b.Completion?.Cost ?? 0);
        var production = w.Batches.Where(b => InMonth(b.Date) && b.Status == "completed").Sum(b => b.Completion?.Cost ?? 0);
        var runs = w.ProductionRuns.Where(r => r.Status == "completed").ToDictionary(r => r.Id);
        production += runs.Values.Where(r => InMonth(r.StartDate)).Sum(r => r.Completion!.Cost);
        var batches = w.Batches.ToDictionary(b => b.Id);
        var lots = w.FinishedLots.ToDictionary(l => l.Id);
        var shipments = w.Shipments.Where(s => InMonth(s.ShippedAt)).ToLookup(s => s.ProductId);
        var products = w.Products.Select(p =>
        {
            var sales = shipments[p.Id];
            var quantity = sales.Sum(s => s.Lines.Sum(l => l.Quantity));
            var revenue = sales.Sum(s => s.UnitPrice * s.Lines.Sum(l => l.Quantity));
            var materials = sales.SelectMany(s => s.Lines).GroupBy(l => lots[l.LotId].BatchId).Sum(group =>
            {
                // 여러 제품이 한 계량표를 공유하면 실제 생산 개수에 비례해 확정 원가를 배분한다.
                if (runs.TryGetValue(group.Key, out var run))
                    return run.Completion!.Cost * group.Sum(l => (decimal)l.Quantity) /
                        run.Items.Sum(i => (decimal)i.ProducedQuantity!.Value);
                var batch = batches[group.Key];
                // 한 생산 건의 출고량을 먼저 합산해 단위 원가를 중간에 반올림하지 않는다.
                return batch.Completion!.Cost * group.Sum(l => (decimal)l.Quantity) / batch.Quantity;
            });
            return new ProductSales(p.Id, p.Name, quantity, revenue, materials, revenue - materials,
                Margin(revenue - materials, revenue));
        }).ToList();
        var total = products.Sum(p => p.Revenue);
        var cost = products.Sum(p => p.MaterialCost);
        var profit = total - cost - classes;
        return new(month, classes, production, 0, products, total, cost, profit, Margin(profit, total));
    }
}
