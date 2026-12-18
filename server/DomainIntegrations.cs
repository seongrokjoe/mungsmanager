using System.Globalization;
using System.Text.Json;

namespace Mungs;

public static partial class Domain
{
    public static List<CommerceOrder> CurrentOrders(Workshop w)
    {
        var orders = MockCommerceClient.Replay().GroupBy(o => o.Id).ToDictionary(g => g.Key, g => g.MaxBy(o => o.ChangedAt)!);
        foreach (var o in w.CommerceOrders) orders[o.Id] = o;
        // v5에서 이미 출고한 주문은 송장 정보가 없어도 다시 출고할 수 없다.
        foreach (var shipment in w.Shipments)
            if (orders.TryGetValue(shipment.OrderId, out var o) && o.Status is "결제완료" or "발주확인")
                orders[o.Id] = o with { Status = "배송완료" };
        return orders.Values.OrderBy(o => o.Id, StringComparer.Ordinal).ToList();
    }

    public static CommerceOrder StaffOrder(CommerceOrder order)
    {
        var name = order.OrdererName;
        return order with
        {
            OrdererName = name switch
            {
                null => null, { Length: <= 1 } => "*", { Length: 2 } => name[0] + "*",
                _ => name[0] + new string('*', name.Length - 2) + name[^1]
            },
            OrdererPhone = null, Amount = 0
        };
    }

    private static string? MaskOrderPhone(string? phone)
    {
        if (phone == null) return null;
        var digits = new string(phone.Where(char.IsAsciiDigit).ToArray());
        return digits.Length >= 7 ? $"010-****-{digits[^4..]}" : null;
    }

    private static string? OrderRegion(string? address)
    {
        if (string.IsNullOrWhiteSpace(address)) return null;
        var parts = address.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        var area = parts.TakeWhile(s => s.All(char.IsLetter) && s[^1] is '시' or '도' or '구' or '군')
            .Take(3).ToArray();
        return area.Length == 0 ? null : string.Join(" ", area);
    }

    private record InvoiceInput(string Carrier, string TrackingNumber);

    public static Workshop CommerceAction(Workshop w, string path, JsonElement body, DateTimeOffset now)
    {
        var parts = path.Split('/');
        var old = CurrentOrders(w).SingleOrDefault(o => o.Id == parts[2])
            ?? throw new ArgumentException("주문을 찾을 수 없어요.");
        var at = now.ToOffset(TimeSpan.FromHours(9));
        if (at <= old.ChangedAt) at = old.ChangedAt.AddTicks(1);
        var next = old with { Status = "발주확인", ChangedAt = at };
        if (parts[3] == "invoice")
        {
            var invoice = body.Deserialize<InvoiceInput>(Input) ?? throw new ArgumentException("송장 정보가 필요해요.");
            next = next with { Status = "출고", Carrier = Text(invoice.Carrier, "택배사", 50),
                TrackingNumber = Text(invoice.TrackingNumber, "송장번호", 50) };
        }
        Require(next.Status != old.Status, "이미 처리한 주문이에요.");
        var changed = ApplyOrder(w, next);
        return changed with { PendingCommerce = [..w.PendingCommerce, new(Id(""), next)] };
    }

    internal static void CheckOrderTransition(CommerceOrder prior, CommerceOrder next)
    {
        Require(next.ChangedAt > prior.ChangedAt, "주문 변경 시각을 확인해 주세요.");
        Require(next.Product == prior.Product && (next.Quantity == prior.Quantity ||
            prior.Status == "결제완료" && next.Status == "결제완료"), "주문 상품 또는 수량을 확인해 주세요.");
        var valid = (prior.Status, next.Status) switch
        {
            ("결제완료", "발주확인" or "취소") or ("발주확인", "출고" or "취소") => true,
            ("출고", "배송중") or ("배송중", "배송완료") => true,
            ("배송완료", "반품요청" or "교환요청") => true,
            ("반품요청", "반품완료") or ("교환요청", "교환완료") => true,
            _ => prior.Status == next.Status
        };
        Require(valid, "현재 주문 상태에서 처리할 수 없는 변경이에요.");
    }

