using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    [Fact]
    public async Task LegacyDogsShareOneStableOwnerAndRenameTogether()
    {
        using (var client = await SignedIn()) await Read(client);
        host.Dispose();
        using (var db = new SqliteConnection($"Data Source={Path.Combine(directory.FullName, "mungs.db")}"))
        {
            db.Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = """
                UPDATE WorkshopRevisions SET Snapshot = json_set(json_remove(Snapshot,
                    '$.owners', '$.dogs[0].ownerId', '$.dogs[0].birthDate', '$.dogs[0].sex',
                    '$.dogs[0].neutered', '$.dogs[0].targetWeight', '$.dogs[0].activity',
                    '$.dogs[0].allergies', '$.dogs[0].preferred', '$.dogs[0].dietNote',
                    '$.dogs[0].feedingNote', '$.dogs[0].medicalNote', '$.dogs[1].ownerId'),
                    '$.dogs[1].owner', ' 김하늘 ')
                """;
            cmd.ExecuteNonQuery();
        }
        host = new App(directory.FullName);
        using var owner = await SignedIn();
        var data = (await owner.GetFromJsonAsync<JsonElement>("/api/state")).GetProperty("workshop");
        var id = data.GetProperty("dogs")[0].GetProperty("ownerId").GetString();
        Assert.False(string.IsNullOrEmpty(id));
        Assert.Equal(3, data.GetProperty("owners").GetArrayLength());
        var w = (await Read(owner)).Workshop;
        Assert.Equal(2, w.Dogs.Count(d => d.OwnerId == id));
        Assert.Null(w.Dogs[0].Neutered);
        Assert.Empty(w.Dogs[0].Allergies);
        Assert.Empty(w.Dogs[0].Preferred);
        await Check(await owner.PostAsJsonAsync("/api/owners", new
        {
            revision = 1, requestId = "rename", owner = new { id, name = "가상 보호자" }
        }), OK);
        var saved = (await Read(owner)).Workshop;
        Assert.Equal(3, saved.Owners.Count);
        Assert.Equal(2, saved.Dogs.Count(d => d.OwnerId == id && d.Owner == "가상 보호자"));
        await Check(await owner.PostAsJsonAsync("/api/dogs", new
        {
            revision = 2, requestId = "legacy-name", dog = saved.Dogs[0] with { Owner = "가상 두 번째" }
        }), OK);
        var changed = (await Read(owner)).Workshop;
        Assert.NotEqual(id, changed.Dogs[0].OwnerId);
        Assert.Equal("가상 보호자", changed.Dogs[1].Owner);
    }

    [Fact]
    public async Task OwnerContactIsMaskedForStaffAndExcludedFromAuditAndReceipt()
    {
        using var client = await SignedIn();
        using var staff = await SignedIn("staff");
        using var admin = await SignedIn("admin");
        const string contact = "010-0000-8312";
        var owner = new Owner("", "테스트 보호자", contact, "가상 메모");
        var request = new { revision = 1, requestId = "new-owner", owner };
        await Check(await staff.PostAsJsonAsync("/api/owners", request), Forbidden);
        await Check(await client.PostAsJsonAsync("/api/owners", request), OK);
        await Check(await client.PostAsJsonAsync("/api/owners", request), OK);
        await Check(await client.PostAsJsonAsync("/api/owners",
            request with { owner = owner with { Contact = "다른 연락처" } }), Conflict);
        var saved = (await Read(admin)).Workshop.Owners.Last();
        Assert.Equal(contact, saved.Contact);
        Assert.Equal(contact, (await Read(client)).Workshop.Owners.Last().Contact);
        Assert.Equal("****8312", (await Read(staff)).Workshop.Owners.Last().Contact);
        Assert.DoesNotContain(contact, await staff.GetStringAsync("/api/state"));
        Assert.Equal("****", Domain.MaskContact(owner with { Contact = "1234" }).Contact);
        var audit = await client.GetStringAsync("/api/audit");
        Assert.DoesNotContain(contact, audit);
        Assert.Equal("owners", Assert.Single(JsonSerializer.Deserialize<Entry[]>(audit, JsonSerializerOptions.Web)!).Action);
        using var db = new SqliteConnection($"Data Source={Path.Combine(directory.FullName, "mungs.db")}");
        db.Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT Payload FROM WorkshopRevisions WHERE Action = 'owners'";
        Assert.DoesNotContain(contact, Assert.IsType<string>(cmd.ExecuteScalar()));

        var dog = (await Read(staff)).Workshop.Dogs[0] with { OwnerId = saved.Id };
        await Check(await staff.PostAsJsonAsync("/api/dogs", new { revision = 2, requestId = "link", dog }), OK);
        Assert.Equal(saved.Name, (await Read(staff)).Workshop.Dogs[0].Owner);
        Assert.DoesNotContain(contact, await staff.GetStringAsync("/api/dogs/bomi/history"));
    }

    [Fact]
    public async Task ProfileChangesKeepConsultationLogsAndLegacyEditsPreserveNewFields()
    {
        using var staff = await SignedIn("staff");
        await Check(await staff.PostAsJsonAsync("/api/consultations", new
        {
            revision = 1, requestId = "weigh", consultation = new { bookingId = "class-1", notes = "가상", weight = 4.3m }
        }), OK);
        var initial = await Read(staff);
        var dog = initial.Workshop.Dogs[0] with
        {
            BirthDate = "2020-01-01", Sex = "female", Neutered = false, TargetWeight = 4.1m, Activity = "high",
            Allergies = ["rice"], Preferred = ["carrot", "carrot"], DietNote = "제한", MedicalNote = "확인",
            FeedingNote = "급여 메모", Weight = 4.4m
        };
        var request = new { revision = 2, requestId = "profile", dog };
        await Check(await staff.PostAsJsonAsync("/api/dogs", request), OK);
        await Check(await staff.PostAsJsonAsync("/api/dogs", request), OK);
        await Check(await staff.PostAsJsonAsync("/api/dogs", new
        {
            revision = 3, requestId = "legacy-edit",
            dog = new { dog.Id, dog.Name, dog.Owner, dog.Breed, dog.Weight, dog.Avoid, note = "추가" }
        }), OK);
        var w = (await Read(staff)).Workshop;
        Assert.Equal(2, w.WeightLogs.Count);
        Assert.Equal("consultation", w.WeightLogs[0].Source);
        Assert.Equal(new WeightLog(dog.Id, initial.Today, 4.4m, "profile", "직원"), w.WeightLogs[1]);
        var updated = w.Dogs[0];
        Assert.Equal(dog.OwnerId, updated.OwnerId);
        Assert.Equal(dog.BirthDate, updated.BirthDate);
        Assert.Equal(dog.Sex, updated.Sex);
        Assert.False(updated.Neutered);
        Assert.Equal(dog.TargetWeight, updated.TargetWeight);
        Assert.Equal(dog.Activity, updated.Activity);
        Assert.Equal("rice", Assert.Single(updated.Allergies));
        Assert.Contains("rice", updated.Avoid);
        Assert.Equal("carrot", Assert.Single(updated.Preferred));
        Assert.Equal("제한", updated.DietNote);
        Assert.Equal("확인", updated.MedicalNote);
        Assert.Equal("급여 메모", updated.FeedingNote);
    }

    [Fact]
    public async Task NewDogReusesNameAndRecordsOnlyWeightChangesAcrossKoreanMidnight()
    {
        var clock = new MonthClock();
        host.Dispose();
        host = new App(directory.FullName, clock);
        using var client = await SignedIn();
        var original = (await Read(client)).Workshop.Dogs[0];
        var dog = new Dog("", original.Owner, "가상 강아지", "", 5m, [], "");
        await Check(await client.PostAsJsonAsync("/api/dogs", new { revision = 1, requestId = "create", dog }), OK);
        var w = (await Read(client)).Workshop;
        Assert.Empty(w.WeightLogs);
        var created = w.Dogs.Last();
        Assert.Equal(original.OwnerId, created.OwnerId);
        await Check(await client.PostAsJsonAsync("/api/dogs",
            new { revision = 2, requestId = "before", dog = created with { Weight = 5.1m } }), OK);
        clock.Minutes++;
        await Check(await client.PostAsJsonAsync("/api/dogs",
            new { revision = 3, requestId = "after", dog = created with { Weight = 5.2m } }), OK);
        var history = await client.GetFromJsonAsync<JsonElement>($"/api/dogs/{created.Id}/history");
        var logs = history.GetProperty("weightLogs").Deserialize<WeightLog[]>(JsonSerializerOptions.Web)!;
        Assert.Equal(new WeightLog(created.Id, "2027-01-01", 5.2m, "profile", "대표"), logs[0]);
        Assert.Equal(new WeightLog(created.Id, "2026-12-31", 5.1m, "profile", "대표"), logs[1]);
    }

    [Fact]
    public async Task HistoryUsesPinnedMenusCompletedCountsAndOnlyThisDogsSummaries()
    {
        const string path = "/api/dogs/bomi/history";
        using var anonymous = host.CreateClient();
        await Check(await anonymous.GetAsync(path), Unauthorized);
        using var staff = await SignedIn("staff");
        await Check(await staff.GetAsync("/api/dogs/missing/history"), BadRequest);
        await Check(await staff.PostAsJsonAsync("/api/consultations", new
        {
            revision = 1, requestId = "consult", consultation = new { bookingId = "class-1", notes = "첫 상담", weight = 4.5m }
        }), OK);
        await Check(await staff.PostAsJsonAsync("/api/consultations/class-1/summarize",
            new { revision = 2, requestId = "summary" }), OK);
        await Check(await staff.PostAsJsonAsync("/api/bookings/class-1/complete",
            new { revision = 3, requestId = "complete" }), OK);
        using var client = await SignedIn();
        var w = (await Read(client)).Workshop;
        await Check(await client.PostAsJsonAsync("/api/recipes", new
        {
            revision = 4, requestId = "version", recipe = w.Recipes[0] with { Name = "새 메뉴" }
        }), OK);
        var history = await staff.GetFromJsonAsync<JsonElement>(path);
        var classes = history.GetProperty("classes");
        Assert.Equal(2, classes.GetArrayLength());
        Assert.False(classes[0].GetProperty("completed").GetBoolean());
        Assert.True(classes[1].GetProperty("completed").GetBoolean());
        Assert.Equal(w.Bookings[0].Date, classes[1].GetProperty("date").GetString());
        var menu = classes[1].GetProperty("menus")[0];
        Assert.Equal(1.5m, menu.GetProperty("scale").GetDecimal());
        Assert.Equal(1, menu.GetProperty("version").GetInt32());
        Assert.Equal(w.Recipes[0].Name, menu.GetProperty("name").GetString());
        Assert.False(classes[1].TryGetProperty("completion", out _));
        var summary = Assert.Single(history.GetProperty("consultations").EnumerateArray());
        Assert.Contains("첫 상담", summary.GetProperty("summary").GetString());
        Assert.False(summary.TryGetProperty("notes", out _));
        Assert.Equal(4.5m, Assert.Single(history.GetProperty("weightLogs").EnumerateArray()).GetProperty("kg").GetDecimal());
        var frequency = history.GetProperty("recipeFrequency");
        Assert.Equal(2, frequency.GetArrayLength());
        Assert.All(frequency.EnumerateArray(), r => Assert.Equal(1, r.GetProperty("count").GetInt32()));
        await Check(await staff.PostAsJsonAsync("/api/bookings/class-5/cancel",
            new { revision = 5, requestId = "cancel" }), OK);
        Assert.Single((await staff.GetFromJsonAsync<JsonElement>(path)).GetProperty("classes").EnumerateArray());
        var booking = w.Bookings[4] with { Id = "", Menus = [new("chicken-bowl", 2, 0.25m)] };
        await Check(await staff.PostAsJsonAsync("/api/bookings", new { revision = 6, requestId = "new", booking }), OK);
        var bookingId = (await Read(staff)).Workshop.Bookings.Last().Id;
        await Check(await staff.PostAsJsonAsync($"/api/bookings/{bookingId}/complete",
            new { revision = 7, requestId = "repeat" }), OK);
        var first = (await staff.GetFromJsonAsync<JsonElement>(path)).GetProperty("recipeFrequency")[0];
        Assert.Equal("새 메뉴", first.GetProperty("name").GetString());
        Assert.Equal(2, first.GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task BookingWarningsDistinguishAllergyAndFreezeOnCompletionWithoutChangingAmounts()
    {
        using var client = await SignedIn();
        var before = await Read(client);
        var dog = before.Workshop.Dogs[0] with
        {
            Avoid = ["chicken"], Allergies = ["pumpkin", "pumpkin"], MedicalNote = "가상 병력"
        };
        await Check(await client.PostAsJsonAsync("/api/dogs", new { revision = 1, requestId = "allergy", dog }), OK);
        await Check(await client.PostAsJsonAsync("/api/bookings", new
        {
            revision = 2, requestId = "save", booking = before.Workshop.Bookings[0]
        }), OK);
        var after = await Read(client);
        var sheet = after.Plan.Sheets.Single(s => s.Id == "class-1");
        Assert.Equal(new[] { "닭가슴살", "알레르기 · 단호박", "질환 메모 확인 필요" }, sheet.Warnings);
        Assert.Empty(after.Plan.Sheets.Single(s => s.Id == "batch-1").Warnings);
        Assert.Equal(before.Plan.Needs, after.Plan.Needs);
        Assert.Equal(before.Plan.Cost, after.Plan.Cost);
        Assert.Equal(before.Reserved, after.Reserved);
        Assert.Equal(Chicken(before), Chicken(after));
        await Check(await client.PostAsJsonAsync("/api/bookings/class-1/complete",
            new { revision = 3, requestId = "freeze" }), OK);
        await Check(await client.PostAsJsonAsync("/api/dogs", new
        {
            revision = 4, requestId = "clear", dog = dog with { Avoid = [], Allergies = [], MedicalNote = "" }
        }), OK);
        Assert.Equal(sheet.Warnings, (await Read(client)).Plan.Sheets.Single(s => s.Id == "class-1").Warnings);
    }

    [Fact]
    public async Task InvalidExtendedProfileDoesNotChangeRevision()
    {
        using var client = await SignedIn();
        var d = (await Read(client)).Workshop.Dogs[0];
        Dog[] invalid = [
            d with { OwnerId = "missing" }, d with { BirthDate = "9999-01-01" }, d with { BirthDate = "2025-02-29" },
            d with { Sex = "bad" }, d with { Activity = "bad" }, d with { TargetWeight = -1 },
            d with { Preferred = ["missing"] }, d with { Allergies = ["missing"] }
        ];
        foreach (var dog in invalid)
            await Check(await client.PostAsJsonAsync("/api/dogs", new { revision = 1, requestId = "invalid", dog }), BadRequest);
        Assert.Equal(1, (await Read(client)).Revision);
    }
}
