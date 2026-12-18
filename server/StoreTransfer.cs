using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Mungs;

public record TransferSummary(int Revisions, int Audits, int LatestRevision, string SnapshotSha256);

public static class StoreTransfer
{
    public static async Task<bool> TryCommand(string[] args)
    {
        if (args.Length == 0 || args[0] != "--migrate-to-postgres") return false;
        try
        {
            if (args.Length != 2)
                throw new InvalidDataException("사용법: --migrate-to-postgres <원본 SQLite 파일>");
            var postgres = Environment.GetEnvironmentVariable("ConnectionStrings__Postgres");
            if (string.IsNullOrWhiteSpace(postgres))
                throw new InvalidDataException("대상 ConnectionStrings__Postgres 설정이 필요합니다.");
            var connection = new NpgsqlConnectionStringBuilder(postgres);
            if (string.IsNullOrWhiteSpace(connection.Host) || string.IsNullOrWhiteSpace(connection.Database))
                throw new InvalidDataException("대상 호스트와 데이터베이스를 명시해 주세요.");
            var options = new DbContextOptionsBuilder<WorkshopDb>().UseNpgsql(postgres).Options;
            await using var target = new WorkshopDb(options);
            await Copy(args[1], target, Console.Out);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex is InvalidDataException ? ex.Message :
                "이관 실패. 원본 무결성과 대상 DB 연결, 권한 및 스키마를 확인하세요.");
            Environment.ExitCode = 1;
        }
        return true;
    }

    public static async Task<TransferSummary> Copy(string sourceFile, WorkshopDb target, TextWriter output)
    {
        var sqlite = new SqliteConnectionStringBuilder
        {
            DataSource = Path.GetFullPath(sourceFile), Mode = SqliteOpenMode.ReadOnly, Pooling = false
        };
        await using var connection = new SqliteConnection(sqlite.ConnectionString);
        await connection.OpenAsync();
        // 읽기 전용 원본에서 쓰기 잠금을 요청하지 않고 같은 시점의 모든 리비전을 읽는다.
        await using var read = connection.BeginTransaction(deferred: true);
        await using var source = new WorkshopDb(new DbContextOptionsBuilder<WorkshopDb>().UseSqlite(connection).Options);
        await source.Database.UseTransactionAsync(read);
        var before = await Inspect(source);
        await using var write = await target.Database.BeginTransactionAsync();
        await PrepareEmptyTarget(target);

        // JSON 재직렬화 없이 보존한다. 전체 이력을 메모리에 올리지 않는다.
        await foreach (var row in source.WorkshopRevisions.AsNoTracking().OrderBy(r => r.Revision).AsAsyncEnumerable())
        {
            target.WorkshopRevisions.Add(row);
            await target.SaveChangesAsync();
            target.ChangeTracker.Clear();
        }
        var after = await Inspect(target);
        void Report(string title, TransferSummary data) => output.WriteLine(
            $"{title} · 리비전 수 {data.Revisions} · 감사 수 {data.Audits} · 최신 리비전 {data.LatestRevision} · SHA-256 {data.SnapshotSha256}");
        Report("원본", before);
        Report("대상", after);
        if (before != after) throw new InvalidDataException("원본과 대상의 검증 결과가 달라 이관을 취소했습니다.");
        await write.CommitAsync();
        output.WriteLine("이관 검증 및 커밋 완료");
        return after;
    }

    private static async Task PrepareEmptyTarget(WorkshopDb target)
    {
        // 이미 준비된 DB만 열고 현재 스키마 안에서만 DDL과 복사를 함께 커밋한다.
        var tables = target.Database.IsNpgsql()
            ? await target.Database.SqlQueryRaw<string>("""
                SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = current_schema()
                """).ToListAsync()
            : await target.Database.SqlQueryRaw<string>("""
                SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
                """).ToListAsync();
        if (tables.Count == 0)
            await target.Database.ExecuteSqlRawAsync(target.Database.GenerateCreateScript());
        else if (tables.Count != 1 || tables[0] != "WorkshopRevisions")
            throw new InvalidDataException("다른 테이블이 있습니다. 비어 있는 전용 스키마가 필요합니다.");
        if (target.Database.IsNpgsql())
            await target.Database.ExecuteSqlRawAsync("LOCK TABLE \"WorkshopRevisions\" IN ACCESS EXCLUSIVE MODE");
        if (await target.WorkshopRevisions.AnyAsync())
            throw new InvalidDataException("대상에 데이터가 있어 이관을 거부했습니다.");
    }

    private static async Task<TransferSummary> Inspect(WorkshopDb db)
    {
        var rows = db.WorkshopRevisions.AsNoTracking();
        var latest = await rows.OrderByDescending(r => r.Revision)
            .Select(r => new { r.Revision, r.Snapshot }).FirstOrDefaultAsync();
        if (latest == null || JsonSerializer.Deserialize<Workshop>(latest.Snapshot, JsonSerializerOptions.Web) == null)
            throw new InvalidDataException("유효한 최신 스냅샷이 없습니다.");
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(latest.Snapshot)));
        return new(await rows.CountAsync(), await rows.CountAsync(r => r.RequestId != null), latest.Revision, hash);
    }
}
