using System.Globalization;
using System.Security.Claims;
using System.Text.RegularExpressions;

namespace Mungs;

public static partial class Assistant
{
    public record Query(string Text);
    public record StockIntent(string IngredientId, string Kind, decimal Grams, string Note);
    public record Answer(int Revision, string Text, StockIntent? Preview = null);

    private static readonly Dictionary<string, decimal> Numbers = new()
    {
        ["한"]=1, ["두"]=2, ["세"]=3, ["네"]=4, ["다섯"]=5
    };

    [GeneratedRegex(@"^(?:을|를|이|가|은|는)?(?:현재)?(?<amount>[0-9]{1,8}(?:\.[0-9]{1,3})?|한|두|세|네|다섯)(?<unit>팩|개|kg|g|그램|킬로)(?<kind>입고|남았|남음|남아|실사)(?:했어|됐어|어요|어|해줘|줘|했어요|됐어요)?[.!]?$")]
    private static partial Regex StockPattern();

    public static void Map(WebApplication app)
    {
        app.MapPost("/api/assistant", async (Query query, Store store, ClaimsPrincipal user) =>
        {
            if (string.IsNullOrWhiteSpace(query.Text) || query.Text.Length > 200)
                throw new ArgumentException("200자 이내의 질문을 입력해 주세요.");
            var (revision, w) = await store.Read();
            return Interpret(query.Text, w, revision, Seed.Today, !user.IsInRole("staff"));
        }).RequireAuthorization();
    }

    public static Answer Interpret(string text, Workshop w, int revision, DateOnly today, bool costs)
    {
        string Compact(string s) => s.Replace(" ","").ToLowerInvariant();
        string G(decimal grams) => grams.ToString("#,0.######", CultureInfo.InvariantCulture)+"g";
        string IdName(string id) => w.Ingredients.First(i=>i.Id==id).Name;
        var q = Compact(text);
        if (Regex.IsMatch(text, @"[0-9.]\s+[0-9.]"))
            return new(revision, "숫자 사이에 공백이 있어요. 수량을 확인해 주세요.");
        var ingredient = w.Ingredients.OrderByDescending(i=>i.Name.Length)
            .FirstOrDefault(i=>q.StartsWith(Compact(i.Name), StringComparison.Ordinal));
        if (ingredient != null)
        {
            if (w.Ingredients.Count(i=>Compact(i.Name)==Compact(ingredient.Name))>1)
                return new(revision,"이름이 같은 재료가 여러 개예요. 재고 관리에서 선택해 주세요.");
            var match = StockPattern().Match(q[Compact(ingredient.Name).Length..]);
            if (match.Success)
            {
                var n = match.Groups["amount"].Value;
                var unit = match.Groups["unit"].Value;
                var qty = Numbers.TryGetValue(n, out var value) ? value : decimal.Parse(n,CultureInfo.InvariantCulture);
                if ((unit is "팩" or "개") && decimal.Truncate(qty) != qty)
                    return new(revision, "낱개나 팩은 정수로 입력하거나 g 단위로 알려주세요.");
                var grams = qty * (unit switch { "팩" or "개" => ingredient.PackGrams, "kg" or "킬로" => 1000, _ => 1 });
                bool receive = match.Groups["kind"].Value=="입고";
                if (grams>100_000_000 || receive && grams==0)
                    return new(revision,"입력한 중량을 다시 확인해 주세요.");
                var stock = receive ? ingredient.Stock+grams : grams;
                if (stock > 100_000_000) return new(revision,"반영 후 보유량이 너무 많아요. 중량을 확인해 주세요.");
                return new(revision, $"{ingredient.Name} {(receive ? "입고" : "실사")} · {G(grams)}\n보유량 {G(ingredient.Stock)} → {G(stock)}\n확인을 누르면 재고에 반영됩니다.",
                    new(ingredient.Id,receive ? "receive" : "count",grams,"업무 비서 확인"));
            }
            if (q.Contains("재고") && !q.Any(char.IsNumber))
                return new(revision,$"{ingredient.Name} 보유량은 {G(ingredient.Stock)}입니다. 입고 예정량은 {G(ingredient.Incoming)}입니다.");
        }
        var dogs = w.Dogs.Where(d=>q.StartsWith(Compact(d.Name),StringComparison.Ordinal)).ToList();
        if (dogs.Count>1 && q.Contains("주의"))
            return new(revision,"이름이 일치하는 강아지가 여러 마리예요. 고객 관리에서 보호자와 함께 확인해 주세요.");
        foreach (var dog in dogs)
        {
            if (q.StartsWith(Compact(dog.Name),StringComparison.Ordinal) && q.Contains("주의"))
                return new(revision,$"{dog.Owner} 보호자님의 {dog.Name} · 주의 재료 " +
                    (dog.Avoid.Count==0 ? "기록 없음" : string.Join(", ", dog.Avoid.Select(IdName))));
        }
        var from = today;
        var to = today;
        if (q.Contains("내일")) from = to = today.AddDays(1);
        else if (q.Contains("이번주"))
        {
            from = today.AddDays(-((int)today.DayOfWeek+6)%7);
            to = from.AddDays(6);
        }
        else if (q.Contains("이번달"))
        {
            from = new(today.Year,today.Month,1);
            to = from.AddMonths(1).AddDays(-1);
        }
        if (new[]{"오늘","내일","이번주","이번달"}.Any(q.StartsWith) &&
            new[]{"재료","부족","준비","장보기","업무","원가"}.Any(q.Contains) &&
            !new[]{"취소","지난","다음","어제","입고","주문","담아","구매해"}.Any(q.Contains))
        {
            bool shortage = q.Contains("부족") || q.Contains("장보기");
            bool classes = q.Contains("수업") && !q.Contains("생산");
            bool production = q.Contains("생산") && !q.Contains("수업");
            var source=classes?w with { Batches=[] }:production?w with { Bookings=[] }:w;
            var plan = Domain.Calculate(source,from.ToString("yyyy-MM-dd"),to.ToString("yyyy-MM-dd"));
            var lines = new List<string>
            {
                (from==to ? $"{from:M/d}" : $"{from:M/d} ~ {to:M/d}") + " · " +
                (shortage ? (classes?"수업":production?"생산":"통합")+" 장보기" : classes ? "수업 준비" : production ? "판매용 생산" : "수업 및 생산 준비")
            };
            foreach (var n in plan.Needs)
            {
                decimal grams = shortage?n.Shortage:classes?n.Classes:production?n.Production:n.Required;
                if (grams <= 0) continue;
                var label = $"{IdName(n.IngredientId)} {G(grams)}";
                if (shortage)
                {
                    var reason = plan.Unavailable.Find(u => u.IngredientId == n.IngredientId)?.Reason;
                    label += " 부족 · " + (reason ?? $"{n.Packs}팩");
                }
                lines.Add(label);
            }
            if (lines.Count==1) lines.Add("해당 재료가 없습니다.");
            if (costs && (!shortage || plan.Unavailable.Count == 0))
                lines.Add(shortage?$"구매 예상 {plan.Amount:N0}원":$"예정 재료비 {plan.Cost:N0}원");
            return new(revision,string.Join("\n",lines));
        }
        return new(revision,"아직 처리하기 어려운 요청이에요. 아래 예시처럼 재료량, 장보기, 입고, 실사 또는 주의 재료를 물어보세요.");
    }
}
