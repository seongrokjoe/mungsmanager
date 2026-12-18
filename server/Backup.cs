using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace Mungs;

public static class BackupSetup
{
    public static void AddBackup(WebApplicationBuilder builder) =>
        builder.Services.AddHostedService<BackupWorker>();

    public static bool TryCommand(string[] args)
    {
        if (args.Length == 0 || args[0] is not ("--backup" or "--restore")) return false;
        try
        {
            if (args.Length != 3)
                throw new ArgumentException("사용법: --backup <데이터 폴더> <새 백업 폴더> 또는 --restore <백업 폴더> <새 데이터 폴더>");
            if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ConnectionStrings__Postgres")))
                throw new NotSupportedException("PostgreSQL 백업과 복구는 지원하지 않습니다.");
            if (args[0] == "--backup") Create(args[1], args[2]);
            else Restore(args[1], args[2]);
            Console.WriteLine("검증 완료 · " + Path.GetFullPath(args[2]));
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("처리하지 못했습니다. " + ex.Message);
            Environment.ExitCode = 1;
        }
        return true;
    }

    private const string Database = "mungs.db", Journal = "automation.json", Manifest = "manifest.json";
    private record Receipt(int Revision, string DatabaseHash, string JournalHash);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        RespectNullableAnnotations = true, RespectRequiredConstructorParameters = true
    };

    // Stage beside the target. Directory.Move cannot replace an existing destination.
    private static string Stage(string target)
    {
        var path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(target));
        if (Path.Exists(path)) throw new IOException("이미 있는 경로입니다. 새 폴더 이름을 지정해 주세요.");
        return Directory.CreateDirectory(path + ".partial-" + Guid.NewGuid().ToString("N")).FullName;
    }

    private static SqliteConnection Connection(string directory, SqliteOpenMode mode) =>
        new(new SqliteConnectionStringBuilder
        {
            DataSource = Path.Combine(directory, Database),
            Mode = mode, Pooling = false, DefaultTimeout = 5
        }.ToString());

    public static void Create(string source, string target) => Create(source, target, CancellationToken.None, () => true);

    internal static void Create(string source, string target, CancellationToken token, Func<bool> active)
    {
        using var input = Connection(source, SqliteOpenMode.ReadOnly);
        input.Open();
        var stage = Stage(target);
        // Read the journal first so a summary can lag the snapshot but never refer to a future revision.
        var journal = Path.Combine(source, Journal);
        var copy = Path.Combine(stage, Journal);
        try
        {
            using var reader = File.Open(journal, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var writer = File.Open(copy, FileMode.CreateNew, FileAccess.Write);
            reader.CopyTo(writer);
        }
        catch (FileNotFoundException)
        {
            // No automation has run or changed state in a fresh workshop.
            File.WriteAllBytes(copy, JsonSerializer.SerializeToUtf8Bytes(new JournalState(false, [], []), Json));
        }
        using (var output = Connection(stage, SqliteOpenMode.ReadWriteCreate))
        {
            output.Open();
            input.BackupDatabase(output);
            using var command = output.CreateCommand();
            command.CommandText = "PRAGMA journal_mode=DELETE";
            command.ExecuteNonQuery();
        }
        var receipt = Inspect(stage);
        File.WriteAllBytes(Path.Combine(stage, Manifest), JsonSerializer.SerializeToUtf8Bytes(receipt, Json));
        token.ThrowIfCancellationRequested();
        if (!active()) throw new OperationCanceledException("자동화 상태가 변경되어 백업을 중단했습니다.");
        Directory.Move(stage, Path.GetFullPath(target));
    }

    public static void Restore(string source, string target)
    {
        var expected = ReadReceipt(source);
        var stage = Stage(target);
        foreach (var name in new[] { Database, Journal })
            File.Copy(Path.Combine(source, name), Path.Combine(stage, name));
        if (Inspect(stage) != expected) throw new InvalidDataException("백업의 검증 정보와 복사본이 일치하지 않습니다.");
        Directory.Move(stage, Path.GetFullPath(target));
    }

    private static Receipt ReadReceipt(string folder) =>
        JsonSerializer.Deserialize<Receipt>(File.ReadAllBytes(Path.Combine(folder, Manifest)), Json)
        ?? throw new InvalidDataException("백업 검증 정보가 없습니다.");

    internal static void Verify(string folder)
    {
        if (Inspect(folder) != ReadReceipt(folder)) throw new InvalidDataException("기존 백업이 손상되었습니다.");
    }

    private static Receipt Inspect(string folder)
    {
        var state = JsonSerializer.Deserialize<JournalState>(File.ReadAllBytes(Path.Combine(folder, Journal)), Json);
        if (state == null || state.Jobs.Any(j => j == null) ||
            state.Jobs.DistinctBy(j => j.Key).Count() != state.Jobs.Length)
            throw new InvalidDataException("자동화 기록이 올바르지 않습니다.");
        using var db = Connection(folder, SqliteOpenMode.ReadOnly);
        db.Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "PRAGMA integrity_check";
        if (cmd.ExecuteScalar() as string != "ok") throw new InvalidDataException("SQLite 무결성 확인에 실패했습니다.");
        cmd.CommandText = "SELECT Revision, Snapshot FROM WorkshopRevisions ORDER BY Revision DESC LIMIT 1";
        using var last = cmd.ExecuteReader();
        if (!last.Read() || JsonSerializer.Deserialize<Workshop>(last.GetString(1), Json) is null)
            throw new InvalidDataException("공방 데이터가 없습니다.");
        string Hash(string name)
        {
            using var stream = File.OpenRead(Path.Combine(folder, name));
            return Convert.ToHexString(SHA256.HashData(stream));
        }
        return new(last.GetInt32(0), Hash(Database), Hash(Journal));
    }
}

