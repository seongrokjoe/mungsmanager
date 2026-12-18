using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Net.Http.Headers;

namespace Mungs;

internal record AudioLimit(long Bytes);

internal sealed class RecordingFiles(IConfiguration config, IWebHostEnvironment host, TimeProvider clock)
{
    private const long ChunkLimit = 10 * 1024 * 1024, FileLimit = 500 * 1024 * 1024;
    private readonly string root = Path.Combine(Path.GetFullPath(config["MUNGS_DATA_DIR"] ?? "data", host.ContentRootPath), "recordings");
    private readonly SemaphoreSlim gate = new(1);
    private DateTimeOffset Now => clock.GetUtcNow().ToOffset(TimeSpan.FromHours(9));

    private record Start(string BookingId, string ContentType);
    private record Finish(decimal? DurationSeconds);
    private record Delete(int Revision, string RequestId);
    private record Info(string Id, string BookingId, string ContentType, long Bytes, decimal? DurationSeconds,
        string Status, string Actor, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);
    private record Entry(Info Info, List<long> Sizes);

    public static void Map(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/recordings");
        group.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            if (http.Request.Headers.TryGetValue("X-Mungs-Role", out var role) &&
                role.ToString() != http.User.FindFirstValue(ClaimTypes.Role))
                return Results.Conflict(new { message = "다른 창에서 계정이 변경됐어요." });
            return await next(context);
        });
        group.MapPost("", async (RecordingFiles files, Store store, Start input, HttpContext ctx) =>
            await files.Create(store, input, ctx, false));
        group.MapPost("/upload", async (RecordingFiles files, Store store, string bookingId, HttpContext ctx) =>
            await files.Create(store, new(bookingId, ctx.Request.ContentType ?? ""), ctx, true))
            .WithMetadata(new AudioLimit(FileLimit));
        group.MapPost("/{id}/chunk", async (RecordingFiles files, string id, int seq, HttpContext ctx) =>
            await files.Chunk(id, seq, ctx)).WithMetadata(new AudioLimit(ChunkLimit));
        group.MapPost("/{id}/finish", (RecordingFiles files, string id, Finish input) =>
            files.Locked(() =>
            {
                var entry = files.Find(id);
                if (input.DurationSeconds is not >= 0 || entry.Info.Bytes == 0)
                    throw new ArgumentException("녹음 길이와 내용을 확인해 주세요.");
                if (entry.Info.Status == "recording")
                {
                    using var audio = File.Open(files.Audio(entry.Info), FileMode.Open, FileAccess.Write, FileShare.None);
                    if (audio.Length < entry.Info.Bytes) throw new InvalidDataException("녹음 내용이 누락됐습니다.");
                    audio.SetLength(entry.Info.Bytes);
                    files.Save(entry with { Info = entry.Info with
                        { Status = "done", DurationSeconds = input.DurationSeconds, UpdatedAt = files.Now } });
                }
                return Results.Ok();
            }));
        group.MapGet("", async (RecordingFiles files, Store store, string bookingId) =>
        {
            await Booking(store, bookingId, false);
            return await files.Locked(() =>
            {
                var dir = files.Folder(bookingId);
                if (!Directory.Exists(dir)) return Results.Ok(Array.Empty<Info>());
                var list = Directory.EnumerateFiles(dir, "*.json")
                    .Select(path => files.Load(bookingId, Path.GetFileNameWithoutExtension(path)).Info)
                    .OrderByDescending(i => i.CreatedAt).ToArray();
                return Results.Ok(list);
            });
        });
        group.MapGet("/{id}/file", (RecordingFiles files, string id) => files.Locked(() =>
        {
            var info = files.Find(id).Info;
            if (info.Status != "done") throw new ArgumentException("녹음을 먼저 종료해 주세요.");
            var stream = File.Open(files.Audio(info), FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
            return Results.File(stream, Format(info.ContentType).ContentType, enableRangeProcessing: true);
        }));
        group.MapPost("/{id}/delete", async (RecordingFiles files, string id, Delete input, Store store) =>
        {
            if (input.Revision < 1 || string.IsNullOrWhiteSpace(input.RequestId) || input.RequestId.Length > 128)
                throw new ArgumentException("버전과 요청 번호가 필요합니다.");
            if ((await store.Read()).Revision != input.Revision)
                return Results.Conflict(new { message = "최신 내용을 확인한 뒤 다시 시도해 주세요." });
            return await files.Locked(() =>
            {
                var info = files.Find(id).Info;
                File.Delete(files.Audio(info));
                File.Delete(files.Meta(info.BookingId, id));
                return Results.Ok();
            });
        }).RequireAuthorization(p => p.RequireRole("owner", "admin"));
    }

    private async Task<IResult> Locked(Func<IResult> action)
    {
        await gate.WaitAsync();
        try { return action(); }
        finally { gate.Release(); }
    }

    private static async Task Booking(Store store, string id, bool writing)
    {
        CheckBookingId(id);
        var booking = (await store.Read()).Workshop.Bookings.SingleOrDefault(b => b.Id == id);
        if (booking == null || (writing && booking.Status == "cancelled"))
            throw new ArgumentException("녹음할 예약을 확인해 주세요.");
    }

    private static void CheckBookingId(string id)
    {
        if (id == null || !Regex.IsMatch(id, @"\A[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}\z"))
            throw new ArgumentException("예약 ID를 확인해 주세요.");
    }

    private static void CheckId(string id)
    {
        if (!Guid.TryParseExact(id, "N", out _) || id.Length != 32)
            throw new ArgumentException("녹음 ID를 확인해 주세요.");
    }

    private static (string Extension, string ContentType) Format(string type)
    {
        if (string.IsNullOrWhiteSpace(type) || type.Length > 200 || type.Any(char.IsControl) ||
            !MediaTypeHeaderValue.TryParse(type, out var parsed))
            throw new ArgumentException("오디오 형식을 확인해 주세요.");
        return parsed.MediaType.Value?.ToLowerInvariant() switch
        {
            "audio/webm" => ("webm", type),
            "audio/ogg" => ("ogg", type),
            "audio/mp4" or "audio/x-m4a" or "audio/m4a" or "audio/aac" => ("mp4", "audio/mp4"),
            "audio/mpeg" or "audio/mp3" => ("mp3", "audio/mpeg"),
            "audio/wav" or "audio/x-wav" or "audio/wave" or "audio/vnd.wave" => ("wav", "audio/wav"),
            _ => throw new ArgumentException("지원하지 않는 오디오 형식입니다.")
        };
    }

    private static string Safe(string path)
    {
        if ((Directory.Exists(path) || File.Exists(path)) && File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint))
            throw new ArgumentException("녹음 저장 경로를 확인해 주세요.");
        return path;
    }

    private string Folder(string booking)
    {
        CheckBookingId(booking);
        return Safe(Path.Combine(Safe(root), booking));
    }

    private string Meta(string booking, string id)
    {
        CheckId(id);
        return Safe(Path.Combine(Folder(booking), id + ".json"));
    }

    private string Audio(Info info)
    {
        CheckId(info.Id);
        return Safe(Path.Combine(Folder(info.BookingId), info.Id + "." + Format(info.ContentType).Extension));
    }

    private Entry Load(string booking, string id)
    {
        var entry = JsonSerializer.Deserialize<Entry>(File.ReadAllBytes(Meta(booking, id)), JsonSerializerOptions.Web);
        if (entry == null || entry.Info.Id != id || entry.Info.BookingId != booking)
            throw new InvalidDataException("녹음 정보가 올바르지 않습니다.");
        return entry;
    }

    private Entry Find(string id)
    {
        CheckId(id);
        if (Directory.Exists(Safe(root)))
            foreach (var folder in Directory.EnumerateDirectories(root))
            {
                var booking = Path.GetFileName(folder);
                if (File.Exists(Meta(booking, id))) return Load(booking, id);
            }
        throw new ArgumentException("녹음을 찾을 수 없어요.");
    }

    private void Save(Entry entry)
    {
        var path = Meta(entry.Info.BookingId, entry.Info.Id);
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllBytes(temp, JsonSerializer.SerializeToUtf8Bytes(entry, JsonSerializerOptions.Web));
            File.Move(temp, path, true);
        }
        finally { File.Delete(temp); }
    }

    private static BadHttpRequestException TooLarge() => new("녹음 크기 한도를 초과했습니다.", 413);

    private static async Task Copy(HttpContext ctx, Stream output, long limit)
    {
        if (ctx.Request.ContentLength > limit) throw TooLarge();
        byte[] buffer = new byte[65536];
        long length = 0;
        int read;
        while ((read = await ctx.Request.Body.ReadAsync(buffer, ctx.RequestAborted)) > 0)
        {
            length += read;
            if (length > limit) throw TooLarge();
            await output.WriteAsync(buffer.AsMemory(0, read), ctx.RequestAborted);
        }
        if (length == 0) throw new ArgumentException("녹음 내용이 비어 있어요.");
    }

    private async Task<IResult> Create(Store store, Start input, HttpContext ctx, bool upload)
    {
        await Booking(store, input.BookingId, true);
        var format = Format(input.ContentType);
        Directory.CreateDirectory(Folder(input.BookingId));
        var id = Guid.NewGuid().ToString("N");
        var now = Now;
        var info = new Info(id, input.BookingId, format.ContentType, 0, null, upload ? "done" : "recording",
            ctx.User.Identity!.Name!, now, now);
        var path = Audio(info);
        try
        {
            await using (var stream = File.Open(path, FileMode.CreateNew, FileAccess.Write))
            {
                if (upload) await Copy(ctx, stream, FileLimit);
                info = info with { Bytes = stream.Length, UpdatedAt = Now };
            }
            Save(new(info, []));
            return Results.Ok(new { id });
        }
        catch
        {
            File.Delete(path);
            throw;
        }
    }

    private async Task<IResult> Chunk(string id, int seq, HttpContext ctx)
    {
        CheckId(id);
        var type = Format(ctx.Request.ContentType ?? "").Extension;
        using var bytes = new MemoryStream();
        await Copy(ctx, bytes, ChunkLimit);
        return await Locked(() =>
        {
            var entry = Find(id);
            var info = entry.Info;
            if (Format(info.ContentType).Extension != type) throw new ArgumentException("시작할 때의 오디오 형식을 사용해 주세요.");
            if (seq >= 0 && seq < entry.Sizes.Count && entry.Sizes[seq] == bytes.Length) return Results.Ok();
            if (seq != entry.Sizes.Count || info.Status != "recording")
                return Results.Conflict(new { message = "녹음 상태와 조각 순서를 확인해 주세요." });
            if (info.Bytes + bytes.Length > FileLimit) throw TooLarge();
            using var stream = File.Open(Audio(info), FileMode.Open, FileAccess.Write, FileShare.None);
            if (stream.Length < info.Bytes) throw new InvalidDataException("녹음 내용이 누락됐습니다.");
            // 저장 중 종료된 경우 메타데이터가 확정한 마지막 위치부터 다시 쓴다.
            stream.SetLength(info.Bytes);
            stream.Position = info.Bytes;
            bytes.WriteTo(stream);
            stream.Flush(true);
            entry.Sizes.Add(bytes.Length);
            Save(entry with { Info = info with { Bytes = stream.Length, UpdatedAt = Now } });
            return Results.Ok();
        });
    }
}
