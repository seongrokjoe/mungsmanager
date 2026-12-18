using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private const string TasksUrl = "/api/tasks";
    private record TaskState(int Revision, Workshop Workshop, Alert[] Alerts);

    private static async Task<TaskState> ReadTasks(HttpClient client) =>
        (await client.GetFromJsonAsync<TaskState>("/api/state"))!;

    [Theory]
    [InlineData("owner", "대표")]
    [InlineData("staff", "직원")]
    [InlineData("admin", "관리자")]
    public async Task ManualTaskUsesSessionAndIgnoresForgedMetadata(string role, string actor)
    {
        using var client = await SignedIn(role);
        var day = (await Read(client)).Today;
        var create = new
        {
            revision = 1, requestId = "new",
            task = new
            {
                title = "  계량 확인 ", detail = " 닭가슴살 ", dueDate = day, bookingId = "class-1", batchId = "batch-1",
                source = "auto", ruleKey = "purchase", createdBy = "다른 사람", completedBy = "다른 사람", status = "done"
            }
        };
        await Check(await client.PostAsJsonAsync(TasksUrl, create), OK);
        await Check(await client.PostAsJsonAsync(TasksUrl, create), OK);
        var state = await ReadTasks(client);
        var task = Assert.Single(state.Workshop.Tasks);
        Assert.NotEmpty(task.Id);
        Assert.Equal("계량 확인", task.Title);
        Assert.Equal("닭가슴살", task.Detail);
        Assert.Equal("open", task.Status);
        Assert.Null(task.Assignee);
        Assert.Equal(day, task.DueDate);
        Assert.Equal("class-1", task.BookingId);
        Assert.Equal("batch-1", task.BatchId);
        Assert.Equal(actor, task.CreatedBy);
        Assert.Null(task.CompletedBy);
        Assert.Equal("manual", task.Source);
        Assert.Null(task.RuleKey);
        Assert.Contains(state.Alerts, a => a.RelatedId == task.Id && a.Screen == "tasks");

        var edit = new { revision = 2, requestId = "edit", task = task with { Title = "재확인", Assignee = "staff" } };
        await Check(await client.PostAsJsonAsync(TasksUrl, edit), OK);
        var path = $"{TasksUrl}/{task.Id}";
        var complete = new { revision = 3, requestId = "done" };
        foreach (var response in await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => client.PostAsJsonAsync(path + "/complete", complete))))
            await Check(response, OK);
        var completed = await ReadTasks(client);
        Assert.Equal(4, completed.Revision);
        var done = Assert.Single(completed.Workshop.Tasks);
        Assert.Equal("재확인", done.Title);
        Assert.Equal("done", done.Status);
        Assert.Equal(actor, done.CompletedBy);
        Assert.EndsWith("+09:00", done.CompletedAt);
        Assert.DoesNotContain(completed.Alerts, a => a.RelatedId == task.Id);
        await Check(await client.PostAsJsonAsync(path + "/complete", new { revision = 4, requestId = "again" }), BadRequest);
        await Check(await client.PostAsJsonAsync(path + "/reopen", new { revision = 4, requestId = "undo" }), OK);
        var reopened = Assert.Single((await ReadTasks(client)).Workshop.Tasks);
        Assert.Equal("open", reopened.Status);
        Assert.Null(reopened.CompletedAt);
        Assert.Null(reopened.CompletedBy);
        using var owner = await SignedIn();
        var audit = (await owner.GetFromJsonAsync<Entry[]>("/api/audit"))!;
        Assert.Equal(4, audit.Length);
        Assert.All(audit, row => Assert.Equal(actor, row.Actor));
        Assert.Equal($"tasks/{task.Id}/reopen", audit[0].Action);
    }

    [Fact]
    public async Task StaffCannotBypassOwnerAssignmentOrChangeAnotherActorsCompletion()
    {
        using var staff = await SignedIn("staff");
        using var owner = await SignedIn();
        using var admin = await SignedIn("admin");
        using var anonymous = host.CreateClient();
        var request = new { revision = 1, requestId = "one", task = new { title = "대표 업무", assignee = "owner" } };
        await Check(await anonymous.PostAsJsonAsync(TasksUrl, request), Unauthorized);
        staff.DefaultRequestHeaders.Add("X-Mungs-Role", "owner");
        await Check(await staff.PostAsJsonAsync(TasksUrl, request), Conflict);
        staff.DefaultRequestHeaders.Remove("X-Mungs-Role");
        await Check(await staff.PostAsJsonAsync(TasksUrl, request), OK);
        Assert.Empty((await ReadTasks(staff)).Workshop.Tasks);
        var task = Assert.Single((await ReadTasks(owner)).Workshop.Tasks);
        var path = $"{TasksUrl}/{task.Id}";
        var edit = new { revision = 2, requestId = "edit", task = task with { Assignee = null } };
        await Check(await staff.PostAsJsonAsync(TasksUrl, edit), Forbidden);
        await Check(await staff.PostAsJsonAsync(path + "/complete", new { revision = 2, requestId = "bypass" }), Forbidden);
        await Check(await admin.PostAsJsonAsync(TasksUrl, edit), OK);
        await Check(await staff.PostAsJsonAsync(path + "/cancel", new { revision = 3, requestId = "denied" }), Forbidden);
        await Check(await staff.PostAsJsonAsync(path + "/complete", new { revision = 3, requestId = "complete" }), OK);
        await Check(await owner.PostAsJsonAsync(path + "/reopen", new { revision = 4, requestId = "undo" }), OK);
        await Check(await admin.PostAsJsonAsync(path + "/complete", new { revision = 5, requestId = "admin" }), OK);
        await Check(await staff.PostAsJsonAsync(path + "/reopen", new { revision = 6, requestId = "no" }), Forbidden);
        await Check(await admin.PostAsJsonAsync(path + "/reopen", new { revision = 6, requestId = "back" }), OK);
        await Check(await owner.PostAsJsonAsync(path + "/cancel", new { revision = 7, requestId = "cancel" }), OK);
        Assert.Equal("cancelled", Assert.Single((await ReadTasks(owner)).Workshop.Tasks).Status);
        await Check(await admin.PostAsJsonAsync(path + "/reopen", new { revision = 8, requestId = "restore" }), OK);
        Assert.Equal("open", Assert.Single((await ReadTasks(staff)).Workshop.Tasks).Status);
    }

    [Fact]
    public async Task InvalidTaskInputsLeaveRevisionAndAuditUntouched()
    {
        using var client = await SignedIn();
        object[] invalid = [new { title = " " }, new { title = "업무", assignee = "admin" },
            new { title = "업무", dueDate = "2026-02-29" }, new { title = "업무", bookingId = "missing" },
            new { title = "업무", batchId = "missing" }, new { title = "업무", purchaseId = "missing" },
            new { title = "업무", id = "missing" }, new { title = new string('a', 101) },
            new { title = "업무", detail = new string('a', 2001) }];
        foreach (var task in invalid)
            await Check(await client.PostAsJsonAsync(TasksUrl, new { revision = 1, requestId = "bad", task }), BadRequest);
        Assert.Equal(1, (await ReadTasks(client)).Revision);
        Assert.Empty((await client.GetFromJsonAsync<Entry[]>("/api/audit"))!);
    }

    [Fact]
    public async Task TasklessLegacyDatabaseLoadsAndPersistsEditsWithoutSavingAlerts()
    {
        using (var client = await SignedIn()) await Read(client);
        host.Dispose();
        var connection = $"Data Source={Path.Combine(directory.FullName, "mungs.db")}";
        using (var db = new SqliteConnection(connection))
        {
            db.Open();
            using var command = db.CreateCommand();
            command.CommandText = "UPDATE WorkshopRevisions SET Snapshot=json_remove(Snapshot, '$.tasks')";
            command.ExecuteNonQuery();
        }
        host = new App(directory.FullName);
        using var restarted = await SignedIn();
        var state = await ReadTasks(restarted);
        Assert.Empty(state.Workshop.Tasks);
        Assert.NotEmpty(state.Alerts);
        await Check(await restarted.PostAsJsonAsync(TasksUrl,
            new { revision = 1, requestId = "create", task = new { title = "정리" } }), OK);
        using var updated = new SqliteConnection(connection);
        updated.Open();
        using var read = updated.CreateCommand();
        read.CommandText = "SELECT Snapshot FROM WorkshopRevisions WHERE Revision=2";
        var json = JsonSerializer.Deserialize<JsonElement>((string)read.ExecuteScalar()!);
        Assert.False(json.TryGetProperty("alerts", out _));
        Assert.Equal("정리", json.GetProperty("tasks")[0].GetProperty("title").GetString());
    }

    [Fact]
    public async Task AlertsRecomputeByRoleAndTodayIndependentOfSelectedDates()
    {
        using var owner = await SignedIn();
        var day = (await Read(owner)).Today;
        await Check(await owner.PostAsJsonAsync("/api/purchases", new { revision = 1, requestId = "buy", from = day, to = day }), OK);
        var purchase = Assert.Single((await Read(owner)).Workshop.Purchases);
        await Check(await owner.PostAsJsonAsync(TasksUrl, new { revision = 2, requestId = "private",
            task = new { title = "대표 전용", dueDate = day, assignee = "owner", purchaseId = purchase.Id } }), OK);
        await Check(await owner.PostAsJsonAsync(TasksUrl, new { revision = 3, requestId = "public",
            task = new { title = "직원 업무", dueDate = "2000-01-01", assignee = "staff" } }), OK);
        await Check(await owner.PostAsJsonAsync("/api/stock", new { revision = 4, requestId = "old",
            kind = "receive", ingredientId = "carrot", grams = 1, expiresAt = "2000-01-01" }), OK);
        await Check(await owner.PostAsJsonAsync("/api/consultations", new { revision = 5, requestId = "noted",
            consultation = new { bookingId = "class-1", notes = "상담함", weight = (decimal?)null } }), OK);
        foreach (var role in new[] { "owner", "admin", "staff" })
        {
            using var reader = await SignedIn(role);
            var state = (await reader.GetFromJsonAsync<TaskState>("/api/state?from=1999-01-01"))!;
            var alerts = state.Alerts;
            Assert.Equal(role != "staff", alerts.Any(a => a.Kind == "purchase" && a.RelatedId == purchase.Id));
            Assert.Equal(role != "staff", alerts.Any(a => a.Kind == "task" && a.Severity == "warn"));
            Assert.Contains(alerts, a => a.Kind == "task" && a.Severity == "danger");
            Assert.Contains(alerts, a => a.Kind == "expiry" && a.Severity == "danger");
            Assert.Contains(alerts, a => a.Kind == "stockout" && a.RelatedId == "beef");
            Assert.Equal("class-2", Assert.Single(alerts, a => a.Kind == "consultation").RelatedId);
            if (role == "staff")
            {
                Assert.Equal(0, Assert.Single(state.Workshop.Purchases).Amount);
                Assert.All(state.Workshop.Ingredients, i => Assert.Equal(0, i.PackPrice));
                Assert.DoesNotContain(alerts, a => a.Content.Contains("대표 전용"));
                Assert.DoesNotContain(alerts, a => a.Content.Contains(purchase.Amount.ToString()));
            }
        }
        await Check(await owner.PostAsJsonAsync("/api/bookings/class-2/cancel", new { revision = 6, requestId = "cancel" }), OK);
        Assert.DoesNotContain((await ReadTasks(owner)).Alerts, a => a.Kind == "consultation");
    }
}
