using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private WebApplicationFactory<Program> Production(string? ownerPin, TimeProvider? clock = null) =>
        host.WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Production");
            if (clock != null) builder.ConfigureServices(services => services.AddSingleton(clock));
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["MUNGS_OWNER_PIN"] = ownerPin,
                ["MUNGS_STAFF_PIN"] = "000002",
                ["MUNGS_ADMIN_PIN"] = "000003"
            }));
        });

    [Fact]
    public async Task AnonymousHealthOnlyReportsConnectionVersionAndMode()
    {
        using var client = host.CreateClient();
        var body = await client.GetFromJsonAsync<JsonElement>("/api/health");
        Assert.Equal(4, body.EnumerateObject().Count());
        Assert.True(body.GetProperty("connected").GetBoolean());
        Assert.Equal("SQLite", body.GetProperty("provider").GetString());
        Assert.True(Version.TryParse(body.GetProperty("version").GetString(), out _));
        Assert.Equal("trial", body.GetProperty("mode").GetString());
        Assert.DoesNotContain(directory.FullName, body.ToString());
        await Check(await client.GetAsync("/api/state"), Unauthorized);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("1111")]
    [InlineData("000002")]
    [InlineData("secret")]
    public void ProductionRejectsMissingDemoDuplicateAndMalformedPinsBeforeCreatingDatabase(string? pin)
    {
        using var app = Production(pin);
        var error = Assert.ThrowsAny<Exception>(() => app.CreateClient());
        Assert.Contains("PIN", error.ToString());
        if (pin != null) Assert.DoesNotContain(pin, error.Message);
        Assert.False(File.Exists(Path.Combine(directory.FullName, "mungs.db")));
    }

    [Fact]
    public async Task HealthFailureHidesConnectionDetails()
    {
        var path = Path.Combine(directory.FullName, "missing.db");
        await using var db = new WorkshopDb(new DbContextOptionsBuilder<WorkshopDb>()
            .UseSqlite($"Data Source={path};Mode=ReadOnly;Pooling=False").Options);
        var response = await Deployment.Health(db, true, CancellationToken.None);
        Assert.Equal(503, Assert.IsAssignableFrom<IStatusCodeHttpResult>(response).StatusCode);
        var body = JsonSerializer.SerializeToElement(Assert.IsAssignableFrom<IValueHttpResult>(response).Value);
        Assert.Equal(4, body.EnumerateObject().Count());
        Assert.False(body.GetProperty("connected").GetBoolean());
        Assert.Equal("production", body.GetProperty("mode").GetString());
        Assert.Equal("SQLite", body.GetProperty("provider").GetString());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("version").ValueKind);
        Assert.False(File.Exists(path));
    }

    [Fact]
    public async Task ProductionBlocksAllRolesForOneMinuteAfterFiveFailures()
    {
        var clock = new MonthClock();
        using var app = Production("000001", clock);
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        var health = await client.GetFromJsonAsync<JsonElement>("/api/health");
        Assert.Equal("production", health.GetProperty("mode").GetString());
        Task<HttpResponseMessage> Login(string role, string pin) =>
            client.PostAsJsonAsync("/api/login", new { role, pin });
        await Check(await client.PostAsJsonAsync("/api/login",
            new { role = "owner", pin = "000001", mode = "trial" }), BadRequest);
        for (int i = 0; i < 5; i++)
            await Check(await Login("owner", "1111"), Unauthorized);
        await Check(await Login("admin", "000003"), TooManyRequests);
        await Check(await client.GetAsync("/api/session"), Unauthorized);
        clock.Minutes++;
        var login = await Login("admin", "000003");
        await Check(login, OK);
        var cookie = Assert.Single(login.Headers.GetValues("Set-Cookie"));
        Assert.Contains("mungs.production", cookie);
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Equal("admin", (await client.GetFromJsonAsync<Session>("/api/session"))!.Role);
        await Check(await Login("staff", "000002"), OK);
        await Check(await Login("owner", "000001"), OK);
    }
}
