using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Mungs;

public record Owner(string Id, string Name, string? Contact = null, string Note = "");

public partial record Dog
{
    public string? OwnerId { get; init; }
    public string? BirthDate { get; init; }
    public string? Sex { get; init; }
    public bool? Neutered { get; init; }
    public decimal? TargetWeight { get; init; }
    public string? Activity { get; init; }
    public List<string> Allergies { get; init; } = [];
    public string DietNote { get; init; } = "";
    public string MedicalNote { get; init; } = "";
    public List<string> Preferred { get; init; } = [];
    public string FeedingNote { get; init; } = "";
}

public partial record Workshop : IJsonOnDeserialized
{
    public List<Owner> Owners { get; init; } = [];

    void IJsonOnDeserialized.OnDeserialized()
    {
        // 구버전 스냅샷은 저장 전 여러 번 읽어도 같은 보호자 ID를 반환해야 한다.
        // ID가 없는 강아지는 이름으로 저장할 때와 같이 먼저 등록된 보호자에 연결한다.
        var byName = new Dictionary<string, Owner>(StringComparer.Ordinal);
        foreach (var owner in Owners) byName.TryAdd(owner.Name, owner);
        for (int index = 0; index < Dogs.Count; index++)
        {
            var dog = Dogs[index];
            if (!string.IsNullOrEmpty(dog.OwnerId) || string.IsNullOrWhiteSpace(dog.Owner)) continue;
            var name = dog.Owner.Trim();
            if (!byName.TryGetValue(name, out var owner))
            {
                owner = new Owner($"legacy-{dog.Id}", name);
                Owners.Add(owner);
                byName.Add(name, owner);
            }
            Dogs[index] = dog with { OwnerId = owner.Id, Owner = name };
        }
    }
}

public static partial class Domain
{
    private static string ContactDigits(string? contact) =>
        contact == null ? "" : new string(contact.Where(char.IsAsciiDigit).ToArray());

    public static Owner MaskContact(Owner owner)
    {
        if (owner.Contact is null) return owner;
        var digits = ContactDigits(owner.Contact);
        return owner with { Contact = digits.Length > 4 ? "****" + digits[^4..] : "****" };
    }

