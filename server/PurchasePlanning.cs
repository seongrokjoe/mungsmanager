using System.Globalization;

namespace Mungs;

public static partial class Purchasing
{
    internal static Plan Plan(Workshop w, List<Sheet> sheets, List<Need> needs, decimal cost)
    {
        var catalog = w.Catalog.Where(p => p.Active).ToLookup(p => p.IngredientId);
        var choices = new List<List<PurchaseLine>>();
        var unavailable = new List<UnavailableItem>();
        foreach (var need in needs.Where(n => n.Shortage > 0))
        {
            var products = catalog[need.IngredientId].OrderBy(p => p.Priority).ThenBy(p => p.LeadDays)
                .ThenByDescending(p => p.IsDefault).ThenBy(p => p.Id, StringComparer.Ordinal).ToList();
            var options = new List<PurchaseLine>();
            foreach (var p in products.Where(p => !p.SoldOut))
            {
                var count = decimal.Ceiling(need.Shortage / p.PackGrams);
                if (count > int.MaxValue) continue;
                var reason = products[0].SoldOut ? $"{products[0].Priority}순위 상품이 품절되어 " : "";
                if (options.Count > 0) reason += "배송비 포함 총액을 줄이는 대안으로 ";
                options.Add(new(p.IngredientId, p.Supplier, p.PackGrams, p.PackPrice, (int)count,
                    p.Id, p.Name, p.LeadDays, p.Priority, p.ShippingFee, p.FreeShippingThreshold,
                    reason + $"{p.Priority}순위 상품을 선택했어요."));
            }
            if (options.Count > 0) choices.Add(options);
            else unavailable.Add(new(need.IngredientId, products.Count == 0 ? "활성 상품이 없어요." :
                products.All(p => p.SoldOut) ? "모든 상품이 품절됐어요." : "필요한 포장 수가 너무 많아요."));
        }

        var lines = Optimize(choices);
        var totals = lines.GroupBy(l => l.Supplier).Select(group =>
        {
            var (subtotal, shipping, threshold, remaining) = Shipping(group);
            var reason = shipping == 0 ? "무료배송이에요." : threshold == 0 ? "배송비가 한 번 부과돼요." :
                $"무료배송까지 {remaining.ToString("N0", CultureInfo.InvariantCulture)}원 부족해요.";
            return new SupplierTotal(group.Key, subtotal, shipping, threshold, remaining, subtotal + shipping, reason);
        }).ToList();
        var selected = lines.ToDictionary(l => l.IngredientId);
        var priced = needs.Select(n => selected.TryGetValue(n.IngredientId, out var line)
            ? n with { Packs = line.Packs, Amount = line.Subtotal } : n).ToList();
        return new(sheets, priced, cost, totals.Sum(t => t.Amount))
            { PurchaseLines = lines, SupplierTotals = totals, Unavailable = unavailable };
    }

    private static (decimal Subtotal, decimal Fee, decimal Threshold, decimal Remaining) Shipping(
        IEnumerable<PurchaseLine> group)
    {
        var subtotal = group.Sum(l => l.Subtotal);
        var fee = group.Max(l => l.ShippingFee);
        var threshold = group.Any(l => l.ShippingFee > 0 && l.FreeShippingThreshold == 0)
            ? 0 : group.Max(l => l.FreeShippingThreshold);
        var remaining = fee > 0 ? Math.Max(0, threshold - subtotal) : 0;
        return (subtotal, threshold > 0 && remaining == 0 ? 0 : fee, threshold, remaining);
    }

    private static List<PurchaseLine> Optimize(List<List<PurchaseLine>> choices)
    {
        var selected = choices.Select(options => options[0]).ToList();
        if (choices.All(options => options.Count == 1)) return selected;

        static decimal Total(List<PurchaseLine> lines) => lines.GroupBy(l => l.Supplier).Sum(group =>
        {
            var price = Shipping(group);
            return price.Subtotal + price.Fee;
        });

        var best = Total(selected);
        void Compare(List<PurchaseLine> candidate)
        {
            var total = Total(candidate);
            if (total >= best) return;
            selected = candidate;
            best = total;
        }

        void TryAlternatives()
        {
            for (int i = 0; i < choices.Count; i++)
                foreach (var line in choices[i])
                {
                    if (selected[i] == line) continue;
                    List<PurchaseLine> candidate = [..selected];
                    candidate[i] = line;
                    Compare(candidate);
                }
        }

        TryAlternatives();
        // 한 품목만 옮기면 배송비가 늘지만 함께 옮기면 무료배송이 되는 경우도 비교한다.
        foreach (var supplier in choices.SelectMany(c => c).GroupBy(l => l.Supplier).OrderBy(g => g.Key, StringComparer.Ordinal))
        {
            var bundle = supplier.GroupBy(l => l.IngredientId).ToDictionary(g => g.Key, g => g.MinBy(l => l.Subtotal)!);
            if (bundle.Count > 1)
                Compare(selected.Select(l => bundle.GetValueOrDefault(l.IngredientId, l)).ToList());
        }
        TryAlternatives();
        return selected;
    }
}