internal sealed class BackupWorker(IConfiguration config, IWebHostEnvironment host, WorkshopWorker automation,
    TimeProvider clock, ILogger<BackupWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!string.IsNullOrWhiteSpace(config.GetConnectionString("Postgres")))
        {
            log.LogWarning("PostgreSQL 모드에서는 SQLite 자동 백업을 실행하지 않습니다. DB와 automation.json을 별도로 백업하세요.");
            return;
        }
        if (!config.GetValue("Automation:BackupEnabled", true)) return;
        var directory = Path.GetFullPath(config["MUNGS_DATA_DIR"] ?? "data", host.ContentRootPath);
        var due = TimeOnly.ParseExact(config["Automation:BackupTime"] ?? "22:00", "HH:mm", CultureInfo.InvariantCulture);
        var interval = Math.Clamp(config.GetValue("Automation:PollSeconds", 15), 1, 300);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(interval));
        DateOnly? day = null;
        int attempts = 0;
        bool done = false;
        do
        {
            var local = clock.GetUtcNow().ToOffset(TimeSpan.FromHours(9)).DateTime;
            var today = DateOnly.FromDateTime(local);
            if (today != day) { day = today; attempts = 0; done = false; }
            if (done || attempts >= 3 || TimeOnly.FromDateTime(local) < due ||
                automation.ActiveGeneration is not int generation) continue;
            var target = Path.Combine(directory, "backups", today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
            try
            {
                if (Directory.Exists(target)) BackupSetup.Verify(target);
                else BackupSetup.Create(directory, target, stoppingToken, () => automation.ActiveGeneration == generation);
                done = true;
                log.LogInformation("SQLite 백업 확인 완료 · {Target}", target);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (OperationCanceledException) { log.LogWarning("관리자 제어로 자동 백업을 중단했습니다."); }
            catch (Exception ex) { log.LogError(ex, "SQLite 자동 백업 실패 · {Attempt}/3", ++attempts); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
