namespace Mungs;

public static partial class Domain
{
    public static List<Alert> Alerts(Workshop w, DateOnly day, string role,
        IEnumerable<Stockout> stockouts, IEnumerable<StockLot> expiring)
    {
        var today = DayKey(day);
        var through = DayKey(day.AddDays(3));
        List<Alert> alerts = [];

        foreach (var task in w.Tasks.Where(t => t.Status == "open" && t.DueDate != null &&
            string.CompareOrdinal(t.DueDate, today) <= 0 && (role != "staff" || StaffTask(t))))
        {
            var late = task.DueDate != today;
            alerts.Add(new("task", late ? "danger" : "warn", late ? "업무 기한 경과" : "오늘 마감",
                $"{task.Title} · {task.DueDate}", task.Id, "tasks"));
        }

        var names = w.Ingredients.ToDictionary(i => i.Id, i => i.Name);
        foreach (var s in stockouts.Where(s => s.SafetyDate != null && string.CompareOrdinal(s.SafetyDate, through) <= 0))
        {
            var shortage = s.StockoutDate != null && string.CompareOrdinal(s.StockoutDate, through) <= 0;
            alerts.Add(new("stockout", shortage ? "danger" : "warn", "안전재고 미만 예상",
                $"{names[s.IngredientId]} · {s.SafetyDate}", s.IngredientId, "stock"));
        }

        foreach (var lot in expiring)
        {
            var expired = string.CompareOrdinal(lot.ExpiresAt, today) < 0;
            alerts.Add(new("expiry", expired ? "danger" : "warn", expired ? "소비기한 경과" : "소비기한 임박",
                $"{names[lot.IngredientId]} · {lot.ExpiresAt} · {lot.Remaining:0.######}g", lot.Id, "inventory"));
        }

        if (role is "owner" or "admin")
            foreach (var p in w.Purchases.Where(p => p.Status == Purchasing.Pending))
                alerts.Add(new("purchase", "info", "구매 승인 대기", $"{p.From} ~ {p.To} · {p.Lines.Count}종", p.Id, "shopping"));

        var noted = w.Consultations.Where(c => !string.IsNullOrWhiteSpace(c.Notes)).Select(c => c.BookingId).ToHashSet();
        var dogs = w.Dogs.ToDictionary(d => d.Id, d => d.Name);
        foreach (var b in w.Bookings.Where(b => b.Date == today && b.Status == "planned" && !noted.Contains(b.Id)))
            alerts.Add(new("consultation", "info", "상담 노트 미작성", $"{b.Time} · {dogs[b.DogId]}", b.Id, "consult"));

        return alerts;
    }
}
