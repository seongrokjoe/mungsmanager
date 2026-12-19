using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests : IDisposable
{
    private record State(int Revision, string Today, Workshop Workshop, Plan Plan, List<Part> Reserved,
        Dictionary<string, decimal> RecipeCosts);
    private record Receipt(int Revision);
    private record Session(string Role, string Name);
    private record Entry(DateTime At, string Actor, string Action, int Revision);

    private sealed class App(string path, TimeProvider? clock = null, bool autoTasks = false, bool integrations = false,
        bool legacy = true) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.ConfigureServices(services => services.AddSingleton<IPushSender, MockPush>());
            if (legacy)
            {
                builder.ConfigureServices(services => services.AddSingleton<Func<DateOnly, Workshop>>(LegacySeed.Create));
                builder.UseSetting("Commerce:ReadOnly", "false");
            }
            if (clock != null)
                builder.ConfigureServices(services => services.AddSingleton(clock));
            builder.UseEnvironment("Trial").ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["MUNGS_DATA_DIR"] = path,
                    ["ConnectionStrings:Postgres"] = "",
                    ["MUNGS_PUSH_SUBJECT"] = "",
                    ["Automation:BriefingTime"] = "06:30",
                    ["Automation:PrepTime"] = "06:31",
                    ["Automation:PollSeconds"] = "1",
                    // 수동 요청 테스트는 초기 revision을 고정한다. 자동 생성 테스트에서는 실제 워커를 켠다.
                    ["Automation:TasksEnabled"] = autoTasks.ToString(),
                    ["Integrations:Enabled"] = integrations.ToString(),
                    ["Automation:BackupEnabled"] = "false",
                    ["Logging:LogLevel:Default"] = "Critical"
                }));
        }
    }

    private readonly DirectoryInfo directory = Directory.CreateTempSubdirectory("mungs-test-");
    private App host;

    public WorkshopApiTests() => host = new App(directory.FullName);

    public void Dispose()
    {
        host.Dispose();
        SqliteConnection.ClearAllPools();
        // Test databases are created directly in this unique, empty directory.
        foreach (var file in directory.GetFiles("mungs.db*")) file.Delete();
        foreach (var file in directory.GetFiles("automation.json*")) file.Delete();
        var recordings = new DirectoryInfo(Path.Combine(directory.FullName, "recordings"));
        if (recordings.Exists) recordings.Delete(recursive: true);
        var notifications = new DirectoryInfo(Path.Combine(directory.FullName, "notifications"));
        if (notifications.Exists) notifications.Delete(recursive: true);
        directory.Delete();
    }

    private static async Task Check(HttpResponseMessage response, HttpStatusCode expected)
    {
        Assert.True(response.StatusCode == expected,
            $"Expected {expected}, received {response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        if (response.IsSuccessStatusCode) return;
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(string.IsNullOrWhiteSpace(body.GetProperty("message").GetString()));
    }

    private async Task<HttpClient> SignedIn(string role = "owner")
    {
        var client = host.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var pin = role switch { "owner" => "1111", "staff" => "2222", "admin" => "3333", _ => "" };
        var response = await client.PostAsJsonAsync("/api/login", new { role, pin });
        await Check(response, OK);
        var session = await client.GetFromJsonAsync<Session>("/api/session");
        Assert.Equal(role, session!.Role);
        Assert.False(string.IsNullOrWhiteSpace(session.Name));
        return client;
    }

    private static async Task<State> Read(HttpClient client) =>
        (await client.GetFromJsonAsync<State>("/api/state"))!;

    private static decimal Chicken(State state) =>
        state.Workshop.Ingredients.Single(i => i.Id == "chicken").Stock;

    private static object Receive(int revision, string requestId, decimal grams = 75m) =>
        new { revision, requestId, ingredientId = "chicken", kind = "receive", grams, note = "테스트 입고" };

    [Fact]
    public async Task AnonymousRequestsAreDeniedAndLogoutRemovesSession()
    {
        using var client = host.CreateClient();
        await Check(await client.GetAsync("/api/session"), Unauthorized);
        await Check(await client.GetAsync("/api/state"), Unauthorized);
        await Check(await client.PostAsJsonAsync("/api/stock", Receive(1, "first")), Unauthorized);
        await Check(await client.PostAsJsonAsync("/api/login", new { role = "owner", pin = "0000" }), Unauthorized);
        await Check(await client.GetAsync("/api/state"), Unauthorized);
        using var owner = await SignedIn();
        await Check(await owner.PostAsJsonAsync("/api/logout", new { }), OK);
        await Check(await owner.GetAsync("/api/session"), Unauthorized);
    }

    [Fact]
    public async Task RepeatedInvalidLoginAttemptsAreThrottled()
    {
        using var client = host.CreateClient();
        for (var attempt = 0; attempt < 15; attempt++)
            await Check(await client.PostAsJsonAsync("/api/login", new { role = "owner", pin = "bad" }), Unauthorized);
        await Check(await client.PostAsJsonAsync("/api/login", new { role = "owner", pin = "bad" }), TooManyRequests);
    }

    [Fact]
    public async Task StaffCanUseInventoryButCannotSeePricesChangeRecipesOrReadAudit()
    {
        using var owner = await SignedIn();
        var initial = await Read(owner);
        Assert.Contains(initial.Workshop.Ingredients, i => i.PackPrice > 0);
        Assert.True(initial.RecipeCosts["chicken-bowl@1"] > 0);
        await Check(await owner.PostAsJsonAsync("/api/bookings/class-1/complete",
            new { initial.Revision, requestId = "owner-complete" }), OK);

        using var staff = await SignedIn("staff");
        var state = await Read(staff);
        Assert.All(state.Workshop.Ingredients, i => Assert.Equal(0, i.PackPrice));
        Assert.All(state.RecipeCosts.Values, value => Assert.Equal(0, value));
        Assert.Equal(0, state.Plan.Cost);
        Assert.Equal(0, state.Plan.Amount);
        Assert.All(state.Plan.Sheets, sheet => Assert.Equal(0, sheet.Cost));
        Assert.All(state.Plan.Needs, need => Assert.Equal(0, need.Amount));
        Assert.Equal(0, state.Workshop.Bookings.Single(b => b.Id == "class-1").Completion!.Cost);
        await Check(await staff.GetAsync("/api/audit"), Forbidden);
        await Check(await staff.PostAsJsonAsync("/api/recipes", new
        {
            state.Revision, requestId = "forbidden", recipe = state.Workshop.Recipes.First()
        }), Forbidden);
        await Check(await staff.PostAsJsonAsync("/api/stock", Receive(state.Revision, "staff-receive")), OK);
        var after = await Read(owner);
        Assert.Equal(Chicken(state) + 75, Chicken(after));
        Assert.True(after.Workshop.Bookings.Single(b => b.Id == "class-1").Completion!.Cost > 0);
    }

    [Fact]
    public async Task DuplicateParallelCompletionDeductsOnceAndCanBeReplayedAfterRestart()
    {
        const string endpoint = "/api/bookings/class-1/complete";
        using var client = await SignedIn();
        var before = await Read(client);
        var payload = new { before.Revision, requestId = "replayed-completion" };
        var responses = await Task.WhenAll(Enumerable.Range(0, 6)
            .Select(_ => client.PostAsJsonAsync(endpoint, payload)));
        foreach (var response in responses)
        {
            await Check(response, OK);
            Assert.Equal(before.Revision + 1, (await response.Content.ReadFromJsonAsync<Receipt>())!.Revision);
        }

        host.Dispose();
        Assert.True(File.Exists(Path.Combine(directory.FullName, "mungs.db")));
        host = new App(directory.FullName);
        using var restarted = await SignedIn();
        await Check(await restarted.PostAsJsonAsync(endpoint, payload), OK);
        var after = await Read(restarted);
        Assert.Equal(before.Revision + 1, after.Revision);
        var completed = after.Workshop.Bookings.Single(b => b.Id == "class-1");
        Assert.Equal("completed", completed.Status);
        Assert.NotEmpty(completed.Completion!.Parts);
        foreach (var part in completed.Completion.Parts)
        {
            decimal Stock(State s) => s.Workshop.Ingredients.Single(i => i.Id == part.IngredientId).Stock;
            Assert.Equal(Stock(before) - part.Grams, Stock(after));
        }
        var entry = Assert.Single((await restarted.GetFromJsonAsync<Entry[]>("/api/audit"))!);
        Assert.False(string.IsNullOrWhiteSpace(entry.Actor));
        Assert.Equal(after.Revision, entry.Revision);
        Assert.Equal(DateTimeKind.Utc, entry.At.Kind);
    }

    [Fact]
    public async Task SimultaneousDistinctRequestsAndStaleUpdatesCannotOverwriteStock()
    {
        using var client = await SignedIn();
        var before = await Read(client);
        var requests = Enumerable.Range(1, 5).Select(n => Receive(before.Revision, $"receipt-{n}")).ToList();
        var responses = await Task.WhenAll(requests.Select(r => client.PostAsJsonAsync("/api/stock", r)));
        Assert.Single(responses, response => response.StatusCode == OK);
        foreach (var rejected in responses.Where(r => r.StatusCode != OK)) await Check(rejected, Conflict);
        await Check(await client.PostAsJsonAsync("/api/stock", Receive(before.Revision, "stale")), Conflict);
        var after = await Read(client);
        Assert.Equal(Chicken(before) + 75, Chicken(after));
        Assert.Equal(before.Revision + 1, after.Revision);
    }

    [Fact]
    public async Task ARequestIdCannotBeReusedByAnotherUserOrForAnotherOperation()
    {
        using var owner = await SignedIn();
        using var admin = await SignedIn("admin");
        var before = await Read(owner);
        var request = Receive(before.Revision, "receipt");
        await Check(await owner.PostAsJsonAsync("/api/stock", request), OK);
        await Check(await admin.PostAsJsonAsync("/api/stock", request), Conflict);
        await Check(await owner.PostAsJsonAsync("/api/bookings/class-1/cancel", request), Conflict);
        await Check(await owner.PostAsJsonAsync("/api/stock", Receive(before.Revision, "receipt", 50)), Conflict);
        await Check(await owner.PostAsJsonAsync("/api/stock", Receive(before.Revision + 1, "receipt")), Conflict);
        Assert.Single((await admin.GetFromJsonAsync<Entry[]>("/api/audit"))!);
    }

    [Fact]
    public async Task AReplayAfterAnotherChangeReturnsItsOriginalRevisionAndPreservesSubsequentChanges()
    {
        using var client = await SignedIn();
        var before = await Read(client);
        var receipt = Receive(before.Revision, "first");
        await Check(await client.PostAsJsonAsync("/api/stock", receipt), OK);
        await Check(await client.PostAsJsonAsync("/api/stock", Receive(before.Revision + 1, "second", 50)), OK);
        var repeated = await client.PostAsJsonAsync("/api/stock", receipt);
        await Check(repeated, OK);
        Assert.Equal(before.Revision + 1, (await repeated.Content.ReadFromJsonAsync<Receipt>())!.Revision);
        var after = await Read(client);
        Assert.Equal(before.Revision + 2, after.Revision);
        Assert.Equal(Chicken(before) + 125, Chicken(after));
        var audit = await client.GetFromJsonAsync<Entry[]>("/api/audit");
        Assert.Equal(new[] { after.Revision, after.Revision - 1 }, audit!.Select(e => e.Revision));
    }

    [Theory]
    [InlineData("{")]
    [InlineData("null")]
    [InlineData("[]")]
    [InlineData("{}")]
    [InlineData("""{"revision":1,"requestId":"bad","kind":"receive","ingredientId":"chicken","grams":-3}""")]
    [InlineData("""{"revision":1,"requestId":"bad","kind":"receive","ingredientId":"chicken","grams":"oops"}""")]
    public async Task MalformedOrInvalidPayloadHasNoSideEffects(string raw)
    {
        using var client = await SignedIn();
        var before = await Read(client);
        await Check(await client.PostAsync("/api/stock", new StringContent(raw, Encoding.UTF8, "application/json")),
            BadRequest);
        Assert.Equal(before.Revision, (await Read(client)).Revision);
        Assert.Empty((await client.GetFromJsonAsync<Entry[]>("/api/audit"))!);
    }

    [Fact]
    public async Task CrossOriginWritesAreRejected()
    {
        using var client = await SignedIn();
        var before = await Read(client);
        client.DefaultRequestHeaders.Add("Origin", "https://other.example");
        await Check(await client.PostAsJsonAsync("/api/stock", Receive(before.Revision, "cross-site")), Forbidden);
        Assert.Equal(before.Revision, (await Read(client)).Revision);
    }

    [Fact]
    public async Task InvalidDateRangeIsRejectedAndPlannedDemandUsesInclusiveDates()
    {
        using var client = await SignedIn();
        var today = await Read(client);
        var tomorrow = today.Workshop.Bookings.Single(b => b.Id == "class-3").Date;
        await Check(await client.GetAsync("/api/state?from=2026-02-30"), BadRequest);
        await Check(await client.GetAsync($"/api/state?from={tomorrow}&to={today.Today}"), BadRequest);
        var both = await client.GetFromJsonAsync<State>($"/api/state?from={today.Today}&to={tomorrow}");
        Assert.NotNull(both);
        Assert.Equal(today.Plan.Sheets.Count + 1, both.Plan.Sheets.Count);
        Assert.Contains(both.Plan.Sheets, s => s.Id == "class-3");
        Assert.Contains(both.Plan.Sheets, s => s.Id == "batch-1");
        Assert.Equal(today.Reserved, both.Reserved);
    }

    [Fact]
    public async Task InsufficientStockLeavesTheEntireBookingAndAllIngredientsIntact()
    {
        using var client = await SignedIn();
        var before = await Read(client);
        await Check(await client.PostAsJsonAsync("/api/bookings/class-2/complete",
            new { before.Revision, requestId = "insufficient" }), BadRequest);
        var after = await Read(client);
        Assert.Equal(before.Revision, after.Revision);
        Assert.Equal(before.Workshop.Ingredients, after.Workshop.Ingredients);
        Assert.Equal("planned", after.Workshop.Bookings.Single(b => b.Id == "class-2").Status);
        Assert.Empty((await client.GetFromJsonAsync<Entry[]>("/api/audit"))!);
    }

    [Fact]
    public async Task EditingThenCancellingABookingChangesDemandAndShoppingButNotPhysicalStock()
    {
        using var client = await SignedIn();
        var before = await Read(client);
        var lesson = before.Workshop.Bookings.Single(b => b.Id == "class-1");
        Assert.Contains("소고기 안심", before.Plan.Sheets.Single(s => s.Id == "class-2").Warnings);
        Need NeedFor(State state) => state.Plan.Needs.Single(n => n.IngredientId == "chicken");
        decimal ReservedFor(State state) => state.Reserved.Single(p => p.IngredientId == "chicken").Grams;
        var existing = NeedFor(before);
        var booking = lesson with
        {
            Menus = lesson.Menus.Select(m => m.RecipeId == "chicken-bowl" ? m with { Scale = 2.25m } : m).ToList()
        };
        await Check(await client.PostAsJsonAsync("/api/bookings", new
        {
            booking, before.Revision, requestId = "change-scale"
        }), OK);

        var edited = await Read(client);
        Assert.Equal(Chicken(before), Chicken(edited));
        Assert.Equal(ReservedFor(before) + 300, ReservedFor(edited));
        Assert.Equal(existing.Classes + 300, NeedFor(edited).Classes);
        Assert.Equal(existing.Production, NeedFor(edited).Production);
        Assert.Equal(1, NeedFor(edited).Packs);
        Assert.Equal(11900, NeedFor(edited).Amount);

        await Check(await client.PostAsJsonAsync("/api/bookings/class-1/cancel",
            new { edited.Revision, requestId = "cancel" }), OK);
        var cancelled = await Read(client);
        Assert.Equal(Chicken(before), Chicken(cancelled));
        Assert.Equal(ReservedFor(edited) - 900, ReservedFor(cancelled));
        Assert.Equal(0, NeedFor(cancelled).Packs);
        Assert.DoesNotContain(cancelled.Plan.Sheets, s => s.Id == "class-1");
    }

    [Fact]
    public async Task UpdatingRecipeDoesNotAlterExistingBookingsOrBatchMeasurements()
    {
        using var client = await SignedIn("admin");
        var before = await Read(client);
        var original = before.Workshop.Recipes.Single(r => r.Id == "muffin");
        var recipe = original with { Parts = [new Part("carrot", 100)] };
        await Check(await client.PostAsJsonAsync("/api/recipes", new
        {
            recipe, before.Revision, requestId = "new-version"
        }), OK);
        var after = await Read(client);
        Assert.Equal(new[] { 1, 2 }, after.Workshop.Recipes.Where(r => r.Id == "muffin").Select(r => r.Version));
        Assert.Equal(before.Plan.Needs, after.Plan.Needs);
        Assert.Equal(before.Reserved, after.Reserved);

        await Check(await client.PostAsJsonAsync("/api/batches/batch-1/complete",
            new { after.Revision, requestId = "produce" }), OK);
        var completed = await Read(client);
        var batch = completed.Workshop.Batches.Single(b => b.Id == "batch-1");
        Assert.Equal("completed", batch.Status);
        Assert.Equal(180, batch.Completion!.Parts.Single(p => p.IngredientId == "pumpkin").Grams);
        await Check(await client.PostAsJsonAsync("/api/batches/batch-1/complete",
            new { completed.Revision, requestId = "produce-again" }), BadRequest);
        Assert.Equal(completed.Revision, (await Read(client)).Revision);
    }
}
