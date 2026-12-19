using System.Security.Cryptography;
using System.Text.Json;

namespace Mungs;

public record ReceiptItem(string Name, int Quantity, decimal Amount, string? ExpiresAt = null);
public record ReceiptInput(string Supplier, string Date, List<ReceiptItem> Items, decimal ShippingFee = 0);
public record ReceiptMatch(ReceiptItem Item, string Match, string? ProductId, string? IngredientId,
    string? ProductName, decimal Grams, decimal PackPrice, string? LotId = null);
public record ReceiptPreview(int Revision, string PreviewId, string ReceiptId, string Supplier, string Date,
    List<ReceiptMatch> Lines, bool AlreadyConfirmed, decimal ShippingFee = 0);
public record ConfirmedReceipt(string Id, string Supplier, string Date, List<ReceiptMatch> Lines,
    DateTimeOffset ConfirmedAt, string Actor, decimal ShippingFee = 0);

public interface IReceiptReader
{
    ReceiptInput Read(JsonElement body);
}

public sealed class MockReceiptReader : IReceiptReader
{
    public ReceiptInput Read(JsonElement body) =>
        body.ValueKind == JsonValueKind.Object && body.TryGetProperty("receipt", out var receipt)
            && receipt.Deserialize<ReceiptInput>(Domain.Input) is { } input
            ? input : throw new ArgumentException("영수증 항목을 입력해 주세요.");
}

public static partial class Domain
{
    private static string Fingerprint(object value) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value)));

    public static ReceiptPreview PreviewReceipt(Workshop w, int revision, ReceiptInput input)
    {
        var supplier = Text(input.Supplier, "구매처");
        Date(input.Date);
        Require(input.ShippingFee is >= 0 and <= 10_000_000 && decimal.Truncate(input.ShippingFee) == input.ShippingFee,
            "영수증 배송비는 0~1천만 원 사이의 정수로 입력해 주세요.");
        Require(input.Items.Count is > 0 and <= 200, "영수증은 1~200개 품목으로 입력해 주세요.");
        var catalog = InitializeCatalog(w).Catalog.Where(p => p.Active && p.Supplier == supplier).ToList();
        var lines = new List<ReceiptMatch>();
        foreach (var row in input.Items)
        {
            if (row == null) throw new ArgumentException("영수증 품목을 확인해 주세요.");
            var item = row with { Name = Text(row.Name, "품목명", 200) };
            Require(item.Quantity > 0 && item.Amount >= 0 && decimal.Truncate(item.Amount) == item.Amount
                && item.Amount <= 1_000_000_000m * item.Quantity, "품목 수량과 합계 금액을 확인해 주세요.");
            if (item.ExpiresAt != null) Date(item.ExpiresAt);
            var matches = catalog.Where(p => p.Name.Equals(item.Name, StringComparison.OrdinalIgnoreCase)).ToList();
            var kind = "exact";
            if (matches.Count == 0)
            {
                kind = "contains";
                matches = catalog.Where(p => p.Name.Contains(item.Name, StringComparison.OrdinalIgnoreCase)
                    || item.Name.Contains(p.Name, StringComparison.OrdinalIgnoreCase)).ToList();
            }
            var product = matches.Count == 1 ? matches[0] : null;
            if (product == null) kind = matches.Count == 0 ? "unmatched" : "ambiguous";
            var price = decimal.Round(item.Amount / item.Quantity, 0, MidpointRounding.AwayFromZero);
            lines.Add(new(item, kind, product?.Id, product?.IngredientId, product?.Name,
                (product?.PackGrams ?? 0) * item.Quantity, price));
        }

        // 소비기한은 확인 단계에서도 선택할 수 있다. 순서를 바꾸거나 다시 미리 봐도 같은 영수증이다.
        var items = lines.Select(l => new { Name = l.Item.Name.ToUpperInvariant(), l.Item.Quantity,
            Amount = (long)l.Item.Amount }).ToArray();
        var receiptId = Fingerprint(new { supplier, input.Date,
            Items = items.OrderBy(i => i.Name, StringComparer.Ordinal).ThenBy(i => i.Quantity).ThenBy(i => i.Amount) });
        var previewId = Fingerprint(new { revision, receiptId, items, Products = lines.Select(l => l.ProductId) });
        // 배송비 변경 시 재확인을 요구하되 같은 영수증을 다시 입고할 수 없도록 식별자는 유지한다.
        if (input.ShippingFee != 0) previewId = Fingerprint(new { previewId, ShippingFee = (int)input.ShippingFee });
        return new(revision, previewId, receiptId, supplier, input.Date, lines, w.Receipts.Any(r => r.Id == receiptId),
            input.ShippingFee);
    }

    public static Workshop ConfirmReceipt(Workshop w, int revision, JsonElement body, IReceiptReader reader,
        string actor, DateTimeOffset now)
    {
        w = InitializeCatalog(w);
        var preview = PreviewReceipt(w, revision, reader.Read(body));
        Require(!preview.AlreadyConfirmed, "이미 입고한 영수증이에요.");
        Require(body.TryGetProperty("previewId", out var id) && id.ValueKind == JsonValueKind.String &&
            id.GetString() == preview.PreviewId, "영수증을 다시 미리 보고 확인해 주세요.");
        Require(preview.Lines.All(l => l.ProductId != null), "상품이 하나로 연결되지 않은 품목을 먼저 확인해 주세요.");

        var ledger = new Ledger(w, actor, now: now);
        var lines = new List<ReceiptMatch>();
        foreach (var line in preview.Lines)
        {
            var lot = ledger.Receive(line.IngredientId!, Measure(line.Grams, "입고량"), "영수증 입고", "",
                line.Item.ExpiresAt, $"{preview.Supplier} · {preview.Date}");
            lines.Add(line with { LotId = lot });
        }
        var next = ledger.Finish();
        foreach (var line in lines)
        {
            var product = next.Catalog.Single(p => p.Id == line.ProductId);
            next = SaveCatalog(next, product with { PackPrice = line.PackPrice }, "receipt", now);
        }
        var saved = new ConfirmedReceipt(preview.ReceiptId, preview.Supplier, preview.Date, lines,
            now.ToOffset(TimeSpan.FromHours(9)), actor, preview.ShippingFee);
        return next with { Receipts = [saved, ..w.Receipts] };
    }
}
