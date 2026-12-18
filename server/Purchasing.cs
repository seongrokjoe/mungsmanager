using System.Text.Json;

namespace Mungs;

public record PurchaseLine(string IngredientId, string Supplier, decimal PackGrams, decimal PackPrice, int Packs,
    string? ProductId = null, string Name = "", int LeadDays = 0, int Priority = 1,
    decimal ShippingFee = 0, decimal FreeShippingThreshold = 0, string Reason = "")
{
    public decimal Subtotal => PackPrice * Packs;
}
public record SupplierTotal(string Supplier, decimal Subtotal, decimal ShippingFee, decimal FreeShippingThreshold,
    decimal Remaining, decimal Amount, string Reason);
public record UnavailableItem(string IngredientId, string Reason);
public record Purchase(string Id, string From, string To, string Actor, string Status,
    List<PurchaseLine> Lines, decimal Amount, string? DecidedBy = null)
{
    public List<SupplierTotal> SupplierTotals { get; init; } = [];
}

public static partial class Purchasing
{
    public const string Pending = "ApprovalRequired";
    public static Workshop Change(Workshop w, string path, JsonElement body, string actor, decimal limit)
    {
        if (path == "purchases")
        {
            if (!body.TryGetProperty("from",out var from) || from.ValueKind != JsonValueKind.String ||
                !body.TryGetProperty("to",out var to) || to.ValueKind != JsonValueKind.String)
                throw new ArgumentException("장보기 기간을 선택해 주세요.");
            var draft = Quote(w, from.GetString()!, to.GetString()!, actor);
            if (draft.Lines.Count==0) throw new ArgumentException("구매할 재료가 없어요.");
            if (w.Purchases.Any(p=>p.Status==Pending && p.Lines.Any(line=>draft.Lines.Any(d=>d.IngredientId==line.IngredientId))))
                throw new ArgumentException("승인 대기 중인 재료가 있어요. 기존 요청을 먼저 처리해 주세요.");
            return w with { Purchases=[draft, ..w.Purchases] };
        }
        var parts=path.Split('/');
        if (parts is not ["purchases", _, "approve" or "cancel"])
            throw new ArgumentException("지원하지 않는 구매 요청입니다.");
        var request = w.Purchases.SingleOrDefault(p=>p.Id==parts[1] && p.Status==Pending)
            ?? throw new ArgumentException("대기 중인 요청이 없어요. 새로고침해 주세요.");
        bool approve=parts[2]=="approve";
        if (approve)
        {
            var current = Quote(w,request.From,request.To,actor);
            if (request.Amount != current.Amount || request.Lines.Count != current.Lines.Count ||
                !request.Lines.Zip(current.Lines, SameQuote).All(equal => equal))
                throw new ArgumentException("수량이나 상품 정보가 바뀌었어요. 기존 요청을 취소하고 다시 요청해 주세요.");
            if (request.Amount>limit) throw new ArgumentException("건별 승인 한도를 초과했어요. 요청을 취소하고 구매 계획을 확인해 주세요.");
        }
        var updated = request with { Status=approve?"Completed":"Cancelled", DecidedBy=actor };
        var result = w with
        {
            Purchases=w.Purchases.Select(p=>p.Id==request.Id?updated:p).ToList()
        };
        if (!approve) return result;
        var ledger = new Domain.Ledger(result, actor);
        foreach (var line in request.Lines)
            ledger.Incoming(line.IngredientId, line.PackGrams * line.Packs, "구매 승인", purchaseId: request.Id);
        return ledger.Finish();
    }

    private static Purchase Quote(Workshop w, string from, string to, string actor)
    {
        var plan=Domain.Calculate(w,from,to);
        if (plan.Unavailable.Count > 0)
            throw new ArgumentException("구매할 수 없는 재료가 있어요. 대체 상품을 확인해 주세요.");
        return new(Guid.NewGuid().ToString("N"),from,to,actor,Pending,plan.PurchaseLines,plan.Amount)
            { SupplierTotals = plan.SupplierTotals };
    }

    private static bool SameQuote(PurchaseLine saved, PurchaseLine current)
    {
        // v1 대기 건은 기존 기본 상품에 한해 당시 저장한 필드를 대조한다.
        if (saved.ProductId == null)
            return current.ProductId == "default-" + saved.IngredientId &&
                saved == new PurchaseLine(current.IngredientId, current.Supplier, current.PackGrams, current.PackPrice, current.Packs);
        return saved == current with { Reason = saved.Reason };
    }

    public static PurchaseLine HidePrice(PurchaseLine line) =>
        line with { PackPrice = 0, ShippingFee = 0, FreeShippingThreshold = 0 };

    public static Purchase HidePrice(Purchase p) => p with
    {
        Amount=0, Lines=p.Lines.Select(HidePrice).ToList(), SupplierTotals=[]
    };
}
