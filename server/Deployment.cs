using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Mungs;

public static class Deployment
{
    public static WebApplicationOptions Options(string[] args)
    {
        // Start.cmd는 환경 이름을 지정하지 않는다. 명시한 호스트 환경은 그대로 사용한다.
        var asp = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT");
        var dotnet = Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT");
        var production = string.Equals(asp, Environments.Production, StringComparison.OrdinalIgnoreCase)
            || string.Equals(dotnet, Environments.Production, StringComparison.OrdinalIgnoreCase);
        var trial = args.Length == 0 && string.IsNullOrWhiteSpace(asp) && string.IsNullOrWhiteSpace(dotnet)
            && string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ConnectionStrings__Postgres"));
        return new WebApplicationOptions
        {
            Args = args,
            EnvironmentName = production ? Environments.Production : trial ? "Trial" : null
        };
    }

    public static async Task<IResult> Health(WorkshopDb db, bool production, CancellationToken token)
    {
        var provider = db.Database.IsNpgsql() ? "PostgreSQL" : "SQLite";
        var mode = production ? "production" : "trial";
        string? version = null;
        try
        {
            await db.Database.OpenConnectionAsync(token);
            try
            {
                var connection = db.Database.GetDbConnection();
                await using var command = connection.CreateCommand();
                command.CommandText = "SELECT 1";
                await command.ExecuteScalarAsync(token);
                version = connection is NpgsqlConnection pg
                    ? pg.PostgreSqlVersion.ToString() : connection.ServerVersion;
            }
            finally { await db.Database.CloseConnectionAsync(); }
        }
        catch (Exception) when (!token.IsCancellationRequested)
        {
            // 연결 예외에는 경로와 호스트 정보가 포함될 수 있다.
            version = null;
        }
        var connected = version != null;
        return Results.Json(new { connected, provider, version, mode }, statusCode: connected ? 200 : 503);
    }
}

public enum LoginResult { Success, Invalid, Blocked }

public sealed class LoginAccess
{
    private readonly Dictionary<string, (string Name, string Pin)> accounts = new()
    {
        ["owner"] = ("대표", "1111"),
        ["staff"] = ("직원", "2222"),
        ["admin"] = ("관리자", "3333")
    };
    private readonly TimeProvider clock;
    private readonly Dictionary<string, Queue<DateTimeOffset>> failures = new();
    private DateTimeOffset nextCleanup;
    public bool Production { get; }

    public LoginAccess(IHostEnvironment environment, IConfiguration config, TimeProvider clock)
    {
        this.clock = clock;
        Production = environment.IsProduction();
        if (!Production) return;
        HashSet<string> used = [];
        foreach (var role in accounts.Keys.ToArray())
        {
            var key = $"MUNGS_{role.ToUpperInvariant()}_PIN";
            var pin = config[key];
            if (pin is not { Length: >= 6 and <= 32 } || !pin.All(char.IsAsciiDigit) || !used.Add(pin))
                throw new InvalidOperationException($"{key} 설정이 필요합니다. 운영용 PIN은 역할별로 서로 다른 6~32자리 숫자여야 합니다.");
            accounts[role] = (accounts[role].Name, pin);
        }
    }

    public string Name(string role) => accounts[role].Name;

    public LoginResult Check(string address, string? role, string? pin)
    {
        bool Valid() => role != null && accounts.TryGetValue(role, out var account) && pin is { Length: <= 32 }
            && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(account.Pin), Encoding.UTF8.GetBytes(pin));
        if (!Production) return Valid() ? LoginResult.Success : LoginResult.Invalid;
        lock (failures)
        {
            var now = clock.GetUtcNow();
            var cutoff = now.AddMinutes(-1);
            if (now >= nextCleanup)
            {
                foreach (var key in failures.Where(p => p.Value.Last() <= cutoff).Select(p => p.Key).ToArray())
                    failures.Remove(key);
                nextCleanup = now.AddMinutes(1);
            }
            if (!failures.TryGetValue(address, out var attempts)) attempts = new();
            if (attempts.Count == 5 && attempts.Last() > cutoff) return LoginResult.Blocked;
            while (attempts.TryPeek(out var time) && time <= cutoff) attempts.Dequeue();
            if (Valid())
            {
                failures.Remove(address);
                return LoginResult.Success;
            }
            attempts.Enqueue(now);
            failures[address] = attempts;
            return LoginResult.Invalid;
        }
    }
}
