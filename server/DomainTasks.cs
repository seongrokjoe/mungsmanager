using System.Globalization;
using System.Text.Json;

namespace Mungs;

public static partial class Domain
{
    private record TaskInput(string Title, string Id = "", string Detail = "", string? Assignee = null,
        string? DueDate = null, string? BookingId = null, string? BatchId = null, string? PurchaseId = null);

    public static bool StaffTask(WorkTask task) => task.Assignee is null or "staff";

    public static Workshop ChangeTask(Workshop w, string path, JsonElement body, string actor, string role, DateTimeOffset now)
    {
        var staff = role == "staff";
        static void Permit(bool allowed)
        {
            if (!allowed) throw new UnauthorizedAccessException("이 업무를 변경할 권한이 없어요.");
        }

        if (path == "tasks")
        {
            if (!body.TryGetProperty("task", out var json) || json.Deserialize<TaskInput>(Input) is not { } input)
                throw new ArgumentException("업무 정보를 입력해 주세요.");
            var old = Previous(w.Tasks, input.Id, t => t.Id);
            if (old != null)
            {
                Permit(!staff || (StaffTask(old) && old.CreatedBy == actor));
                Require(old.Source == "manual" && old.Status == "open", "진행 중인 수동 업무만 수정할 수 있어요.");
            }
            Require(input.Assignee is null or "owner" or "staff", "담당자를 확인해 주세요.");
            if (input.DueDate != null) Date(input.DueDate);
            Require(input.BookingId == null || w.Bookings.Any(b => b.Id == input.BookingId), "예약을 확인해 주세요.");
            Require(input.BatchId == null || w.Batches.Any(b => b.Id == input.BatchId), "생산 일정을 확인해 주세요.");
            Require(input.PurchaseId == null || w.Purchases.Any(p => p.Id == input.PurchaseId), "구매 요청을 확인해 주세요.");
            var saved = new WorkTask(Id(input.Id), Text(input.Title, "업무 제목"), Text(input.Detail, "업무 상세", 2000, true),
                input.Assignee, input.DueDate, "open", old?.CreatedBy ?? actor,
                BookingId: input.BookingId, BatchId: input.BatchId, PurchaseId: input.PurchaseId);
            return w with { Tasks = Put(w.Tasks, old, saved) };
        }

        var parts = path.Split('/');
        if (parts is not ["tasks", _, "complete" or "reopen" or "cancel"])
            throw new ArgumentException("지원하지 않는 업무 처리입니다.");
        var task = Previous(w.Tasks, parts[1], t => t.Id) ?? throw new ArgumentException("업무를 선택해 주세요.");
        Permit(!staff || (StaffTask(task) && (parts[2] == "complete" ||
            (parts[2] == "reopen" && task.CompletedBy == actor))));
        var changed = (parts[2], task.Status) switch
        {
            ("complete", "open") => task with
            {
                Status = "done", CompletedBy = actor,
                CompletedAt = now.ToOffset(TimeSpan.FromHours(9)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture)
            },
            ("reopen", "done" or "cancelled") => task with { Status = "open", CompletedBy = null, CompletedAt = null },
            ("cancel", "open") => task with { Status = "cancelled" },
            _ => throw new ArgumentException("현재 상태에서는 처리할 수 없는 업무예요.")
        };
        return w with { Tasks = Put(w.Tasks, task, changed) };
    }

    private static string DayKey(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    // 완료·취소한 업무의 키도 유지하여 다음 주기나 재시작 시 중복 생성을 막는다.
    public static Workshop GenerateTasks(Workshop w, DateOnly day)
    {
        var known = w.Tasks.Where(t => t.Source == "auto").Select(t => (t.RuleKey, t.TargetId)).ToHashSet();
        var today = DayKey(day);
        var tomorrow = DayKey(day.AddDays(1));
        var through = DayKey(day.AddDays(3));
        List<WorkTask> added = [];

        void Add(string rule, string target, string title, string detail, string assignee, string due,
            string? purchaseId = null, string? lotId = null)
        {
            if (known.Add((rule, target)))
                added.Add(new(Id(""), title, detail, assignee, due, "open", "시스템",
                    PurchaseId: purchaseId, LotId: lotId, Source: "auto", RuleKey: rule, TargetId: target));
        }

        if (w.Bookings.Any(b => b.Date == tomorrow && b.Status == "planned") ||
            w.Batches.Any(b => b.Date == tomorrow && b.Status == "planned") ||
            w.ProductionRuns.Any(r => r.StartDate == tomorrow && r.Status == "planned"))
            Add("prep", tomorrow, "내일 준비 확인", $"{tomorrow} 수업과 생산에 필요한 재료와 도구를 확인해 주세요.", "staff", today);

        foreach (var p in w.Purchases.Where(p => p.Status == Purchasing.Pending))
            Add("purchase", p.Id, "구매 승인 확인", $"{p.From} ~ {p.To} 구매 요청을 확인해 주세요.", "owner", today, purchaseId: p.Id);

        var names = w.Ingredients.ToDictionary(i => i.Id, i => i.Name);
        foreach (var lot in Expiring(w, day).Where(l => string.CompareOrdinal(l.ExpiresAt, through) <= 0))
            Add("expiry", lot.Id, "사용 또는 폐기 확인", $"{names[lot.IngredientId]} · 소비기한 {lot.ExpiresAt}",
                "staff", lot.ExpiresAt!, lotId: lot.Id);

        return added.Count == 0 ? w : w with { Tasks = [..w.Tasks, ..added] };
    }
}
