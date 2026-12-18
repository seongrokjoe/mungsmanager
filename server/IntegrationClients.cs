namespace Mungs;

public record CommerceOrder(string Id, string Product, int Quantity, string Status, DateTimeOffset ChangedAt,
    string? Carrier = null, string? TrackingNumber = null, DateTimeOffset? OrderedAt = null,
    string? OrdererName = null, string? OrdererPhone = null, string? ShippingRegion = null, decimal? Amount = null);
public record OrderPage(List<CommerceOrder> Changes, string? NextPage);
public record CommerceCommand(string Id, CommerceOrder Order);
public record CalendarLink(string ExternalId, MockSetup.Event Event);
public record CalendarChange(string ExternalId, DateTimeOffset ChangedAt, string Description);

public interface ICommerceClient
{
    Task<OrderPage> Changes(DateTimeOffset? fromInclusive, string? page, int size, CancellationToken stop);
    Task<CommerceOrder> Detail(string orderId, CancellationToken stop);
    Task Confirm(string commandId, string orderId, DateTimeOffset at, CancellationToken stop);
    Task Invoice(string commandId, string orderId, string carrier, string trackingNumber, DateTimeOffset at, CancellationToken stop);
    Task<string?> ClaimStatus(string orderId, CancellationToken stop);
}

public interface ICalendarClient
{
    Task<string> Upsert(MockSetup.Event item, string? externalId, CancellationToken stop);
    Task<List<CalendarChange>> ExternalChanges(DateTimeOffset? fromInclusive, CancellationToken stop);
}

// 테스트에서 Publish로 지연 도착, 중복, 취소, 반품, 교환을 재현한다.
public sealed class MockCommerceClient : ICommerceClient
{
    private readonly object gate = new();
    private readonly List<CommerceOrder> history = [..Replay()];
    private readonly HashSet<string> receipts = [];

    internal static IEnumerable<CommerceOrder> Replay() => MockSetup.Sample.Select(o =>
        new CommerceOrder(o.Id, o.Product, o.Quantity, o.Status switch
        {
            "주문접수" => "결제완료", "주문취소" => "취소", _ => o.Status
        }, new DateTimeOffset(2020, 1, 1, 0, 0, o.Revision, TimeSpan.FromHours(9)),
        OrderedAt: new DateTimeOffset(2020, 1, 1, 0, 0, 0, TimeSpan.FromHours(9)),
        OrdererName: o.Id switch { "M-001" => "김예지", "M-002" => "박하늘", "M-003" => "정가람", _ => "이봄" },
        OrdererPhone: "010-****-0" + o.Id[2..], ShippingRegion: "가상시 가상구",
        Amount: MockSetup.Catalog().Single(p => p.Name == o.Product).Price * o.Quantity));

    public void Publish(CommerceOrder change)
    {
        lock (gate) history.Add(change);
    }

    internal void Restore(Workshop w)
    {
        foreach (var order in Domain.CurrentOrders(w))
        {
            var pending = w.PendingCommerce.FirstOrDefault(c => c.Order.Id == order.Id);
            var saved = pending == null ? order : pending.Order with
            {
                Status = pending.Order.Status == "출고" ? "발주확인" : "결제완료",
                ChangedAt = pending.Order.ChangedAt.AddTicks(-1), Carrier = null, TrackingNumber = null
            };
            lock (gate)
            {
                // v5 기출고 건에는 별도 변경 시각이 없다. 같은 시각의 초기 주문보다 저장된 상태를 우선한다.
                if (!history.Contains(saved)) history.Insert(0, saved);
            }
        }
    }

    public Task<OrderPage> Changes(DateTimeOffset? fromInclusive, string? page, int size, CancellationToken stop)
    {
        stop.ThrowIfCancellationRequested();
        lock (gate)
        {
            // 추가 전용 원본의 인덱스를 사용해 페이지 사이에 들어온 변경도 다음 조회에서 읽는다.
            var index = page == null ? 0 : int.Parse(page, System.Globalization.CultureInfo.InvariantCulture);
            List<CommerceOrder> changes = [];
            while (index < history.Count && changes.Count < size)
            {
                var change = history[index++];
                if (fromInclusive == null || change.ChangedAt >= fromInclusive) changes.Add(change);
            }
            return Task.FromResult(new OrderPage(changes,
                index < history.Count ? index.ToString(System.Globalization.CultureInfo.InvariantCulture) : null));
        }
    }

    private CommerceOrder Latest(string id) => history.Where(o => o.Id == id).MaxBy(o => o.ChangedAt)
        ?? throw new ArgumentException("가상 주문을 찾을 수 없어요.");

    public Task<CommerceOrder> Detail(string orderId, CancellationToken stop)
    {
        stop.ThrowIfCancellationRequested();
        lock (gate) return Task.FromResult(Latest(orderId));
    }

    public async Task<string?> ClaimStatus(string orderId, CancellationToken stop)
    {
        var state = (await Detail(orderId, stop)).Status;
        return state is "반품요청" or "반품완료" or "교환요청" or "교환완료" ? state : null;
    }

    public Task Confirm(string commandId, string orderId, DateTimeOffset at, CancellationToken stop) =>
        Send(commandId, orderId, at, "발주확인", null, null, stop);

    public Task Invoice(string commandId, string orderId, string carrier, string trackingNumber, DateTimeOffset at, CancellationToken stop) =>
        Send(commandId, orderId, at, "출고", carrier, trackingNumber, stop);

    private Task Send(string commandId, string id, DateTimeOffset at, string status, string? carrier, string? number, CancellationToken stop)
    {
        stop.ThrowIfCancellationRequested();
        lock (gate)
        {
            if (receipts.Contains(commandId)) return Task.CompletedTask;
            var order = Latest(id);
            var next = order with { Status = status, ChangedAt = at, Carrier = carrier, TrackingNumber = number };
            if (next != order)
            {
                Domain.CheckOrderTransition(order, next);
                history.Add(next);
            }
            receipts.Add(commandId);
            return Task.CompletedTask;
        }
    }
}

public sealed class MockCalendarClient : ICalendarClient
{
    private readonly object gate = new();
    private readonly Dictionary<string, MockSetup.Event> events = [];
    private readonly List<CalendarChange> changes = [];

    public IReadOnlyDictionary<string, MockSetup.Event> Events
    {
        get { lock (gate) return new Dictionary<string, MockSetup.Event>(events); }
    }

    public Task<string> Upsert(MockSetup.Event item, string? externalId, CancellationToken stop)
    {
        stop.ThrowIfCancellationRequested();
        var id = externalId ?? $"mock-{item.Kind}-{item.Id}";
        lock (gate) events[id] = item;
        return Task.FromResult(id);
    }

    public void Publish(CalendarChange change)
    {
        lock (gate) changes.Add(change);
    }

    public Task<List<CalendarChange>> ExternalChanges(DateTimeOffset? fromInclusive, CancellationToken stop)
    {
        stop.ThrowIfCancellationRequested();
        lock (gate) return Task.FromResult(changes.Where(c => fromInclusive == null || c.ChangedAt >= fromInclusive).ToList());
    }
}
