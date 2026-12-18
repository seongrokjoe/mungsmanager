using System.Globalization;
using System.Text.Json;

namespace Mungs;

internal record AutomationJob(string Key, string Title, string Status, DateTimeOffset At,
    string Summary, int Revision, int Attempts);
internal record PauseChange(string Actor, bool Paused, DateTimeOffset At);
internal record JournalState(bool Paused, AutomationJob[] Jobs, PauseChange[] Changes);

// Single writer per data directory. Callers serialize access and never mutate published arrays.
internal sealed class AutomationJournal
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        RespectRequiredConstructorParameters = true,
        RespectNullableAnnotations = true
    };
    private readonly string path;
    private bool unreadable;
    public JournalState State { get; private set; } = new(false, [], []);

    public AutomationJournal(string directory, DateTimeOffset now, ILogger logger)
    {
        path = Path.Combine(directory, "automation.json");
        try
        {
            Directory.CreateDirectory(directory);
            if (!File.Exists(path)) return;
            var saved = JsonSerializer.Deserialize<JournalState>(File.ReadAllBytes(path), Json);
            if (saved is null || saved.Jobs.Any(job => job is null) ||
                saved.Jobs.DistinctBy(job => job.Key).Count() != saved.Jobs.Length)
                throw new JsonException("Invalid automation journal");
            State = saved;
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            // Never overwrite an unreadable journal or silently forget an emergency stop.
            logger.LogError(ex, "Automation journal unavailable. Automation is paused.");
            unreadable = true;
            State = new(true, [new("journal", "자동화 기록", "ReviewRequired", now,
                "저장 파일을 읽을 수 없어 중지했어요. 관리자 확인이 필요해요.", 0, 0)], []);
        }
    }

    public void Record(AutomationJob job)
    {
        var previous = State.Jobs.Where(j => j.Key != job.Key).Take(61);
        Write(State with { Jobs = [job, ..previous] });
    }

    public void CloseExpired(DateOnly day, DateTimeOffset now)
    {
        // Yesterday's interrupted briefing must never be recomputed as today's.
        var today = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        bool Expired(AutomationJob job) =>
            job.Status is "Pending" or "Running" or "Verifying" or "Retry" &&
            string.CompareOrdinal(job.Key, today) < 0;
        if (!State.Jobs.Any(Expired)) return;
        var jobs = State.Jobs.Select(job => Expired(job)
            ? job with { At = now, Status = "Cancelled", Summary = "실행일이 지나 종료했어요." }
            : job);
        Write(State with { Jobs = jobs.OrderByDescending(job => job.At).ToArray() });
    }

    public void Switch(bool paused, string actor, DateTimeOffset now)
    {
        if (unreadable) throw new ArgumentException("자동화 기록을 복구한 뒤 서버를 다시 시작해 주세요.");
        var jobs = State.Jobs.Select(job =>
        {
            if (paused && job.Status is "Pending" or "Running" or "Verifying" or "Retry")
                return job with { At = now, Status = "Cancelled", Summary = "관리자가 중지했어요.", Attempts = 0 };
            if (!paused && job.Status == "Failed" &&
                job.Key.StartsWith(now.ToOffset(TimeSpan.FromHours(9)).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    StringComparison.Ordinal))
                return job with { At = now, Status = "Pending", Summary = "재실행 대기 중", Attempts = 0 };
            return job;
        });
        Write(new(paused, jobs.OrderByDescending(job => job.At).ToArray(),
            [new(actor, paused, now), ..State.Changes.Take(99)]));
    }

    private void Write(JournalState next)
    {
        try
        {
            var temp = path + ".tmp";
            using (var file = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                JsonSerializer.Serialize(file, next, Json);
                file.Flush(flushToDisk: true);
            }
            File.Move(temp, path, overwrite: true);
            State = next;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            unreadable = true;
            State = State with
            {
                Paused = true,
                Jobs = [new("journal", "자동화 기록", "ReviewRequired", DateTimeOffset.UtcNow,
                    "저장 실패로 임시 중지했어요. 저장 공간과 권한을 확인해 주세요.", 0, 0), ..State.Jobs]
            };
            throw;
        }
    }
}