    private static Workshop ApplyOrder(Workshop w, CommerceOrder next)
    {
        var prior = CurrentOrders(w).SingleOrDefault(o => o.Id == next.Id);
        if (prior != null && prior.ChangedAt >= next.ChangedAt) return w;
        Require(!string.IsNullOrWhiteSpace(next.Id) && !string.IsNullOrWhiteSpace(next.Product) && next.Quantity > 0,
            "주문 정보가 올바르지 않아요.");
        if (prior == null) Require(next.Status == "결제완료", "신규 주문은 결제완료 상태여야 해요.");
        else CheckOrderTransition(prior, next);

        var local = next.ChangedAt.ToOffset(TimeSpan.FromHours(9));
        var day = DateOnly.FromDateTime(local.Date);
        if (next.Status == "출고" && prior?.Status != "출고")
        {
            Require(!string.IsNullOrWhiteSpace(next.Carrier) && !string.IsNullOrWhiteSpace(next.TrackingNumber),
                "택배사와 송장번호를 확인해 주세요.");
            w = Ship(w, next.Id, day);
        }
        next = next with { ChangedAt = local, Carrier = next.Carrier ?? prior?.Carrier,
            OrderedAt = (next.OrderedAt ?? prior?.OrderedAt)?.ToOffset(TimeSpan.FromHours(9)),
            OrdererName = next.OrdererName ?? prior?.OrdererName, Amount = next.Amount ?? prior?.Amount,
            OrdererPhone = MaskOrderPhone(next.OrdererPhone ?? prior?.OrdererPhone),
            ShippingRegion = OrderRegion(next.ShippingRegion ?? prior?.ShippingRegion),
            TrackingNumber = next.TrackingNumber ?? prior?.TrackingNumber };
        if (next.Status == "반품완료" && prior?.Status != "반품완료")
            w = Review(w, "return", next.Id, "반품 재입고 여부 확인", $"{next.Id} · {next.Product} {next.Quantity}개 재입고 여부를 결정해 주세요.", day);
        return w with { CommerceOrders = [..w.CommerceOrders.Where(o => o.Id != next.Id), next] };
    }

    public static Workshop ImportOrders(Workshop w, IEnumerable<CommerceOrder> changes)
    {
        foreach (var change in changes.OrderBy(c => c.ChangedAt))
        {
            w = ApplyOrder(w, change);
            if (w.CommerceCursor == null || change.ChangedAt > w.CommerceCursor)
                w = w with { CommerceCursor = change.ChangedAt.ToOffset(TimeSpan.FromHours(9)) };
        }
        return w;
    }

    private static Workshop Review(Workshop w, string rule, string target, string title, string detail, DateOnly day,
        string? bookingId = null, string? batchId = null)
    {
        if (w.Tasks.Any(t => t.RuleKey == rule && t.TargetId == target)) return w;
        var task = new WorkTask(Id(""), title, detail, "owner", DayKey(day), "open", "시스템",
            BookingId: bookingId, BatchId: batchId, Source: "auto", RuleKey: rule, TargetId: target);
        return w with { Tasks = [..w.Tasks, task] };
    }

    public static Workshop ImportCalendar(Workshop w, IEnumerable<CalendarChange> changes)
    {
        foreach (var change in changes.OrderBy(c => c.ChangedAt))
        {
            var item = w.CalendarLinks.SingleOrDefault(l => l.ExternalId == change.ExternalId)?.Event;
            var key = change.ExternalId + "/" + change.ChangedAt.UtcTicks.ToString(CultureInfo.InvariantCulture);
            var local = change.ChangedAt.ToOffset(TimeSpan.FromHours(9));
            w = Review(w, "calendar", key, "외부 일정 변경 확인",
                $"{item?.Title ?? change.ExternalId} · {change.Description}", DateOnly.FromDateTime(local.Date),
                item?.Kind == "booking" ? item.Id : null, item?.Kind == "batch" ? item.Id : null);
            if (w.CalendarCursor == null || local > w.CalendarCursor) w = w with { CalendarCursor = local };
        }
        return w;
    }
}
