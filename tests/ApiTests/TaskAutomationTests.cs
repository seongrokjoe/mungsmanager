using System.Net.Http.Json;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private void RestartWithTasks(TestClock clock)
    {
        host.Dispose();
        host = new App(directory.FullName, clock, autoTasks: true);
    }

    private static async Task<TaskState> WaitForTasks(HttpClient client, int count)
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        while (true)
        {
            var state = await client.GetFromJsonAsync<TaskState>("/api/state", deadline.Token);
            if (state!.Workshop.Tasks.Count >= count) return state;
            await Task.Delay(50, deadline.Token);
        }
    }

    [Fact]
    public async Task EmergencyStopPersistsAcrossRestartAndResumeCreatesOnlyMissingTasks()
    {
        var clock = new TestClock();
        RestartWithTasks(clock);
        using var admin = await SignedIn("admin");
        var initial = await WaitForTasks(admin, 1);
        var prep = Assert.Single(initial.Workshop.Tasks);
        Assert.Equal("prep", prep.RuleKey);
        Assert.Equal("staff", prep.Assignee);
        Assert.Equal("내일 준비 확인", prep.Title);
        Assert.Equal(2, initial.Revision);
        await Check(await admin.PostAsJsonAsync(WorkerUrl, new { paused = true }), OK);
        var today = (await Read(admin)).Today;
        await Check(await admin.PostAsJsonAsync("/api/purchases",
            new { revision = 2, requestId = "waiting", from = today, to = today }), OK);
        await Check(await admin.PostAsJsonAsync("/api/stock", new
        {
            revision = 3, requestId = "lot", ingredientId = "chicken", kind = "receive", grams = 1, expiresAt = today
        }), OK);
        RestartWithTasks(clock);
        using var restarted = await SignedIn("admin");
        clock.Minutes++;
        await AwaitState(restarted, s => s.Heartbeat == clock.GetUtcNow() && s.Paused);
        var paused = await ReadTasks(restarted);
        Assert.Equal(4, paused.Revision);
        Assert.Equal(prep, Assert.Single(paused.Workshop.Tasks));
        Assert.Contains(paused.Alerts, a => a.Kind == "expiry");
        await Check(await restarted.PostAsJsonAsync(WorkerUrl, new { paused = false }), OK);
        var resumed = await WaitForTasks(restarted, 3);
        Assert.Equal(5, resumed.Revision);
        Assert.Equal(3, resumed.Workshop.Tasks.Count);
        var approval = resumed.Workshop.Tasks.Single(t => t.RuleKey == "purchase");
        Assert.Equal("owner", approval.Assignee);
        Assert.Equal(resumed.Workshop.Purchases[0].Id, approval.PurchaseId);
        Assert.Equal(resumed.Workshop.Lots[0].Id, resumed.Workshop.Tasks.Single(t => t.RuleKey == "expiry").LotId);
        Assert.All(resumed.Workshop.Tasks, t =>
        {
            Assert.Equal("시스템", t.CreatedBy);
            Assert.Equal("auto", t.Source);
            Assert.Equal(today, t.DueDate);
        });
        using var staff = await SignedIn("staff");
        var visible = await ReadTasks(staff);
        Assert.Equal(2, visible.Workshop.Tasks.Count);
        Assert.DoesNotContain(visible.Alerts, a => a.Kind == "purchase" || a.RelatedId == approval.Id);
        await Check(await staff.PostAsJsonAsync($"{TasksUrl}/{approval.Id}/complete",
            new { revision = 5, requestId = "forbidden" }), Forbidden);
        await Check(await restarted.PostAsJsonAsync(TasksUrl,
            new { revision = 5, requestId = "rewrite", task = approval with { Assignee = "staff" } }), BadRequest);
        await Check(await staff.PostAsJsonAsync($"{TasksUrl}/{prep.Id}/complete",
            new { revision = 5, requestId = "prepared" }), OK);
        await Check(await restarted.PostAsJsonAsync($"{TasksUrl}/{approval.Id}/cancel",
            new { revision = 6, requestId = "closed" }), OK);

        RestartWithTasks(clock);
        using var again = await SignedIn("owner");
        clock.Minutes++;
        await AwaitState(again, s => s.Jobs.Length == 2 && s.Jobs.All(j => j.Revision == 7 && j.Status == "Completed"));
        var final = await ReadTasks(again);
        Assert.Equal(7, final.Revision);
        Assert.Equal(3, final.Workshop.Tasks.Count);
        Assert.Equal("done", final.Workshop.Tasks.Single(t => t.Id == prep.Id).Status);
        Assert.Equal("cancelled", final.Workshop.Tasks.Single(t => t.Id == approval.Id).Status);
        var audit = (await again.GetFromJsonAsync<Entry[]>("/api/audit"))!;
        Assert.Equal(2, audit.Count(a => a.Action == "tasks/auto" && a.Actor == "시스템"));
    }

    [Fact]
    public async Task KoreanMidnightRechecksTomorrowEvenWithoutUserChanges()
    {
        var clock = new TestClock { Minutes = 17 * 60 + 30 }; // 23:59 KST
        RestartWithTasks(clock);
        using var owner = await SignedIn();
        var first = await WaitForTasks(owner, 1);
        var tomorrow = Seed.Today.AddDays(1).ToString("yyyy-MM-dd");
        Assert.Equal(tomorrow, first.Workshop.Tasks[0].TargetId);
        clock.Minutes++;
        var next = await WaitForTasks(owner, 2);
        var task = next.Workshop.Tasks.Single(t => t.DueDate == tomorrow);
        Assert.Equal("prep", task.RuleKey);
        Assert.Equal(Seed.Today.AddDays(2).ToString("yyyy-MM-dd"), task.TargetId);
        Assert.Equal(3, next.Revision);
        Assert.Contains(next.Alerts, a => a.RelatedId == first.Workshop.Tasks[0].Id && a.Severity == "danger");
        Assert.Contains(next.Alerts, a => a.RelatedId == task.Id && a.Severity == "warn");
        Assert.Equal(first.Workshop.Ingredients, next.Workshop.Ingredients);
    }
}
