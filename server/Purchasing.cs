using System.Text.Json;

namespace Mungs;

public record PurchaseLine(string IngredientId, string Supplier, decimal PackGrams, decimal PackPrice, int Packs);
public record Purchase(string Id, string From, string To, string Actor, string Status,
    List<PurchaseLine> Lines, decimal Amount, string? DecidedBy = null);

public static class Purchasing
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
            if (!request.Lines.SequenceEqual(current.Lines))
                throw new ArgumentException("수량이나 상품 정보가 바뀌었어요. 기존 요청을 취소하고 다시 요청해 주세요.");
            if (request.Amount>limit) throw new ArgumentException("건별 승인 한도를 초과했어요. 요청을 취소하고 구매 계획을 확인해 주세요.");
        }
        var updated = request with { Status=approve?"Completed":"Cancelled", DecidedBy=actor };
        var ingredients = w.Ingredients.Select(i=>{
            var line=request.Lines.FirstOrDefault(l=>l.IngredientId==i.Id);
            if (!approve || line==null) return i;
            decimal next=i.Incoming + line.PackGrams*line.Packs;
            if (next>100_000_000) throw new ArgumentException("입고 예정량이 너무 많아요.");
            return i with { Incoming=next };
        }).ToList();
        return w with
        {
            Ingredients=ingredients,
            Purchases=w.Purchases.Select(p=>p.Id==request.Id?updated:p).ToList()
        };
    }

    private static Purchase Quote(Workshop w, string from, string to, string actor)
    {
        var plan=Domain.Calculate(w,from,to);
        var lines=plan.Needs.Where(n=>n.Packs>0).Select(n=>{
            var i=w.Ingredients.Single(i=>i.Id==n.IngredientId);
            return new PurchaseLine(i.Id,i.Supplier,i.PackGrams,i.PackPrice,n.Packs);
        }).ToList();
        return new(Guid.NewGuid().ToString("N"),from,to,actor,Pending,lines,plan.Amount);
    }
    public static Purchase HidePrice(Purchase p) => p with
    {
        Amount=0, Lines=p.Lines.Select(l=>l with { PackPrice=0 }).ToList()
    };
}
