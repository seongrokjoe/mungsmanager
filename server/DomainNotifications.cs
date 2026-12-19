using System.Globalization;

namespace Mungs;

public record NotificationRule(bool Enabled, string Time, string[] Roles);
public record StockRule(bool Enabled, string Time, string[] Roles, int Days) : NotificationRule(Enabled, Time, Roles);
public record PrepRule(bool Enabled, string Time, string[] Roles, int DaysBefore) : NotificationRule(Enabled, Time, Roles);
public record NotificationSettings(NotificationRule ClassCheck, StockRule StockForecast, PrepRule ProductionPrep)
{
    public static NotificationSettings Defaults => new(new(true, "22:00", ["owner"]),
        new(true, "08:00", ["owner", "staff"], 5), new(true, "08:00", ["owner"], 3));

    internal void Validate()
    {
        foreach (var rule in new[] { ClassCheck, StockForecast, ProductionPrep })
        {
            if (!TimeOnly.TryParseExact(rule.Time, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
                throw new ArgumentException("알림 시각은 HH:mm 형식으로 입력해 주세요.");
            if (rule.Roles.Length == 0 || rule.Roles.Any(r => r is not ("owner" or "staff" or "admin"))
                || rule.Roles.Distinct().Count() != rule.Roles.Length)
                throw new ArgumentException("알림을 받을 역할을 중복 없이 한 개 이상 선택해 주세요.");
        }
        if (StockForecast.Days is < 1 or > 14 || ProductionPrep.DaysBefore is < 1 or > 14)
            throw new ArgumentException("예측 기간과 생산 준비일은 1~14일로 입력해 주세요.");
    }
}

public record PushMessage(string Id, string Title, string Body, string Screen, string? RelatedId);
internal record Notice(string Kind, PushMessage Message, DateTimeOffset CreatedAt, string[] Roles, string[] ReadBy);
internal record StockWatch(string Day, int Days, string[] Short, string[] Sent, string[] Pending,
    DateTimeOffset? Since, bool MorningChecked = false);

public static partial class Domain
{
    internal static (List<Notice> Added, StockWatch? Watch) Notifications(Workshop w, DateTimeOffset now,
        NotificationSettings settings, IEnumerable<Notice> existing, StockWatch? watch)
    {
        var day = DateOnly.FromDateTime(now.DateTime);
        var today = DayKey(day);
        var time = now.ToString("HH:mm", CultureInfo.InvariantCulture);
        var sent = existing.Where(n => n.CreatedAt.Date == now.Date)
            .Select(n => (n.Kind, n.Message.RelatedId)).ToHashSet();
        List<Notice> added = [];
        // 정오 마감은 아침 알림의 보충에만 적용한다. 직접 정한 오후 시각에도 정시 발송할 수 있다.
        bool Due(NotificationRule rule, string cutoff) => rule.Enabled && (time == rule.Time ||
            string.CompareOrdinal(time, rule.Time) > 0 && string.CompareOrdinal(time, cutoff) <= 0);
        void Add(string kind, NotificationRule rule, string title, string body, string screen, string? target = null)
        {
            if (rule.Roles.Contains("staff"))
            {
                // 사용자가 입력한 생산명이나 재료명 등에 금액이 섞여 있어도 노출하지 않는다.
                const string amount = @"₩\s*[0-9][0-9,.]*|[0-9][0-9,.]*\s*원";
                title = System.Text.RegularExpressions.Regex.Replace(title, amount, "***");
                body = System.Text.RegularExpressions.Regex.Replace(body, amount, "***");
            }
            var message = new PushMessage(Guid.NewGuid().ToString("N"), title, body, screen, target);
            added.Add(new(kind, message, now, rule.Roles, []));
        }

        var check = settings.ClassCheck;
        if (Due(check, "23:59") && !sent.Contains(("classCheck", null)))
        {
            var classes = w.Bookings.Where(b => b.Date == today && b.Status == "planned").OrderBy(b => b.Time).ToList();
            if (classes.Count > 0)
            {
                var dogs = w.Dogs.ToDictionary(d => d.Id, d => d.Name);
                Add("classCheck", check, $"오늘 수업 완료 확인 · 미완료 {classes.Count}건",
                    string.Join(", ", classes.Take(5).Select(b => $"{b.Time} {dogs[b.DogId]}")), "bookings");
            }
        }

        var names = w.Ingredients.ToDictionary(i => i.Id, i => i.Name);
        string Names(IEnumerable<string> ids) => string.Join(", ", ids.Take(5).Select(id => names[id]));
        var prep = settings.ProductionPrep;
        if (Due(prep, "11:59"))
        {
            var start = day.AddDays(prep.DaysBefore);
            var kitchen = new Kitchen(w);
            foreach (var run in w.ProductionRuns.Where(r => r.Status == "planned" && r.StartDate == DayKey(start)))
            {
                if (sent.Contains(("productionPrep", run.Id))) continue;
                var missing = RunNeeds(w, day, run.Id, start, kitchen.Weigh(run))
                    .Where(n => n.Shortage > 0).Select(n => n.IngredientId).ToArray();
                Add("productionPrep", prep, missing.Length == 0 ? "생산 준비 확인 · 재료 충분" :
                    $"생산 준비 확인 · 부족 {missing.Length}종", $"{run.StartDate} {run.Name} {Names(missing)}".Trim(),
                    "production", run.Id);
            }
        }

        var stock = settings.StockForecast;
        if (!stock.Enabled) return (added, watch);
        var needs = Calculate(w, today, DayKey(day.AddDays(stock.Days))).Needs.ToDictionary(n => n.IngredientId);
        var shortage = w.Ingredients.Where(i => i.Stock < needs[i.Id].Required).Select(i => i.Id).ToArray();
        var low = w.Ingredients.Where(i => i.Stock >= needs[i.Id].Required && needs[i.Id].Shortage > 0)
            .Select(i => i.Id).ToArray();
        if (watch?.Day != today)
            watch = new(today, stock.Days, shortage, [], [], null);
        else if (watch.Days != stock.Days)
            watch = watch with { Days = stock.Days, Short = shortage, Pending = [], Since = null };

        if (Due(stock, "11:59") && !watch.MorningChecked)
        {
            if (shortage.Length + low.Length > 0)
                Add("stockForecast", stock, $"재고 부족 예상 · 부족 {shortage.Length}종, 부족 예상 {low.Length}종",
                    Names(shortage.Concat(low)), "stock");
            return (added, new(today, stock.Days, shortage, watch.Sent.Union(shortage).ToArray(), [], null, true));
        }

        // 첫 변화부터 10분 동안 모은다. 도중에 해소된 부족은 제외하고 발송한 재료는 당일 재발송하지 않는다.
        var pending = watch.Pending.Intersect(shortage).Union(shortage.Except(watch.Short)).Except(watch.Sent).ToArray();
        DateTimeOffset? since = pending.Length == 0 ? null :
            watch.Pending.Intersect(pending).Any() ? watch.Since : now;
        if (since.HasValue && now - since >= TimeSpan.FromMinutes(10))
        {
            Add("stockForecast", stock, $"재고 부족 추가 · {Names(pending)}", $"추가로 부족해진 재료 {pending.Length}종을 확인해 주세요.",
                "stock", pending[0]);
            return (added, watch with { Short = shortage, Sent = watch.Sent.Union(pending).ToArray(), Pending = [], Since = null });
        }
        if (!watch.Short.SequenceEqual(shortage) || !watch.Pending.SequenceEqual(pending))
            watch = watch with { Short = shortage, Pending = pending, Since = since };
        return (added, watch);
    }
}
