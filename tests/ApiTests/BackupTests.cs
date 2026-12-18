using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Mungs;

namespace ApiTests;

public sealed class BackupTests : IDisposable
{
    private readonly DirectoryInfo root = Directory.CreateTempSubdirectory("mungs-backups-");
    private string Data => Path.Combine(root.FullName, "data");
    private string Copy => Path.Combine(root.FullName, "copy");
    private string Destination => Path.Combine(root.FullName, "restored");

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        if (Path.GetRelativePath(Path.GetTempPath(), root.FullName) != root.Name ||
            !root.Name.StartsWith("mungs-backups-", StringComparison.Ordinal)) throw new IOException();
        root.Delete(recursive: true);
    }

    private sealed class Clock : TimeProvider
    {
        public volatile int Minutes;
        public override DateTimeOffset GetUtcNow() =>
            new DateTimeOffset(2026, 12, 31, 21, 59, 0, TimeSpan.FromHours(9)).AddMinutes(Minutes).ToUniversalTime();
    }

    private sealed class Host(string directory, Clock clock, bool automatic = false) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.ConfigureServices(services => services.AddSingleton<TimeProvider>(clock));
            builder.ConfigureAppConfiguration((_, cfg) => cfg.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["MUNGS_DATA_DIR"] = directory,
                ["ConnectionStrings:Postgres"] = "",
                ["Automation:BackupEnabled"] = automatic.ToString(),
                ["Automation:TasksEnabled"] = "false",
                ["Integrations:Enabled"] = "false",
                ["Automation:BackupTime"] = "22:01",
                ["Automation:PollSeconds"] = "1",
                ["Logging:LogLevel:Default"] = "Critical"
            }));
        }

        public async Task<HttpClient> Admin()
        {
            var client = CreateClient();
            (await client.PostAsJsonAsync("/api/login", new { role = "admin", pin = "3333" })).EnsureSuccessStatusCode();
            return client;
        }
    }

    [Fact]
    public async Task OnlineBackupRestoresAConsistentRevisionReceiptAndEmergencyStop()
    {
        using var app = new Host(Data, new Clock());
        using var api = await app.Admin();
        (await api.PostAsJsonAsync("/api/automation", new { paused = true })).EnsureSuccessStatusCode();
        var payload = new { revision = 1, requestId = "test", ingredientId = "chicken", kind = "count", grams = 421 };
        (await api.PostAsJsonAsync("/api/stock", payload)).EnsureSuccessStatusCode();
        BackupSetup.Create(Data, Copy);
        (await api.PostAsJsonAsync("/api/stock", new { revision = 2, requestId = "after", ingredientId = "chicken",
            kind = "count", grams = 42 })).EnsureSuccessStatusCode();
        BackupSetup.Restore(Copy, Destination);
        using var restored = new Host(Destination, new Clock());
        using var client = await restored.Admin();
        var state = await client.GetFromJsonAsync<JsonElement>("/api/state");
        Assert.Equal(2, state.GetProperty("revision").GetInt32());
        var chicken = state.GetProperty("workshop").GetProperty("ingredients").EnumerateArray()
            .Single(i => i.GetProperty("id").GetString() == "chicken");
        Assert.Equal(421m, chicken.GetProperty("stock").GetDecimal());
        Assert.True((await client.GetFromJsonAsync<JsonElement>("/api/automation")).GetProperty("paused").GetBoolean());
        (await client.PostAsJsonAsync("/api/stock", payload)).EnsureSuccessStatusCode();
        Assert.Equal(2, (await client.GetFromJsonAsync<JsonElement>("/api/state")).GetProperty("revision").GetInt32());
        Assert.Equal(3, (await api.GetFromJsonAsync<JsonElement>("/api/state")).GetProperty("revision").GetInt32());
    }

    [Fact]
    public async Task NoOverwriteOrPublishOnCorruption()
    {
        using var app = new Host(Data, new Clock());
        using var api = await app.Admin();
        BackupSetup.Create(Data, Copy);
        Assert.Throws<IOException>(() => BackupSetup.Create(Data, Copy));
        Assert.Throws<IOException>(() => BackupSetup.Restore(Copy, Data));
        var journal = Path.Combine(Copy, "automation.json");
        File.AppendAllText(journal, " ");
        Assert.Throws<InvalidDataException>(() => BackupSetup.Restore(Copy, Destination));
        Assert.False(Directory.Exists(Destination));
        Assert.True(File.Exists(journal));
    }

    [Fact]
    public void UnknownCommandsAreIgnoredAndMissingSourceCannotBecomeANewDatabase()
    {
        Assert.False(BackupSetup.TryCommand(["--urls", "http://127.0.0.1:5100"]));
        Assert.Throws<SqliteException>(() => BackupSetup.Create(Data, Copy));
        Assert.False(Directory.Exists(Data));
        Assert.False(Directory.Exists(Copy));
    }

    [Fact]
    public async Task ScheduledBackupRespectsKoreanTimePauseAndRestart()
    {
        var clock = new Clock { Minutes = 1 };
        var day = Path.Combine(Data, "backups", "2026-12-31");
        using (var host = new Host(Data, clock, true))
        {
            using var client = await host.Admin();
            await Task.Delay(1200);
            Assert.False(Directory.Exists(day));
            (await client.PostAsJsonAsync("/api/automation", new { paused = true })).EnsureSuccessStatusCode();
            clock.Minutes++;
            await Task.Delay(1200);
            Assert.False(Directory.Exists(day));
            (await client.PostAsJsonAsync("/api/automation", new { paused = false })).EnsureSuccessStatusCode();
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            while (!Directory.Exists(day)) await Task.Delay(50, deadline.Token);
            (await client.PostAsJsonAsync("/api/bookings/class-1/cancel", new { revision = 1, requestId = "later" }))
                .EnsureSuccessStatusCode();
        }
        using var restarted = new Host(Data, clock, true);
        using var api = await restarted.Admin();
        await Task.Delay(1200);
        Assert.Single(Directory.EnumerateDirectories(Path.Combine(Data, "backups")));
        BackupSetup.Restore(day, Destination);
        using var snapshot = new Host(Destination, clock);
        using var restored = await snapshot.Admin();
        Assert.Equal(1, (await restored.GetFromJsonAsync<JsonElement>("/api/state")).GetProperty("revision").GetInt32());
    }
}