    // 보호자 변경의 재전송 비교용 Payload에는 원문 대신 요청별 지문만 저장한다.
    public static JsonElement OwnerReceipt(JsonElement body, bool transfer = false)
    {
        // 기존 저장 요청 지문은 유지하고, 분리·병합은 강아지 목록과 대상까지 비교한다.
        var data = body;
        if (!transfer && (!body.TryGetProperty("owner", out data) || data.ValueKind != JsonValueKind.Object))
            throw new ArgumentException("보호자 정보를 확인해 주세요.");
        var fields = data.EnumerateObject().OrderBy(p => p.Name, StringComparer.Ordinal)
            .Select(p => new { p.Name, p.Value });
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { requestId = body.GetProperty("requestId"), fields });
        return JsonSerializer.SerializeToElement(new { hash = Convert.ToHexString(SHA256.HashData(bytes)) });
    }

    private record NewOwner(string Name, string? Contact = null, string Note = "");
    private record SplitInput(List<string> DogIds, NewOwner Owner);
    private record MergeInput(string TargetId);

    private static Owner FindOwner(Workshop w, string id) =>
        w.Owners.SingleOrDefault(o => o.Id == id) ?? throw new ArgumentException("보호자를 확인해 주세요.");

    private static Workshop SplitOwner(Workshop w, string id, SplitInput input, JsonElement fields)
    {
        FindOwner(w, id);
        var selected = input.DogIds.ToHashSet(StringComparer.Ordinal);
        var dogs = w.Dogs.Where(d => d.OwnerId == id).ToList();
        Require(selected.Count > 0 && selected.Count == input.DogIds.Count &&
            dogs.Count(d => selected.Contains(d.Id)) == selected.Count, "해당 보호자의 강아지를 중복 없이 선택해 주세요.");
        Require(dogs.Count > selected.Count, "기존 보호자에게 강아지가 한 마리 이상 남아야 해요.");
        var owner = input.Owner;
        var next = SaveOwner(w, new Owner("", owner.Name, owner.Contact, owner.Note), fields);
        var target = next.Owners[^1];
        return next with { Dogs = next.Dogs.Select(d => selected.Contains(d.Id)
            ? d with { OwnerId = target.Id, Owner = target.Name } : d).ToList() };
    }

    private static Workshop MergeOwner(Workshop w, string id, string targetId)
    {
        FindOwner(w, id);
        Require(id != targetId, "다른 보호자를 선택해 주세요.");
        var target = FindOwner(w, targetId);
        return w with
        {
            Owners = w.Owners.Where(o => o.Id != id).ToList(),
            Dogs = w.Dogs.Select(d => d.OwnerId == id
                ? d with { OwnerId = target.Id, Owner = target.Name } : d).ToList()
        };
    }

    private static Workshop SaveOwner(Workshop w, Owner input, JsonElement fields)
    {
        var old = Previous(w.Owners, input.Id, o => o.Id);
        var name = Text(input.Name, "보호자명");
        var contact = fields.TryGetProperty("contact", out _) ? input.Contact?.Trim() : old?.Contact;
        Require(contact is null || contact.Length <= 100, "연락처는 100자까지 입력해 주세요.");
        var digits = ContactDigits(contact);
        Require(!w.Owners.Any(o => o.Id != input.Id && o.Name == name &&
            (digits.Length == 0 || ContactDigits(o.Contact) == digits)),
            "같은 이름의 보호자가 있어요. 구분할 연락처를 입력해 주세요.");
        var note = fields.TryGetProperty("note", out _) ? Text(input.Note, "보호자 메모", 2000, true) : old?.Note ?? "";
        var saved = new Owner(Id(input.Id), name, string.IsNullOrEmpty(contact) ? null : contact, note);
        return w with
        {
            Owners = Put(w.Owners, old, saved),
            Dogs = w.Dogs.Select(d => d.OwnerId == saved.Id ? d with { Owner = name } : d).ToList()
        };
    }

    private static Workshop SaveDog(Workshop w, Dog dog, JsonElement fields, string actor, DateOnly today)
    {
        var old = Previous(w.Dogs, dog.Id, x => x.Id);
        bool Has(string key) => fields.TryGetProperty(key, out _);
        if (old != null)
        {
            // v1 화면에서 기존 필드만 보내도 확장 프로필을 유지한다.
            dog = dog with
            {
                BirthDate = Has("birthDate") ? dog.BirthDate : old.BirthDate,
                Sex = Has("sex") ? dog.Sex : old.Sex,
                Neutered = Has("neutered") ? dog.Neutered : old.Neutered,
                TargetWeight = Has("targetWeight") ? dog.TargetWeight : old.TargetWeight,
                Activity = Has("activity") ? dog.Activity : old.Activity,
                Allergies = Has("allergies") ? dog.Allergies : old.Allergies,
                DietNote = Has("dietNote") ? dog.DietNote : old.DietNote,
                MedicalNote = Has("medicalNote") ? dog.MedicalNote : old.MedicalNote,
                Preferred = Has("preferred") ? dog.Preferred : old.Preferred,
                FeedingNote = Has("feedingNote") ? dog.FeedingNote : old.FeedingNote
            };
        }

        var owner = Previous(w.Owners, dog.OwnerId ?? "", o => o.Id);
        // 기존 화면은 받은 ID를 그대로 두고 이름만 수정한다. 이때 다른 강아지의 보호자는 바꾸지 않는다.
        if (owner == null || (old?.OwnerId == owner.Id && dog.Owner.Trim() != old.Owner))
        {
            var name = Text(dog.Owner, "보호자명");
            owner = w.Owners.FirstOrDefault(o => o.Name == name);
            if (owner == null)
            {
                owner = new Owner(Id(""), name);
                w = w with { Owners = [.. w.Owners, owner] };
            }
        }

        Require(dog.BirthDate == null || Date(dog.BirthDate) <= today, "생년월일은 오늘까지 입력해 주세요.");
        Require(dog.Sex is null or "male" or "female" or "unknown", "성별을 확인해 주세요.");
        Require(dog.Activity is null or "low" or "normal" or "high", "활동량을 확인해 주세요.");
        if (dog.TargetWeight is decimal target)
        {
            Require(target is >= 0.1m and <= 150m, "목표 체중은 0.1~150kg으로 입력해 주세요.");
            Measure(target, "목표 체중");
        }
        var ingredients = w.Ingredients.Select(i => i.Id).ToHashSet();
        Require(dog.Avoid.Concat(dog.Allergies).Concat(dog.Preferred).All(ingredients.Contains),
            "등록된 재료에서 주의·알레르기·선호 재료를 선택해 주세요.");
        var saved = dog with
        {
            Id = Id(dog.Id), OwnerId = owner.Id, Owner = owner.Name, Name = Text(dog.Name, "강아지 이름"),
            Breed = Text(dog.Breed, "품종", optional: true), Weight = Measure(dog.Weight, "체중"),
            Avoid = dog.Avoid.Union(dog.Allergies).ToList(), Note = Text(dog.Note, "특이사항", 1000, true),
            Allergies = dog.Allergies.Distinct().ToList(), Preferred = dog.Preferred.Distinct().ToList(),
            DietNote = Text(dog.DietNote, "식이 제한", 2000, true),
            MedicalNote = Text(dog.MedicalNote, "질환·병력", 2000, true),
            FeedingNote = Text(dog.FeedingNote, "급여량", 2000, true)
        };
        var logs = w.WeightLogs;
        if (old != null && old.Weight != saved.Weight)
            logs = [.. logs, new(saved.Id, today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), saved.Weight, "profile", actor)];
        return w with { Dogs = Put(w.Dogs, old, saved), WeightLogs = logs };
    }

    public static object DogHistory(Workshop w, string id)
    {
        Require(w.Dogs.Any(d => d.Id == id), "등록된 강아지를 선택해 주세요.");
        var recipes = w.Recipes.ToDictionary(r => (r.Id, r.Version));
        var classes = w.Bookings.Where(b => b.DogId == id && b.Status != "cancelled")
            .OrderByDescending(b => b.Date).ThenByDescending(b => b.Time)
            .Select(b => new
            {
                bookingId = b.Id, b.Date, b.Time, b.Status, completed = b.Status == "completed",
                menus = b.Menus.Select(m => new
                {
                    m.RecipeId, m.Version, recipes[(m.RecipeId, m.Version)].Name, m.Scale
                }).ToList()
            }).ToList();
        var consultations = classes.Join(w.Consultations, b => b.bookingId, c => c.BookingId,
            (b, c) => new { c.BookingId, b.Date, c.Summary, c.SummarySource, c.UpdatedAt });
        var weightLogs = w.WeightLogs.Where(l => l.DogId == id).Reverse().OrderByDescending(l => l.Date);
        var recipeFrequency = classes.Where(b => b.completed).SelectMany(b => b.menus)
            .GroupBy(m => m.RecipeId)
            .Select(g => new { recipeId = g.Key, g.First().Name, count = g.Count() })
            .OrderByDescending(r => r.count).ThenBy(r => r.recipeId, StringComparer.Ordinal);
        return new { classes, consultations, weightLogs, recipeFrequency };
    }
}
