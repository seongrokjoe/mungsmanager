using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Mungs;
using Npgsql;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private async Task<string> TransferSource()
    {
        using (var client = await SignedIn())
        {
            await Check(await client.PostAsJsonAsync("/api/stock", Receive(1, "before-transfer")), OK);
            await Check(await client.PostAsJsonAsync("/api/stock", Receive(2, "after-first", 5)), OK);
        }
        host.Dispose();
        SqliteConnection.ClearAllPools();
        return Path.Combine(directory.FullName, "mungs.db");
    }

    private static async Task CheckTransferredStore(DbContextOptions<WorkshopDb> options)
    {
        await using var db = new WorkshopDb(options);
        var store = new Store(db);
        var (revision, workshop) = await store.Read();
        Assert.Equal(3, revision);
        Assert.Equal(930, workshop.Ingredients.Single(i => i.Id == "chicken").Stock);
        var audit = Assert.IsType<List<Entry>>(JsonSerializer.Deserialize<List<Entry>>(
            JsonSerializer.Serialize(await store.Audit())));
        Assert.Equal([3, 2], audit.Select(e => e.Revision));
        Assert.All(audit, entry =>
        {
            Assert.Equal("대표", entry.Actor);
            Assert.Equal("stock", entry.Action);
            Assert.Equal(DateTimeKind.Utc, entry.At.Kind);
        });
        JsonElement Payload(int rev, string id) => JsonSerializer.SerializeToElement(Receive(rev, id), JsonSerializerOptions.Web);
        Assert.Equal(2, await store.Change(1, "before-transfer", "대표", "stock", Payload(1, "before-transfer"),
            _ => throw new Exception("재전송을 다시 적용했습니다.")));
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            store.Change(1, "before-transfer", "대표", "stock", Payload(1, "changed"), w => w));
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            store.Change(1, "stale", "대표", "stock", Payload(1, "stale"), w => w));

        using var barrier = new Barrier(2);
        async Task<bool> Race(string id)
        {
            await using var other = new WorkshopDb(options);
            try
            {
                var payload = Payload(3, id);
                await new Store(other).Change(3, id, "대표", "stock", payload, w =>
                {
                    Assert.True(barrier.SignalAndWait(TimeSpan.FromSeconds(10)));
                    return Domain.Apply(w, "stock", payload, "대표");
                });
                return true;
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("다른 기기")) { return false; }
        }
        var results = await Task.WhenAll(Task.Run(() => Race("first")), Task.Run(() => Race("second")));
        Assert.Single(results, success => success);
        Assert.Equal(4, (await store.Read()).Revision);
    }

    [Fact]
    public async Task TransferPreservesHistorySnapshotAndReplayAndRefusesNonemptyTarget()
    {
        var source = await TransferSource();
        var original = SHA256.HashData(await File.ReadAllBytesAsync(source));
        string snapshot;
        await using (var sqlite = new SqliteConnection($"Data Source={source};Mode=ReadOnly;Pooling=False"))
        {
            await sqlite.OpenAsync();
            using var cmd = sqlite.CreateCommand();
            cmd.CommandText = "SELECT Snapshot FROM WorkshopRevisions WHERE Revision=3";
            snapshot = Assert.IsType<string>(await cmd.ExecuteScalarAsync());
        }
        var options = new DbContextOptionsBuilder<WorkshopDb>()
            .UseSqlite($"Data Source={Path.Combine(directory.FullName, "mungs.db-target")};Pooling=False").Options;
        await using var target = new WorkshopDb(options);
        using var output = new StringWriter();
        var result = await StoreTransfer.Copy(source, target, output);
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot)));
        Assert.Equal(new TransferSummary(3, 2, 3, hash), result);
        Assert.Equal(2, output.ToString().Split(hash).Length - 1);
        Assert.DoesNotContain(source, output.ToString());
        Assert.DoesNotContain("before-transfer", output.ToString());
        await Assert.ThrowsAsync<InvalidDataException>(() => StoreTransfer.Copy(source, target, output));
        Assert.Equal(original, SHA256.HashData(await File.ReadAllBytesAsync(source)));
        await CheckTransferredStore(options);
    }

    [Fact]
    public void PostgresAndSqliteGenerateMatchingRevisionKeysWithoutConnecting()
    {
        using var pg = new WorkshopDb(new DbContextOptionsBuilder<WorkshopDb>().UseNpgsql().Options);
        using var sqlite = new WorkshopDb(new DbContextOptionsBuilder<WorkshopDb>().UseSqlite().Options);
        foreach (var db in new[] { pg, sqlite })
        {
            var sql = db.Database.GenerateCreateScript();
            Assert.Contains("CREATE TABLE \"WorkshopRevisions\"", sql);
            Assert.Contains("PRIMARY KEY", sql);
            Assert.Contains("CREATE UNIQUE INDEX \"IX_WorkshopRevisions_RequestId\"", sql);
            Assert.Contains("\"RequestId\"", sql);
            Assert.Contains("\"Snapshot\"", sql);
            Assert.DoesNotContain("AUTOINCREMENT", sql);
            Assert.DoesNotContain("IDENTITY", sql);
        }
        Assert.Contains("timestamp with time zone", pg.Database.GenerateCreateScript());
    }

    [Fact]
    public async Task TransferRollsBackWhenSnapshotHashDiffers()
    {
        var source = await TransferSource();
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var target = new WorkshopDb(new DbContextOptionsBuilder<WorkshopDb>().UseSqlite(connection).Options);
        await target.Database.EnsureCreatedAsync();
        await target.Database.ExecuteSqlRawAsync("""
            CREATE TRIGGER change_hash AFTER INSERT ON WorkshopRevisions BEGIN
                UPDATE WorkshopRevisions SET Snapshot = Snapshot || ' ' WHERE Revision = NEW.Revision;
            END
            """);
        await Assert.ThrowsAsync<InvalidDataException>(() => StoreTransfer.Copy(source, target, TextWriter.Null));
        Assert.Equal(0, await target.Database.SqlQueryRaw<int>("SELECT COUNT(*) AS Value FROM WorkshopRevisions").SingleAsync());
    }

    [Fact]
    public async Task TransferDoesNotCreateMissingSource()
    {
        var missing = Path.Combine(directory.FullName, "mungs.db-missing");
        await using var target = new WorkshopDb(new DbContextOptionsBuilder<WorkshopDb>().UseSqlite("Data Source=:memory:").Options);
        await Assert.ThrowsAsync<SqliteException>(() => StoreTransfer.Copy(missing, target, TextWriter.Null));
        Assert.False(File.Exists(missing));
    }

    private sealed class PostgresFactAttribute : FactAttribute
    {
        public PostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("MUNGS_TEST_POSTGRES")))
                Skip = "MUNGS_TEST_POSTGRES 미설정 · 로컬 PostgreSQL 통합 테스트 생략";
        }
    }

    [PostgresFact]
    public async Task LocalPostgresTransferAndConcurrency()
    {
        var settings = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("MUNGS_TEST_POSTGRES"))
        {
            Pooling = false
        };
        if (settings.Host is not ("127.0.0.1" or "::1" or "localhost") || string.IsNullOrWhiteSpace(settings.Database))
            throw new InvalidOperationException("로컬 전용 테스트 DB를 지정하세요.");
        var schema = "mungs_test_" + Guid.NewGuid().ToString("N");
        await using var connection = new NpgsqlConnection(settings.ConnectionString);
        await connection.OpenAsync();
        async Task Execute(string sql)
        {
            await using var command = new NpgsqlCommand(sql, connection);
            await command.ExecuteNonQueryAsync();
        }
        await Execute($"CREATE SCHEMA {schema}");
        try
        {
            settings.SearchPath = schema;
            var options = new DbContextOptionsBuilder<WorkshopDb>().UseNpgsql(settings.ConnectionString).Options;
            await using var target = new WorkshopDb(options);
            var source = await TransferSource();
            var result = await StoreTransfer.Copy(source, target, TextWriter.Null);
            Assert.Equal(3, result.Revisions);
            Assert.Equal(2, result.Audits);
            await Assert.ThrowsAsync<InvalidDataException>(() => StoreTransfer.Copy(source, target, TextWriter.Null));
            await CheckTransferredStore(options);
        }
        finally
        {
            await Execute($"DROP TABLE IF EXISTS {schema}.\"WorkshopRevisions\"");
            await Execute($"DROP SCHEMA {schema}");
        }
    }
}
