using System.Globalization;
using System.Text.Json;

namespace Mungs;

public interface ISummarizer
{
    string Summarize(Workshop workshop, Booking booking, Consultation consultation);
    string Source { get; }
}

public sealed class RuleSummarizer : ISummarizer
{
    public string Source => "rule";
    public string Summarize(Workshop w, Booking b, Consultation c)
    {
        var dog = w.Dogs.Single(d => d.Id == b.DogId);
        string Number(decimal n) => n.ToString("0.############################", CultureInfo.InvariantCulture);
        var history = w.WeightLogs.Where(l => l.DogId == dog.Id).ToList();
        var weight = c.Weight is decimal kg
            ? c.PreviousWeight is decimal previous ? $"{Number(previous)}kg → {Number(kg)}kg ({(kg > previous ? "+" : "")}{Number(kg - previous)}kg)" : history.Count > 1 ? $"{Number(history[^2].Kg)}kg → {Number(kg)}kg" : $"{Number(kg)}kg (이전 체중 기록 없음)"
            : $"{Number(dog.Weight)}kg (상담 측정 없음)";
        var recipes = b.Menus.Select(m => (Menu:m, Recipe:w.Recipes.Single(r => r.Id == m.RecipeId && r.Version == m.Version))).ToList();
        var conflicts = recipes.SelectMany(r => r.Recipe.Parts).Where(p => dog.Avoid.Contains(p.IngredientId))
            .Select(p => w.Ingredients.Single(i => i.Id == p.IngredientId).Name).Distinct();
        return string.Join("\n", new[] { $"• 체중 변화: {weight}",
            "• 메뉴와 배수: " + string.Join(", ", recipes.Select(r => $"{r.Recipe.Name} {Number(r.Menu.Scale)}배")),
            "• 주의 재료 충돌: " + (conflicts.Any() ? string.Join(", ", conflicts) : "없음"),
            "• 상담 노트:" }.Concat(c.Notes.Split(['\r','\n'], StringSplitOptions.RemoveEmptyEntries).Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => "  • " + s.Trim())));
    }
}

public static class Consultations
{
    private record Input(string BookingId, string Notes, decimal? Weight);
    public static Workshop Change(Workshop w, string path, JsonElement body, string actor, ISummarizer summarizer)
    {
        var now = DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(9)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);
        if (path == "consultations")
        {
            var options = new JsonSerializerOptions(JsonSerializerDefaults.Web) { RespectNullableAnnotations = true, RespectRequiredConstructorParameters = true, AllowDuplicateProperties = false };
            if (!body.TryGetProperty("consultation", out var value)) throw new ArgumentException("상담 정보가 필요합니다.");
            var input = value.Deserialize<Input>(options) ?? throw new ArgumentException("상담 정보가 필요합니다.");
            if (input.Notes.Length > 20_000) throw new ArgumentException("상담 노트는 20,000자까지 입력할 수 있어요.");
            if (input.Weight is decimal weight && (weight < 0.1m || weight > 150m)) throw new ArgumentException("체중은 0.1~150kg으로 입력해 주세요.");
            var booking = Booking(w, input.BookingId);
            var dog = w.Dogs.Single(d => d.Id == booking.DogId);
            var old = w.Consultations.SingleOrDefault(c => c.BookingId == booking.Id);
            var previousWeight = old?.PreviousWeight ?? (input.Weight is decimal measured && measured != dog.Weight ? dog.Weight : (decimal?)null);
            var consultation = new Consultation(old?.Id ?? Guid.NewGuid().ToString("N"), booking.Id, input.Notes, input.Weight, old?.Summary ?? "", old?.SummarySource ?? "", actor, now, previousWeight);
            var logs = w.WeightLogs;
            if (input.Weight is decimal kg)
            {
                // 같은 예약 날짜의 상담 이력은 교체하고, 원래 체중으로 되돌리면 제거한다.
                logs = logs.Where(l => !(l.DogId == dog.Id && l.Date == booking.Date && l.Source == "consultation")).ToList();
                if (kg != (previousWeight ?? dog.Weight))
                    logs.Add(new(dog.Id, booking.Date, kg, "consultation", actor));
            }
            return w with { Consultations = w.Consultations.Where(c => c.BookingId != booking.Id).Append(consultation).ToList(),
                Dogs = w.Dogs.Select(d => d.Id == dog.Id && input.Weight.HasValue ? d with { Weight = input.Weight.Value } : d).ToList(), WeightLogs = logs };
        }
        var id = path.Split('/')[1];
        var b = Booking(w, id);
        var c = w.Consultations.SingleOrDefault(c => c.BookingId == id);
        if (c is null || string.IsNullOrWhiteSpace(c.Notes)) throw new ArgumentException("정리할 상담 노트를 입력해 주세요.");
        return w with { Consultations = w.Consultations.Select(x => x.BookingId == id ? c with { Summary = summarizer.Summarize(w,b,c), SummarySource = summarizer.Source, Actor = actor, UpdatedAt = now } : x).ToList() };
    }
    private static Booking Booking(Workshop w, string id)
    {
        var b = w.Bookings.SingleOrDefault(b => b.Id == id) ?? throw new ArgumentException("예약을 찾을 수 없습니다.");
        if (b.Status == "cancelled") throw new ArgumentException("취소된 예약에는 상담을 저장할 수 없습니다.");
        return b;
    }
}
