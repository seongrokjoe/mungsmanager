using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Mungs;

public static class StoreSetup
{
    public static void AddStore(WebApplicationBuilder builder)
    {
        builder.Services.AddDbContext<WorkshopDb>((services, options) =>
        {
            var config = services.GetRequiredService<IConfiguration>();
            var postgres = config.GetConnectionString("Postgres");
            if (!string.IsNullOrWhiteSpace(postgres))
            {
                options.UseNpgsql(postgres);
                return;
            }

            var directory = Path.GetFullPath(config["MUNGS_DATA_DIR"] ?? "data",
                services.GetRequiredService<IWebHostEnvironment>().ContentRootPath);
            Directory.CreateDirectory(directory);
            var sqlite = new SqliteConnectionStringBuilder
            {
                DataSource = Path.Combine(directory, "mungs.db"),
                DefaultTimeout = 5
            };
            options.UseSqlite(sqlite.ToString());
        });
        builder.Services.AddScoped<Store>();
    }

    public static void InitStore(WebApplication app, Workshop seed)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<WorkshopDb>();
        // PostgreSQL 데이터베이스 자체는 미리 준비한다. 오타로 새 DB를 만들지 않는다.
        if (db.Database.IsNpgsql()) db.Database.OpenConnection();
        db.Database.EnsureCreated();
        if (db.WorkshopRevisions.Any()) return;

        db.WorkshopRevisions.Add(new WorkshopRevision
        {
            Revision = 1, At = DateTime.UtcNow, Actor = "시스템", Action = "seed",
            Snapshot = JsonSerializer.Serialize(seed, JsonSerializerOptions.Web)
        });
        db.SaveChanges();
    }
}

// The previous row is the before-image. The new row is both the after-image and
// the command receipt. No independent audit or stock write can fail in isolation.
internal sealed class WorkshopRevision
{
    public int Revision { get; init; }
    public string? RequestId { get; init; }
    public string? Payload { get; init; }
    public required DateTime At { get; init; }
    public required string Actor { get; init; }
    public required string Action { get; init; }
    public required string Snapshot { get; init; }
}

public sealed class WorkshopDb(DbContextOptions<WorkshopDb> options) : DbContext(options)
{
    internal DbSet<WorkshopRevision> WorkshopRevisions => Set<WorkshopRevision>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var revision = modelBuilder.Entity<WorkshopRevision>();
        revision.HasKey(row => row.Revision);
        revision.Property(row => row.Revision).ValueGeneratedNever();
        revision.Property(row => row.RequestId).HasMaxLength(128);
        revision.HasIndex(row => row.RequestId).IsUnique();
        revision.Property(row => row.At).HasConversion(
            value => value, value => DateTime.SpecifyKind(value, DateTimeKind.Utc));
    }
}

public sealed class Store(WorkshopDb db)
{
    private const string Stale = "다른 기기에서 먼저 변경했습니다. 최신 내용을 확인한 뒤 다시 시도해 주세요.";

    public async Task<(int Revision, Workshop Workshop)> Read(CancellationToken cancellationToken = default)
    {
        var latest = await db.WorkshopRevisions.OrderByDescending(row => row.Revision)
            .Select(row => new { row.Revision, row.Snapshot }).FirstAsync(cancellationToken);
        var workshop = JsonSerializer.Deserialize<Workshop>(latest.Snapshot, JsonSerializerOptions.Web)
            ?? throw new InvalidDataException("저장된 공방 데이터를 읽을 수 없습니다.");
        if (workshop.MockOrderMonth == null)
        {
            var created = await db.WorkshopRevisions.OrderBy(row => row.Revision).Select(row => row.At).FirstAsync(cancellationToken);
            workshop = Domain.InitializeProduction(workshop, DateOnly.FromDateTime(created.AddHours(9)));
        }
        return (latest.Revision, Domain.InitializeCatalog(workshop));
    }

    public async Task<int> Change(int revision, string requestId, string actor, string action,
        JsonElement payload, Func<Workshop, Workshop> apply)
    {
        if (string.IsNullOrWhiteSpace(requestId) || requestId.Length > 128 || requestId.Contains('\0'))
            throw new ArgumentException("요청 식별자는 널 문자 없이 1~128자로 입력해 주세요.");

        async Task<int?> FindReceipt()
        {
            var row = await db.WorkshopRevisions.Where(entry => entry.RequestId == requestId)
                .Select(entry => new { entry.Revision, entry.Actor, entry.Action, entry.Payload })
                .SingleOrDefaultAsync();
            if (row is null) return null;
            if (row.Actor != actor || row.Action != action || row.Revision - 1 != revision ||
                !JsonElement.DeepEquals(JsonSerializer.Deserialize<JsonElement>(row.Payload!), payload))
                throw new InvalidOperationException("다른 요청에 이미 사용된 식별자입니다.");
            return row.Revision;
        }

        var current = await Read();
        // Check the receipt before rejecting a stale revision, including after a restart.
        if (await FindReceipt() is int replay) return replay;
        if (current.Revision != revision) throw new InvalidOperationException(Stale);

        var next = apply(current.Workshop);
        db.WorkshopRevisions.Add(new WorkshopRevision
        {
            Revision = checked(revision + 1), RequestId = requestId, Payload = payload.GetRawText(),
            At = DateTime.UtcNow, Actor = actor, Action = action,
            Snapshot = JsonSerializer.Serialize(next, JsonSerializerOptions.Web)
        });
        try
        {
            // The primary key serializes writers even across server processes.
            await db.SaveChangesAsync();
            return revision + 1;
        }
        catch (DbUpdateException ex) when (ex.InnerException is
            SqliteException { SqliteExtendedErrorCode: 1555 or 2067 } or
            PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            db.ChangeTracker.Clear();
            return await FindReceipt() ?? throw new InvalidOperationException(Stale);
        }
    }

    public async Task<object> Audit() =>
        await db.WorkshopRevisions.Where(row => row.RequestId != null)
            .OrderByDescending(row => row.Revision).Take(100)
            .Select(row => new { row.At, row.Actor, row.Action, row.Revision }).ToListAsync();
}
