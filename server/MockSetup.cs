using System.Globalization;

namespace Mungs;

// 가상 변경 내역과 공방의 모의 출고 기록만 사용한다. 외부 주문·발송은 수행하지 않는다.
public static class MockSetup
{
    private const string Ball = "단호박 한입볼 소포장";
    private const string Bowl = "오리 화식 1팩";

    internal static List<SalesProduct> Catalog() =>
    [
        new("ball-pack", Ball, 3500, [new("muffin", 1, 0.25m)]),
        new("duck-pack", Bowl, 9900, [new("duck-bowl", 1, 0.25m)])
    ];

    internal static readonly OrderChange[] Sample =
    [
        new("M-001", 1, Ball, 3, "주문접수"),
        new("M-002", 1, Bowl, 2, "주문접수"),
        new("M-003", 1, Ball, 5, "주문접수"),
        new("M-002", 2, Bowl, 2, "주문취소"),
        new("M-001", 2, Ball, 3, "배송완료"),
        new("M-004", 1, Bowl, 4, "주문접수"),
        new("M-004", 2, Bowl, 6, "주문접수"),
        new("M-002", 1, Bowl, 2, "주문접수"),
        new("M-004", 2, Bowl, 6, "주문접수")
    ];

    public static void MapMock(WebApplication app)
    {
        var mock = app.MapGroup("/api/mock").RequireAuthorization();
        mock.MapGet("/store", async (Store store, TimeProvider clock) =>
        {
            var (_, workshop) = await store.Read();
            var month = Domain.KoreanDay(clock).ToString("yyyy-MM", CultureInfo.InvariantCulture);
            var orders = Domain.CurrentOrders(workshop).Select(o => new Order(o.Id, o.Product, o.Quantity, o.Status switch
            {
                "결제완료" => "주문접수", "취소" => "주문취소", _ => o.Status
            }));
            var products = Domain.Monthly(workshop, month).Products.Select(p => new
            {
                p.Name, p.Ordered, p.Cancelled, p.Shipped, p.Open, p.Planned, p.Completed,
                available = Math.Max(0, p.Available), missing = Math.Max(0, -p.Available - p.Planned)
            });
            return new { orders, products };
        });
        mock.MapGet("/calendar", async (Store store) =>
        {
            var (_, workshop) = await store.Read();
            return new { events = Calendar(workshop) };
        });
    }

    public record OrderChange(string Id, int Revision, string Product, int Quantity, string Status);
    public record Order(string Id, string Product, int Quantity, string Status);
    public record Product(string Name, int Ordered, int Cancelled, int Shipped, int Open,
        int Planned, int Completed, int Available, int Missing);
    public record Summary(List<Order> Orders, List<Product> Products);
    public record Event(string Id, string Date, string Time, string Title, string Status, string Kind);

    internal static List<Order> SampleOrders() => Latest(Sample);

    private static List<Order> Latest(IEnumerable<OrderChange> changes)
    {
        var latest = new Dictionary<string, OrderChange>(StringComparer.Ordinal);
        foreach (var change in changes)
        {
            if (string.IsNullOrWhiteSpace(change.Id) || string.IsNullOrWhiteSpace(change.Product) ||
                change.Revision <= 0 || change.Quantity <= 0 ||
                change.Status is not ("주문접수" or "주문취소" or "배송완료"))
                throw new ArgumentException("가상 주문의 필수 항목을 확인해 주세요.");
            if (latest.TryGetValue(change.Id, out var old))
            {
                if (old.Revision == change.Revision && old != change)
                    throw new ArgumentException("같은 버전의 가상 주문에 서로 다른 내용이 있어요.");
                if (old.Revision >= change.Revision) continue;
            }
            latest[change.Id] = change;
        }

        return latest.Values.OrderBy(o => o.Id, StringComparer.Ordinal)
            .Select(o => new Order(o.Id, o.Product, o.Quantity, o.Status)).ToList();
    }

    public static Summary Preview(Workshop w, DateOnly month, IEnumerable<OrderChange> changes)
    {
        var orders = Latest(changes);
        var prefix = month.ToString("yyyy-MM-", CultureInfo.InvariantCulture);
        var batches = w.Batches.Where(b => b.Status != "cancelled" &&
            b.Date.StartsWith(prefix, StringComparison.Ordinal)).ToLookup(b => b.Name);
        var byProduct = orders.ToLookup(o => o.Product);
        var products = byProduct.Select(g => g.Key).Union(batches.Select(g => g.Key)).Select(name =>
        {
            var ordered = byProduct[name].Sum(o => o.Quantity);
            var cancelled = byProduct[name].Where(o => o.Status == "주문취소").Sum(o => o.Quantity);
            var shipped = byProduct[name].Where(o => o.Status == "배송완료").Sum(o => o.Quantity);
            var open = ordered - cancelled - shipped;
            var planned = batches[name].Where(b => b.Status == "planned").Sum(b => b.Quantity);
            var completed = batches[name].Where(b => b.Status == "completed").Sum(b => b.Quantity);
            var available = Math.Max(0, completed - shipped - open);
            // 주문은 생산계획을 보충할 수량을 보여줄 뿐, 소요량으로 재계상하지 않는다.
            var missing = Math.Max(0, open + shipped - completed - planned);
            return new Product(name, ordered, cancelled, shipped, open, planned, completed, available, missing);
        }).ToList();
        return new(orders, products);
    }

    public static List<Event> Calendar(Workshop w)
    {
        var dogs = w.Dogs.ToDictionary(d => d.Id, d => d.Name);
        var classes = w.Bookings.Select(b => new Event(b.Id, b.Date, b.Time, $"{dogs[b.DogId]} 수업", b.Status, "booking"));
        var production = w.Batches.Select(b => new Event(b.Id, b.Date, "", $"{b.Name} {b.Quantity}개 생산", b.Status, "batch"));
        return classes.Concat(production).OrderBy(e => e.Date, StringComparer.Ordinal)
            .ThenBy(e => e.Time, StringComparer.Ordinal).ThenBy(e => e.Id, StringComparer.Ordinal).ToList();
    }
}
