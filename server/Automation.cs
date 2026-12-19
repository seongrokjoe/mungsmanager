using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Mungs;

public static class AutomationSetup
{
    public static void AddAutomation(WebApplicationBuilder builder)
    {
        builder.Services.TryAddSingleton(TimeProvider.System);
        builder.Services.AddSingleton<WorkshopWorker>();
        builder.Services.AddHostedService(services => services.GetRequiredService<WorkshopWorker>());
    }

    private record Control(bool? Paused);

    public static void MapAutomation(WebApplication app)
    {
        app.MapGet("/api/automation", (WorkshopWorker worker) => worker.Snapshot())
            .RequireAuthorization();
        app.MapPost("/api/automation", async (Control control, ClaimsPrincipal user, WorkshopWorker worker) =>
        {
            if (control.Paused is not bool paused)
                return Results.BadRequest(new { message = "자동화 중지 여부를 선택해 주세요." });
            await worker.SetPaused(paused, user.Identity!.Name!);
            return Results.Ok(worker.Snapshot());
        }).RequireAuthorization(policy => policy.RequireRole("admin"));
    }
}

// 공방 자동 업무와 가상 연동을 한 주기에서 처리한다.
internal sealed class WorkshopWorker : BackgroundService
{
    private const int MaxAttempts = 3;
    private static readonly TimeSpan Kst = TimeSpan.FromHours(9);
    private readonly IServiceScopeFactory scopes;
    private readonly TimeProvider clock;
    private readonly ILogger<WorkshopWorker> logger;
    private readonly AutomationJournal journal;
    private readonly TimeOnly briefing, prep;
    private readonly TimeSpan interval;
    private readonly object gate = new();
    private readonly SemaphoreSlim taskWrite = new(1, 1);
    private readonly bool tasksEnabled;
    private readonly IntegrationSync? integrations;
    private (DateOnly Day, int Revision)? lastScan;
    private readonly NotificationStore notifications;
    private (long Minute, int Revision, NotificationSettings Settings)? lastNoticeScan;
    private DateTimeOffset heartbeat;
    private int generation;
    internal int? ActiveGeneration { get { lock (gate) return journal.State.Paused ? null : generation; } }

    public WorkshopWorker(IServiceScopeFactory scopes, TimeProvider clock, ILogger<WorkshopWorker> logger,
        IConfiguration config, IWebHostEnvironment host, IntegrationSync integrations, NotificationStore notifications)
    {
        this.scopes = scopes;
        this.clock = clock;
        this.notifications = notifications;
        this.logger = logger;
        heartbeat = clock.GetUtcNow();
        var directory = Path.GetFullPath(config["MUNGS_DATA_DIR"] ?? "data", host.ContentRootPath);
        journal = new AutomationJournal(directory, heartbeat, logger);
        var settings = config.GetSection("Automation");
        tasksEnabled = settings.GetValue("TasksEnabled", true);
        if (config.GetValue("Integrations:Enabled", true)) this.integrations = integrations;
        briefing = TimeOnly.ParseExact(settings["BriefingTime"] ?? "07:00", "HH:mm", CultureInfo.InvariantCulture);
        prep = TimeOnly.ParseExact(settings["PrepTime"] ?? "18:00", "HH:mm", CultureInfo.InvariantCulture);
        interval = TimeSpan.FromSeconds(Math.Clamp(settings.GetValue("PollSeconds", 15), 1, 300));
    }

    public object Snapshot()
    {
        lock (gate)
            return new { journal.State.Paused, Heartbeat = heartbeat, journal.State.Jobs };
    }

