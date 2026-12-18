using System.Text.Json;
using Mungs;
using static Mungs.MockSetup;

namespace DomainTests;

public class MockTests : Fixtures
{
    private static readonly DateOnly December = new(2026, 12, 31);

    [Fact]
    public void NewestVersionWinsOnDuplicateAndOutOfOrderDelivery()
    {
        OrderChange[] changes =
        [
            new("a", 1, "화식", 2, "주문접수"),
            new("b", 1, "화식", 1, "주문접수"),
            new("a", 2, "화식", 4, "주문접수"),
            new("b", 2, "화식", 1, "주문취소"),
            new("c", 2, "화식", 3, "배송완료"),
            new("c", 1, "화식", 3, "주문접수")
        ];
        var w = Data() with { Batches = [Sale] };
        var before = JsonSerializer.Serialize(w);
        var summary = Preview(w, December, changes.Concat(changes.Reverse()));
        var replay = Preview(w, December, changes.Reverse());
        Assert.Equal(summary.Orders, replay.Orders);
        Assert.Equal(summary.Products, replay.Products);
        Assert.Equal(3, summary.Orders.Count);
        Assert.Equal(new Order("a", "화식", 4, "주문접수"), summary.Orders[0]);
        Assert.Equal(new Order("b", "화식", 1, "주문취소"), summary.Orders[1]);
        Assert.Equal(new Product("화식", 8, 1, 3, 4, 3, 0, 0, 4), Assert.Single(summary.Products));
        Assert.Equal(before, JsonSerializer.Serialize(w));
        Assert.Equal(300, Today(w).Needs[0].Production);
    }

    [Fact]
    public void CalendarMonthExcludesCancelledBatchesAndDoesNotPromiseUnfinishedGoods()
    {
        var w = Data() with
        {
            Batches =
            [
                Sale with { Quantity = 8, Status = "completed" },
                Sale with { Id = "c", Quantity = 100, Status = "cancelled" },
                Sale with { Id = "d", Quantity = 20, Date = Next },
                Sale with { Id = "e", Quantity = 2, Name = "다른 제품" }
            ]
        };
        OrderChange[] orders =
        [
            new("a", 1, "화식", 2, "주문접수"),
            new("b", 1, "화식", 3, "배송완료"),
            new("c", 1, "채소볼", 1, "주문접수")
        ];
        var summary = Preview(w, December, orders);
        Assert.Contains(new Product("화식", 5, 0, 3, 2, 0, 8, 3, 0), summary.Products);
        Assert.Contains(new Product("다른 제품", 0, 0, 0, 0, 2, 0, 0, 0), summary.Products);
        Assert.Contains(new Product("채소볼", 1, 0, 0, 1, 0, 0, 0, 1), summary.Products);
        var january = Preview(w, December.AddDays(1), orders);
        Assert.Contains(new Product("화식", 5, 0, 3, 2, 20, 0, 0, 0), january.Products);
    }

    [Fact]
    public void InvalidOrAmbiguousChangesNeedReview()
    {
        var order = new OrderChange("a", 1, "화식", 1, "주문접수");
        Assert.Throws<ArgumentException>(() => Preview(Data(), December, [order, order with { Quantity = 4 }]));
        Assert.Throws<ArgumentException>(() => Preview(Data(), December, [order with { Quantity = 0 }]));
        Assert.Throws<ArgumentException>(() => Preview(Data(), December, [order with { Status = "?" }]));
    }

    [Fact]
    public void CalendarFollowsRevisionsWithoutLeakingProfileDetails()
    {
        var w = Data() with { Batches = [Sale] };
        var events = Calendar(w);
        Assert.Equal(new Event("b", Day, "", "화식 3개 생산", "planned", "batch"), events[0]);
        Assert.Equal(new Event("a", Day, "10:00", "봄이 수업", "planned", "booking"), events[1]);
        var edited = Apply(w, "bookings", new { booking = Lesson with { Date = Next, Note = "비공개 메모" } });
        var cancelled = Calendar(Apply(edited, "bookings/a/cancel"));
        Assert.Equal(2, cancelled.Count);
        Assert.Equal(Next, cancelled[1].Date);
        Assert.Equal("cancelled", cancelled[1].Status);
        Assert.Equal("봄이 수업", cancelled[1].Title);
    }
}
