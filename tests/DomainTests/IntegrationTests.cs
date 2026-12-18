using System.Text.Json;
using Mungs;

namespace DomainTests;

public class IntegrationTests
{
    private static readonly DateOnly Day = new(2026, 12, 31);
    private static readonly DateTimeOffset At = new(2026, 12, 31, 14, 59, 0, TimeSpan.Zero);
    private static CommerceOrder Order(Workshop w, string id) => Domain.CurrentOrders(w).Single(o => o.Id == id);

    [Theory]
    [InlineData("반품요청", "반품완료", 1)]
    [InlineData("교환요청", "교환완료", 0)]
    public async Task MockClaimsReplayedInOrderOnlyReturnsCreateAReview(string requested, string done, int tasks)
    {
        var w = Seed.Create(Day);
        var mock = new MockCommerceClient();
        var delivered = await mock.Detail("M-001", default);
        var request = delivered with { Status = requested, ChangedAt = At };
        var complete = delivered with { Status = done, ChangedAt = At.AddMinutes(1) };
        mock.Publish(complete);
        mock.Publish(request);
        mock.Publish(complete);
        Assert.Equal(done, await mock.ClaimStatus(delivered.Id, default));
        var changes = await mock.Changes(At, null, 10, default);
        var updated = Domain.ImportOrders(w, changes.Changes);
        Assert.Equal(done, Order(updated, delivered.Id).Status);
        Assert.Equal(tasks, updated.Tasks.Count);
        Assert.Same(updated, Domain.ImportOrders(updated, changes.Changes));
        Assert.Equal(w.Ingredients, updated.Ingredients);
        Assert.Empty(updated.FinishedLots);
        if (tasks > 0)
        {
            var review = Assert.Single(updated.Tasks);
            Assert.Equal("owner", review.Assignee);
            Assert.Equal("auto", review.Source);
            Assert.Equal("return", review.RuleKey);
            Assert.Equal(delivered.Id, review.TargetId);
            Assert.Equal("2027-01-01", review.DueDate);
        }
    }

    [Fact]
    public void ReplayedQuantityCorrectionAndCancellationAffectProductionOnce()
    {
        var w = Seed.Create(Day);
        var order = Order(w, "M-004");
        var change = order with { Quantity = 7, ChangedAt = At };
        var cancel = change with { Status = "취소", ChangedAt = At.AddSeconds(1) };
        var updated = Domain.ImportOrders(w, [cancel, change, cancel, order]);
        Assert.Equal("취소", Order(updated, order.Id).Status);
        var row = Domain.Monthly(updated, "2026-12").Products.Single(p => p.ProductId == "duck-pack");
        Assert.Equal(9, row.Ordered);
        Assert.Equal(9, row.Cancelled);
        Assert.Equal(0, row.Open);
        Assert.Equal(Domain.Reserved(w), Domain.Reserved(updated));
        Assert.Throws<ArgumentException>(() => Domain.ImportOrders(updated, [change with { ChangedAt = At.AddDays(1) }]));
    }

    [Fact]
    public void ImportedInvoiceConsumesOnceAndTerminalStatusCannotShipAgain()
    {
        var w = Domain.Apply(LegacySeed.Create(Day), "batches/batch-1/complete", JsonSerializer.SerializeToElement(new { }));
        var paid = Order(w, "M-003");
        var confirmed = paid with { Status = "발주확인", ChangedAt = At };
        var shipped = confirmed with { Status = "출고", Carrier = "가상", TrackingNumber = "DEMO", ChangedAt = At.AddSeconds(1) };
        var delivering = paid with { Status = "배송중", ChangedAt = At.AddSeconds(2) };
        var delivered = paid with { Status = "배송완료", ChangedAt = At.AddSeconds(3) };
        var done = Domain.ImportOrders(w, [delivered, shipped, confirmed, delivering, shipped]);
        Assert.Single(done.Shipments);
        Assert.Equal(1, Assert.Single(done.FinishedLots).Remaining);
        Assert.Equal("DEMO", Order(done, paid.Id).TrackingNumber);
        Assert.Same(done, Domain.ImportOrders(done, [confirmed, shipped, delivering, delivered]));
        Assert.Throws<ArgumentException>(() => Domain.ImportOrders(done, [shipped with { ChangedAt = At.AddMinutes(2) }]));
        Assert.Throws<ArgumentException>(() => Domain.ImportOrders(w, [shipped]));
        Assert.Empty(w.Shipments);
    }

    [Fact]
    public void RepeatedCalendarNotificationsNeverEditBookingsOrRecreateCancelledReview()
    {
        var w = Seed.Create(Day);
        var item = MockSetup.Calendar(w).Single(e => e.Id == "class-1");
        w = w with { CalendarLinks = [new("demo", item)] };
        var change = new CalendarChange("demo", At, "시간 변경");
        var result = Domain.ImportCalendar(w, [change, change]);
        var review = Assert.Single(result.Tasks);
        Assert.Equal("owner", review.Assignee);
        Assert.Equal(item.Id, review.BookingId);
        Assert.Equal(w.Bookings, result.Bookings);
        var cancelled = Domain.ChangeTask(result, $"tasks/{review.Id}/cancel", default, "대표", "owner", At);
        Assert.Same(cancelled, Domain.ImportCalendar(cancelled, [change]));
    }
}
