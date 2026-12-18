using System.Net.Http.Json;
using System.Text.Json;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private record Job(string Key, string Status, string Summary, int Revision, int Attempts, DateTimeOffset At);
    private record WorkerState(bool Paused, DateTimeOffset Heartbeat, Job[] Jobs);
    private const string WorkerUrl = "/api/automation";

    private sealed class TestClock : TimeProvider
    {
        private readonly DateTimeOffset start = new(Seed.Today.ToDateTime(new TimeOnly(6, 29)), TimeSpan.FromHours(9));
        public volatile int Minutes;
        public override DateTimeOffset GetUtcNow() => start.AddMinutes(Minutes).ToUniversalTime();
    }

    private void Restart(TestClock clock)
    {
        host.Dispose();
        host = new App(directory.FullName, clock);
    }

    private static async Task<WorkerState> AwaitState(HttpClient client, Func<WorkerState, bool> ready)
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        while (true)
        {
            var state = await client.GetFromJsonAsync<WorkerState>(WorkerUrl, deadline.Token);
            if (ready(state!)) return state!;
            await Task.Delay(50, deadline.Token);
        }
    }

    [Fact]
    public async Task JobsRunAtConfiguredKoreanTimesAndExposeNoPrices()
    {
        var clock = new TestClock();
        Restart(clock);
        using var staff = await SignedIn("staff");
        var early = await AwaitState(staff, _ => true);
        Assert.Empty(early.Jobs);
        clock.Minutes = 1;
        var morning = await AwaitState(staff, s => s.Jobs is [{ Status: "Completed" }]);
        Assert.EndsWith("/briefing", morning.Jobs[0].Key);
        Assert.Contains("수업 2팀", morning.Jobs[0].Summary);
        Assert.Contains("식이 확인 1팀", morning.Jobs[0].Summary);
        clock.Minutes = 2;
        var later = await AwaitState(staff, s => s.Jobs.Length == 2 && s.Jobs.All(j => j.Status == "Completed"));
        Assert.True(later.Heartbeat > early.Heartbeat);
        Assert.EndsWith("/prep", later.Jobs[0].Key);
        Assert.Contains("닭가슴살 400g", later.Jobs[0].Summary);
        Assert.All(later.Jobs, job => Assert.DoesNotContain("원", job.Summary));
    }

    [Fact]
    public async Task AdminPauseSurvivesRestartAndResumeRefreshesTheSameJobsOnce()
    {
        var clock = new TestClock { Minutes = 3 };
        Restart(clock);
        using var anonymous = host.CreateClient();
        await Check(await anonymous.GetAsync(WorkerUrl), Unauthorized);
        using var owner = await SignedIn();
        await Check(await owner.PostAsJsonAsync(WorkerUrl, new { paused = true }), Forbidden);
        using var admin = await SignedIn("admin");
        await Check(await admin.PostAsJsonAsync(WorkerUrl, new { }), BadRequest);
        var initial = await AwaitState(owner, s => s.Jobs.Length == 2 && s.Jobs.All(j => j.Status == "Completed"));
        await Check(await admin.PostAsJsonAsync(WorkerUrl, new { paused = true }), OK);
        var data = await Read(owner);
        await Check(await owner.PostAsJsonAsync("/api/bookings/class-3/cancel",
            new { data.Revision, requestId = "paused-cancel" }), OK);

        clock.Minutes++;
        Restart(clock);
        using var restarted = await SignedIn("admin");
        var paused = await AwaitState(restarted, s => s.Paused);
        Assert.Equal(initial.Jobs, paused.Jobs);
        await Check(await restarted.PostAsJsonAsync(WorkerUrl, new { paused = false }), OK);
        var ready = await AwaitState(restarted, s => s.Jobs.Length == 2 &&
            s.Jobs.All(j => j.Status == "Completed" && j.Revision == data.Revision + 1));
        Assert.Contains("수업 0팀", ready.Jobs.Single(j => j.Key.EndsWith("/prep")).Summary);
        Assert.Equal(initial.Jobs.Select(j => j.Key).Order(), ready.Jobs.Select(j => j.Key).Order());

        clock.Minutes++;
        Restart(clock);
        using var again = await SignedIn();
        clock.Minutes++;
        var unchanged = await AwaitState(again, s => s.Heartbeat == clock.GetUtcNow());
        Assert.Equal(ready.Jobs, unchanged.Jobs);
    }

    [Fact]
    public async Task InterruptedWorkResumesAndExhaustedWorkIsFlagged()
    {
        var clock = new TestClock { Minutes = 3 };
        var day = Seed.Today.ToString("yyyy-MM-dd");
        var journal = new
        {
            paused = false,
            changes = Array.Empty<object>(),
            jobs = new[]
            {
                new { key = "2000-01-01/briefing", title = "과거 브리핑", status = "Running", at = clock.GetUtcNow(),
                    summary = "", revision = 1, attempts = 1 },
                new { key = day + "/briefing", title = "브리핑", status = "Running", at = clock.GetUtcNow(),
                    summary = "", revision = 1, attempts = 1 },
                new { key = day + "/prep", title = "준비표", status = "Verifying", at = clock.GetUtcNow(),
                    summary = "", revision = 1, attempts = 3 }
            }
        };
        await File.WriteAllTextAsync(Path.Combine(directory.FullName, "automation.json"), JsonSerializer.Serialize(journal));
        Restart(clock);
        using var client = await SignedIn("admin");
        var state = await AwaitState(client, s => s.Jobs.Any(j => j.Status == "Failed"));
        Assert.Equal("2000-01-01/briefing", state.Jobs.Single(j => j.Status == "Cancelled").Key);
        Assert.Equal(2, state.Jobs.Single(j => j.Status == "Completed").Attempts);
        Assert.Equal(3, state.Jobs.Single(j => j.Status == "Failed").Attempts);
    }

    [Fact]
    public async Task UnreadableJournalIsPreservedAndWorkerRemainsPaused()
    {
        var path = Path.Combine(directory.FullName, "automation.json");
        await File.WriteAllTextAsync(path, "{");
        using var admin = await SignedIn("admin");
        var state = await AwaitState(admin, s => s.Paused);
        Assert.Equal("ReviewRequired", Assert.Single(state.Jobs).Status);
        await Check(await admin.PostAsJsonAsync(WorkerUrl, new { paused = false }), BadRequest);
        Assert.Equal("{", await File.ReadAllTextAsync(path));
    }
}
