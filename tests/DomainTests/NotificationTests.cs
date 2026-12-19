using Mungs;

namespace DomainTests;

public sealed class NotificationTests : Fixtures
{
    private readonly List<Notice> items = [];
    private StockWatch? watch;
    private NotificationSettings settings = NotificationSettings.Defaults;
    private List<Notice> Tick(Workshop w, int hour, int minute = 0)
    {
        var now = new DateTimeOffset(2026, 12, 31, hour, minute, 0, TimeSpan.FromHours(9));
        var result = Domain.Notifications(w, now, settings, items, watch);
        watch = result.Watch;
        items.AddRange(result.Added);
        return result.Added;
    }

    [Fact]
    public void EveningCheckCatchesUpOnceAndOnlyIncludesFivePlannedClassesInTimeOrder()
    {
        var w = Data() with { Bookings = [Lesson with { Status = "cancelled" }, Lesson with { Status = "completed" },
            Lesson with { Date = Next }] };
        settings = settings with { StockForecast = settings.StockForecast with { Enabled = false } };
        Assert.Empty(Tick(w, 22));
        w.Bookings.AddRange(Enumerable.Range(10, 6).Reverse().Select(h => Lesson with { Time = $"{h}:00" }));
        Assert.Empty(Tick(w, 21, 59));
        var notice = Assert.Single(Tick(w, 23, 59));
        Assert.Equal("오늘 수업 완료 확인 · 미완료 6건", notice.Message.Title);
        Assert.StartsWith("10:00 봄이", notice.Message.Body);
        Assert.DoesNotContain("15:00", notice.Message.Body);
        Assert.Equal("bookings", notice.Message.Screen);
        Assert.Equal(["owner"], notice.Roles);
        Assert.Empty(Tick(w, 23, 59));
    }

    [Fact]
    public void ForecastUsesV11OrderingAndInclusiveHorizonWithNoPrices()
    {
        var w = Data() with { Bookings = [Lesson with { Date = "2027-01-05" }, Lesson with { Date = "2027-01-06" }] };
        w.Ingredients[0] = w.Ingredients[0] with { Stock = 399, Incoming = 900 };
        w.Ingredients[1] = w.Ingredients[1] with { Stock = 100 };
        w.Ingredients[2] = w.Ingredients[2] with { Stock = 50 };
        Assert.Empty(Tick(w, 7, 59));
        var notice = Assert.Single(Tick(w, 8));
        Assert.Equal("재고 부족 예상 · 부족 1종, 부족 예상 1종", notice.Message.Title);
        Assert.Equal("닭가슴살, 단호박", notice.Message.Body);
        Assert.Equal(["owner", "staff"], notice.Roles);
        Assert.Empty(Tick(w, 11, 59));
    }

    [Fact]
    public void NewShortagesAreBatchedForTenMinutesAndDeduplicatedEvenAfterRestock()
    {
        var w = Data();
        Assert.Empty(Tick(w, 8));
        w.Ingredients[0] = w.Ingredients[0] with { Stock = 10 };
        Assert.Empty(Tick(w, 9));
        w.Ingredients[1] = w.Ingredients[1] with { Stock = 10 };
        Assert.Empty(Tick(w, 9, 9));
        var notice = Assert.Single(Tick(w, 9, 10));
        Assert.Equal("재고 부족 추가 · 닭가슴살, 단호박", notice.Message.Title);
        Assert.Empty(Tick(Data(), 10));
        Assert.Empty(Tick(w, 10, 1));
        Assert.Empty(Tick(w, 10, 11));
        w.Ingredients[2] = w.Ingredients[2] with { Stock = 1 };
        Assert.Empty(Tick(w, 10, 12));
        Assert.Empty(Tick(Data(), 10, 22));
    }

    private static ProductionRun Run(string id, string date, decimal scale) =>
        new(id, "가상 생산", date, date, "planned", [new("p", "bowl", 1, 2, 1, scale, 2)], "");

    [Fact]
    public void PrepUsesPreviewReservationsAndOneNoticePerRunAtDMinusThree()
    {
        var w = Data() with
        {
            ProductionRuns = [Run("enough", "2027-01-03", 1), Run("short", "2027-01-03", 1.5m),
                Run("other", Next, 1) with { Status = "cancelled" }, Run("later", "2027-01-04", 1)]
        };
        settings = settings with { StockForecast = settings.StockForecast with { Enabled = false } };
        Assert.Empty(Tick(w, 7, 59));
        var notices = Tick(w, 11, 59);
        Assert.Equal(2, notices.Count);
        Assert.Equal("생산 준비 확인 · 재료 충분", notices.Single(n => n.Message.RelatedId == "enough").Message.Title);
        var shortRun = notices.Single(n => n.Message.RelatedId == "short");
        Assert.Equal("production", shortRun.Message.Screen);
        Assert.Contains("닭가슴살", shortRun.Message.Body);
        Assert.Empty(Tick(w, 11, 59));
    }

    [Fact]
    public void CustomAfternoonScheduleRunsAtConfiguredTimeAndHidesAmountsFromStaff()
    {
        var w = Data() with
        {
            ProductionRuns = [Run("r", "2027-01-03", 10) with { Name = "가상 생산 12,000원" }]
        };
        settings = settings with { ProductionPrep = new(true, "15:30", ["staff"], 3) };
        Assert.Empty(Tick(w, 15, 29));
        var notice = Assert.Single(Tick(w, 15, 30));
        Assert.DoesNotContain("12,000", notice.Message.Body);
        Assert.Empty(Tick(w, 15, 31));
    }

    [Fact]
    public void NoonClosesCatchupAndDisabledRulesStaySilent()
    {
        var w = Data() with { ProductionRuns = [Run("r", "2027-01-03", 10)] };
        Assert.Empty(Tick(w, 12));
        settings = settings with { ClassCheck = settings.ClassCheck with { Enabled = false } };
        Assert.Empty(Tick(w, 22));
    }
}
