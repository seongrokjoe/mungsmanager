using System.Globalization;

namespace Mungs;

public static partial class Domain
{
    private record StockChange(string IngredientId, string Kind, decimal Grams, string Note = "",
        string? ExpiresAt = null, string LotNote = "", string? LotId = null, string Reason = "");

    // 같은 날 입고된 동기한 LOT은 목록에 추가된 순서로 사용한다.
    private static IEnumerable<StockLot> InOrder(IEnumerable<StockLot> lots) =>
        lots.Where(l => l.Remaining > 0)
            .OrderBy(l => l.ExpiresAt == null)
            .ThenBy(l => l.ExpiresAt, StringComparer.Ordinal)
            .ThenBy(l => l.ReceivedAt, StringComparer.Ordinal);

    public static List<StockLot> Expiring(Workshop w, DateOnly today)
    {
        var through = today.AddDays(7).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        return InOrder(w.Lots).Where(l => l.ExpiresAt != null && string.CompareOrdinal(l.ExpiresAt, through) <= 0).ToList();
    }

    private static Workshop Stock(Workshop w, StockChange input, string actor)
    {
        var i = Previous(w.Ingredients, input.IngredientId, x => x.Id)
            ?? throw new ArgumentException("재료를 선택해 주세요.");
        var grams = Measure(input.Grams, "수량", input.Kind is "count" or "incoming");
        var note = Text(input.Note, "메모", 1000, true);
        var reason = Text(input.Reason, "사유", 100, true);
        var lotNote = Text(input.LotNote, "LOT 메모", 1000, true);
        Require(input.Kind == "receive" || (input.ExpiresAt == null && lotNote == ""),
            "소비기한과 LOT 메모는 입고할 때만 지정할 수 있어요.");
        Require(input.Kind == "discard" || input.LotId == null, "폐기할 때만 LOT을 선택할 수 있어요.");
        if (input.ExpiresAt != null) Date(input.ExpiresAt);
        if (input.Kind == "count" && reason == "기타") Require(note != "", "기타 사유를 메모에 입력해 주세요.");

        var ledger = new Ledger(w, actor);
        switch (input.Kind)
        {
            case "receive":
                ledger.Receive(i.Id, grams, reason, note, input.ExpiresAt, lotNote);
                break;
            case "count":
                if (grams > i.Stock)
                    ledger.AddLot(i, grams - i.Stock, "count", reason, note, null, "실사 증가분");
                else if (grams < i.Stock)
                    ledger.Take(i.Id, i.Stock - grams, "count", reason, note);
                else
                    ledger.Record(i.Id, null, 0, "count", reason, note);
                break;
            case "incoming":
                ledger.Incoming(i.Id, grams - i.Incoming, reason, note);
                break;
            case "discard":
                ledger.Take(i.Id, grams, "discard", reason, note, input.LotId);
                break;
            default:
                throw new ArgumentException("재고 처리 방법을 선택해 주세요.");
        }
        return ledger.Finish();
    }

    private static Workshop Consume(Workshop w, Sheet sheet, string actor, string? bookingId = null, string? batchId = null)
    {
        var ledger = new Ledger(w, actor, bookingId, batchId);
        foreach (var part in sheet.RawParts)
            ledger.Take(part.IngredientId, part.Grams, "consume", "제조 완료");
        return ledger.Finish();
    }

    // 한 요청의 변경만 모은 뒤 완료 상태와 함께 한 스냅샷으로 저장한다.
    internal sealed class Ledger(Workshop w, string actor, string? bookingId = null, string? batchId = null,
        DateTimeOffset? now = null)
    {
        private readonly string at = (now ?? DateTimeOffset.UtcNow).ToOffset(TimeSpan.FromHours(9))
            .ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);
        private readonly Dictionary<string, Ingredient> ingredients = w.Ingredients.ToDictionary(i => i.Id);
        private readonly Dictionary<string, StockLot> lots = w.Lots.ToDictionary(l => l.Id);
        private readonly List<StockMovement> movements = [];

        public void Record(string ingredientId, string? lotId, decimal delta, string kind, string reason,
            string note = "", string? purchaseId = null) =>
            movements.Add(new(at, ingredientId, lotId, delta, kind, reason, note, actor, bookingId, batchId, purchaseId));

        public void Incoming(string ingredientId, decimal delta, string reason, string note = "", string? purchaseId = null)
        {
            var i = ingredients[ingredientId];
            var next = i.Incoming + delta;
            Require(next is >= 0 and <= 100_000_000, "입고 예정량을 확인해 주세요.");
            ingredients[i.Id] = i with { Incoming = next };
            Record(i.Id, null, delta, "incoming", reason, note, purchaseId);
        }

        public string Receive(string ingredientId, decimal grams, string reason, string note, string? expiresAt, string lotNote)
        {
            var i = ingredients[ingredientId];
            var lotId = AddLot(i, grams, "receive", reason, note, expiresAt, lotNote);
            var matched = Math.Min(i.Incoming, grams);
            if (matched > 0) Incoming(i.Id, -matched, "입고 반영");
            return lotId;
        }

        public string AddLot(Ingredient i, decimal grams, string kind, string reason, string note,
            string? expiresAt, string lotNote)
        {
            var stock = i.Stock + grams;
            Require(stock <= 100_000_000, $"{i.Name} 보유량이 너무 많아요. 단위를 확인해 주세요.");
            var id = Id("");
            lots.Add(id, new(id, i.Id, grams, at[..10], expiresAt, lotNote));
            ingredients[i.Id] = i with { Stock = stock };
            Record(i.Id, id, grams, kind, reason, note);
            return id;
        }

        public void Take(string ingredientId, decimal grams, string kind, string reason, string note = "", string? lotId = null)
        {
            var i = ingredients[ingredientId];
            Require(i.Stock >= grams, kind == "discard" ? $"{i.Name} 보유량을 초과해 폐기할 수 없어요."
                : $"{i.Name} 재고가 {grams - i.Stock:0.##################}g 부족해요. 먼저 입고를 처리해 주세요.");
            var remaining = grams;
            var candidates = InOrder(lots.Values.Where(l => l.IngredientId == i.Id && (lotId == null || l.Id == lotId)));
            foreach (var lot in candidates)
            {
                var used = Math.Min(remaining, lot.Remaining);
                lots[lot.Id] = lot with { Remaining = lot.Remaining - used };
                Record(i.Id, lot.Id, -used, kind, reason, note);
                remaining -= used;
                if (remaining == 0) break;
            }
            Require(lotId == null || remaining == 0, "선택한 LOT의 재료와 잔량을 확인해 주세요.");
            if (remaining > 0) Record(i.Id, null, -remaining, kind, reason, note);
            ingredients[i.Id] = i with { Stock = i.Stock - grams, Unassigned = i.Unassigned - remaining };
        }

        public Workshop Finish()
        {
            var totals = lots.Values.GroupBy(l => l.IngredientId).ToDictionary(g => g.Key, g => g.Sum(l => l.Remaining));
            foreach (var i in ingredients.Values)
                Require(i.Unassigned >= 0 && i.Stock == i.Unassigned + totals.GetValueOrDefault(i.Id),
                    $"{i.Name} 보유량과 LOT 잔량이 일치하지 않아요.");
            return w with
            {
                Ingredients = [..ingredients.Values], Lots = [..lots.Values],
                StockMovements = [..movements, ..w.StockMovements]
            };
        }
    }
}
