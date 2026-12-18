using Mungs;

namespace DomainTests;

public class TaskTests : Fixtures
{
    private static readonly DateOnly TodayKst = new(2026, 12, 31);

    [Fact]
    public void OnlyTomorrowPlannedClassesOrProductionCreateOnePrepTaskPerDate()
    {
        var w = Data() with { Batches = [Sale with { Date = Next, Status = "cancelled" }] };
        Assert.Same(w, Domain.GenerateTasks(w, TodayKst));
        w = w with { Bookings = [Lesson with { Date = Next }], Batches = [Sale with { Date = Next }] };
        var generated = Domain.GenerateTasks(w, TodayKst);
        var prep = Assert.Single(generated.Tasks);
        Assert.Equal(Day, prep.DueDate);
        Assert.Equal(Next, prep.TargetId);
        Assert.Same(generated, Domain.GenerateTasks(generated, TodayKst));
        Assert.Empty(w.Tasks);
    }

    [Fact]
    public void ExpiryTaskAndAlertWindowsAreDistinctAndIncludeOverdueStock()
    {
        var w = Data() with
        {
            Lots = [new("old", "chicken", 1, Day, "2026-12-30", ""),
                new("3", "chicken", 1, Day, "2027-01-03", ""),
                new("4", "chicken", 1, Day, "2027-01-04", ""),
                new("7", "chicken", 1, Day, "2027-01-07", ""),
                new("8", "chicken", 1, Day, "2027-01-08", ""),
                new("empty", "chicken", 0, Day, Day, ""),
                new("none", "chicken", 1, Day, null, "")]
        };
        w.Ingredients[0] = w.Ingredients[0] with { Unassigned = 994 };
        var generated = Domain.GenerateTasks(w, TodayKst);
        Assert.Equal(["old", "3"], generated.Tasks.Select(t => t.LotId));
        Assert.All(generated.Tasks, t => Assert.Equal("사용 또는 폐기 확인", t.Title));
        var alerts = Domain.Alerts(generated, TodayKst, "staff", [], Domain.Expiring(generated, TodayKst));
        Assert.Equal(["old", "3", "4", "7"], alerts.Where(a => a.Kind == "expiry").Select(a => a.RelatedId));
        Assert.Equal("danger", alerts.Single(a => a.RelatedId == "old").Severity);
        Assert.Equal("warn", alerts.Single(a => a.RelatedId == "7").Severity);
        Assert.Same(generated, Domain.GenerateTasks(generated, TodayKst));
    }

    [Fact]
    public void SafetyAlertsIncludeDayThreeAndSkipLaterForecasts()
    {
        var alerts = Domain.Alerts(Data(), TodayKst, "owner",
            [new("chicken", "2027-01-03", "2027-01-04"), new("carrot", "2027-01-04", null),
             new("pumpkin", Day, Next)], []);
        Assert.Equal("warn", alerts.Single(a => a.RelatedId == "chicken").Severity);
        Assert.Equal("danger", alerts.Single(a => a.RelatedId == "pumpkin").Severity);
        Assert.DoesNotContain(alerts, a => a.RelatedId == "carrot");
    }

    [Fact]
    public void OnlyDueOpenTasksAndNonCancelledClassesWithMissingOrBlankNotesAlert()
    {
        var w = Data() with
        {
            Tasks = [new("due", "정리", "", null, Day, "open", "대표"),
                new("future", "정리", "", null, Next, "open", "대표"),
                new("later", "정리", "", null, null, "open", "대표"),
                new("done", "정리", "", null, Day, "done", "대표"),
                new("cancelled", "정리", "", null, Day, "cancelled", "대표")],
            Bookings = [Lesson, Lesson with { Id = "cancel", Status = "cancelled" },
                Lesson with { Id = "next", Date = Next }, Lesson with { Id = "completed", Status = "completed" }],
            Consultations = [new("notes", Lesson.Id, "  \n", null, "", "", "대표", Day)]
        };
        var alerts = Domain.Alerts(w, TodayKst, "staff", [], []);
        Assert.Equal(["due", Lesson.Id, "completed"], alerts.Select(a => a.RelatedId));
    }
}