    public async Task SetPaused(bool paused, string actor)
    {
        await taskWrite.WaitAsync();
        try
        {
            lock (gate)
            {
                if (journal.State.Paused == paused) return;
                journal.Switch(paused, actor, clock.GetUtcNow());
                generation++;
            }
        }
        finally { taskWrite.Release(); }
        logger.LogInformation("Automation paused={Paused} by {Actor}", paused, actor);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(interval);
        do
        {
            try { await Tick(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Automation cycle failed"); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task Tick(CancellationToken stop)
    {
        var now = clock.GetUtcNow();
        var local = now.ToOffset(Kst).DateTime;
        var day = DateOnly.FromDateTime(local);
        int cycle;
        lock (gate)
        {
            heartbeat = now;
            if (journal.State.Paused) return;
            journal.CloseExpired(day, now);
            cycle = generation;
        }
        var time = TimeOnly.FromDateTime(local);
        if (integrations != null)
        {
            await taskWrite.WaitAsync(stop);
            try
            {
                if (ActiveGeneration != cycle) return;
                await integrations.Run(stop);
            }
            finally { taskWrite.Release(); }
        }
        if (tasksEnabled)
        {
            try { await CreateTasks(day, cycle, stop); }
            catch (Exception ex) when (!stop.IsCancellationRequested)
            {
                logger.LogError(ex, "자동 업무 생성에 실패해 다음 주기에 다시 확인합니다.");
            }
        }
        if (time >= briefing) await Run(day, false, cycle, stop);
        if (time >= prep) await Run(day, true, cycle, stop);
        await Notify(now, cycle, stop);
    }

    private async Task Notify(DateTimeOffset now, int cycle, CancellationToken stop)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<WorkshopDb>();
        var minute = now.ToUnixTimeSeconds() / 60;
        var settings = notifications.Settings;
        if (lastNoticeScan == (minute, await db.WorkshopRevisions.MaxAsync(r => r.Revision, stop), settings)) return;
        var (revision, workshop) = await scope.ServiceProvider.GetRequiredService<Store>().Read(stop);
        List<Notice> added;
        await taskWrite.WaitAsync(stop);
        try
        {
            if (ActiveGeneration != cycle) return;
            added = notifications.Generate(workshop);
            lastNoticeScan = (minute, revision, settings);
        }
        finally { taskWrite.Release(); }

        // 네트워크를 기다리는 동안에도 긴급 정지가 가능해야 한다.
        foreach (var notice in added)
            await notifications.Deliver(notice.Roles, notice.Message, () => ActiveGeneration == cycle, stop);
    }

    private async Task CreateTasks(DateOnly day, int cycle, CancellationToken stop)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<WorkshopDb>();
        if (lastScan == (day, await db.WorkshopRevisions.MaxAsync(r => r.Revision, stop))) return;
        var store = scope.ServiceProvider.GetRequiredService<Store>();
        var (revision, workshop) = await store.Read(stop);
        var next = Domain.GenerateTasks(workshop, day);
        if (ReferenceEquals(next, workshop))
        {
            lastScan = (day, revision);
            return;
        }

        // 중지와 저장을 직렬화한다. 중지 후 바로 재개했어도 이전 주기의 결과는 폐기한다.
        await taskWrite.WaitAsync(stop);
        try
        {
            if (ActiveGeneration != cycle) return;
            var payload = JsonSerializer.SerializeToElement(new { day });
            var saved = await store.Change(revision, Guid.NewGuid().ToString("N"), "시스템", "tasks/auto", payload, _ => next);
            lastScan = (day, saved);
        }
        catch (InvalidOperationException ex)
        {
            logger.LogInformation(ex, "공방 변경 후 다음 주기에 자동 업무를 다시 확인합니다.");
        }
        finally { taskWrite.Release(); }
    }

    private async Task Run(DateOnly day, bool tomorrow, int cycle, CancellationToken stop)
    {
        var key = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + (tomorrow ? "/prep" : "/briefing");
        var title = tomorrow ? "내일 수업 준비표" : "오늘의 업무 브리핑";
        AutomationJob? prior;
        lock (gate)
        {
            if (generation != cycle || journal.State.Paused) return;
            prior = journal.State.Jobs.FirstOrDefault(job => job.Key == key);
        }

        // A stop followed immediately by a resume must also fence the in-flight result.
        bool Save(AutomationJob job)
        {
            lock (gate)
            {
                if (generation != cycle || journal.State.Paused) return false;
                journal.Record(job with { At = clock.GetUtcNow() });
                return true;
            }
        }

        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(stop);
        deadline.CancelAfter(TimeSpan.FromSeconds(10));
        var token = deadline.Token;
        var job = new AutomationJob(key, title, "Running", clock.GetUtcNow(), "준비 중", 0, 1);
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<WorkshopDb>();
            Task<int> Latest() => db.WorkshopRevisions.MaxAsync(row => row.Revision, token);
            var revision = await Latest();
            var same = prior?.Revision == revision;
            if (same && prior!.Status is "Completed" or "Failed") return;
            var attempts = same ? prior!.Attempts + 1 : 1;
            job = job with { Revision = revision, Attempts = attempts };
            if (attempts > MaxAttempts)
            {
                Save(job with { Status = "Failed", Attempts = MaxAttempts, Summary = "중단된 작업을 확인해 주세요." });
                return;
            }
            if (!Save(job)) return;

            var store = scope.ServiceProvider.GetRequiredService<Store>();
            var data = await store.Read(token);
            job = job with { Revision = data.Revision };
            var summary = await Task.Run(() => Summarize(data.Workshop, day, tomorrow), token).WaitAsync(token);
            if (!Save(job with { Status = "Verifying", Summary = "최신 데이터 확인 중" })) return;
            if (data.Revision != await Latest())
            {
                Save(job with { Status = "Retry", Summary = "변경된 내역을 다시 확인할게요." });
                return;
            }
            token.ThrowIfCancellationRequested();
            Save(job with { Status = "Completed", Summary = summary });
        }
        catch (Exception ex) when (!stop.IsCancellationRequested)
        {
            if (job.Revision == 0 && prior?.Revision == 0)
            {
                if (prior.Status == "Failed") return;
                job = job with { Attempts = prior.Attempts + 1 };
            }
            logger.LogError(ex, "Automation {Key} attempt {Attempt} failed", key, job.Attempts);
            var failed = job.Attempts >= MaxAttempts;
            Save(job with
            {
                Status = failed ? "Failed" : "Retry",
                Summary = failed ? "세 번 시도했어요. 서버 로그를 확인해 주세요." : "잠시 후 다시 시도할게요."
            });
        }
    }

    private static string Summarize(Workshop workshop, DateOnly today, bool tomorrow)
    {
        var date = today.AddDays(tomorrow ? 1 : 0).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var classes = workshop.Bookings.Where(b => b.Date == date && b.Status == "planned").ToList();
        var batches = workshop.Batches.Where(b => b.Date == date && b.Status == "planned").ToList();
        var runs = workshop.ProductionRuns.Where(r => r.Status == "planned" &&
            string.CompareOrdinal(r.StartDate, date) <= 0 && string.CompareOrdinal(r.EndDate, date) >= 0).ToList();
        var plan = Domain.Calculate(workshop with
            { Bookings = classes, Batches = tomorrow ? [] : batches, ProductionRuns = tomorrow ? [] : runs }, date, date);
        var warnings = plan.Sheets.Count(s => s.Warnings.Count > 0);
        var prefix = $"{date[5..].Replace('-', '/')} · 수업 {classes.Count}팀";
        if (warnings > 0) prefix += $" · 식이 확인 {warnings}팀";
        if (!tomorrow)
            return $"{prefix} · 생산 {batches.Count + runs.Count}건 · 구매 필요 {plan.Needs.Count(n => n.Shortage > 0)}종";
        if (classes.Count == 0) return $"{prefix} · 준비할 수업이 없어요.";
        var names = workshop.Ingredients.ToDictionary(i => i.Id, i => i.Name);
        var amounts = plan.Needs.Where(n => n.Classes > 0)
            .Select(n => $"{names[n.IngredientId]} {n.Classes:0.######}g");
        return $"{prefix} · {string.Join(", ", amounts)}";
    }
}
