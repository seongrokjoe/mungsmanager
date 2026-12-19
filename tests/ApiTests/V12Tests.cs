using System.Net.Http.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    [Fact]
    public async Task OwnerTransfersPreserveDogHistoryAndOnlyPersistHashesForReplay()
    {
        using var admin = await SignedIn("admin");
        using var client = await SignedIn();
        using var staff = await SignedIn("staff");
        var w = (await Read(client)).Workshop;
        var dog = w.Dogs[0];
        var target = w.Dogs[1];
        var historyUrl = $"/api/dogs/{dog.Id}/history";
        var history = await client.GetStringAsync(historyUrl);
        var mergeUrl = $"/api/owners/{dog.OwnerId}/merge";
        var merge = new { revision = 1, requestId = "merge", targetId = target.OwnerId };
        await Check(await staff.PostAsJsonAsync(mergeUrl, merge), Forbidden);
        await Check(await client.PostAsJsonAsync(mergeUrl, merge with { targetId = dog.OwnerId }), BadRequest);
        await Check(await client.PostAsJsonAsync(mergeUrl, merge), OK);
        await Check(await client.PostAsJsonAsync(mergeUrl, merge), OK);
        await Check(await client.PostAsJsonAsync(mergeUrl, merge with { targetId = w.Dogs[2].OwnerId }), Conflict);
        var merged = (await Read(admin)).Workshop;
        Assert.DoesNotContain(merged.Owners, o => o.Id == dog.OwnerId);
        Assert.Equal(target.OwnerId, merged.Dogs[0].OwnerId);
        Assert.Equal(target.Owner, merged.Dogs[0].Owner);

        const string contact = "010-0000-9321";
        var splitUrl = $"/api/owners/{target.OwnerId}/split";
        var owner = new { name = "새 가상 보호자", contact, note = "분리" };
        var split = new { revision = 2, requestId = "split", dogIds = new[] { dog.Id }, owner };
        await Check(await staff.PostAsJsonAsync(splitUrl, split), Forbidden);
        await Check(await admin.PostAsJsonAsync(splitUrl, split with { dogIds = [target.Id, dog.Id] }), BadRequest);
        await Check(await admin.PostAsJsonAsync(splitUrl, split), OK);
        await Check(await admin.PostAsJsonAsync(splitUrl, split), OK);
        await Check(await admin.PostAsJsonAsync(splitUrl, split with { dogIds = [target.Id] }), Conflict);
        await Check(await admin.PostAsJsonAsync(splitUrl, split with { owner = owner with { contact = "변경" } }), Conflict);
        var saved = (await Read(client)).Workshop;
        var created = saved.Owners.Single(o => o.Id == saved.Dogs[0].OwnerId);
        Assert.Equal(owner.name, saved.Dogs[0].Owner);
        Assert.Equal(contact, created.Contact);
        Assert.Equal("****9321", (await Read(staff)).Workshop.Owners.Single(o => o.Id == created.Id).Contact);
        Assert.Equal(target.OwnerId, saved.Dogs[1].OwnerId);
        Assert.Equal(history, await client.GetStringAsync(historyUrl));
        Assert.DoesNotContain(contact, await client.GetStringAsync("/api/audit"));

        using var db = new SqliteConnection($"Data Source={Path.Combine(directory.FullName, "mungs.db")}");
        db.Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT Payload FROM WorkshopRevisions WHERE Action LIKE 'owners/%'";
        using var rows = cmd.ExecuteReader();
        for (var i = 0; i < 2; i++)
        {
            Assert.True(rows.Read());
            Assert.Matches("^\\{\"hash\":\"[A-F0-9]{64}\"\\}$", rows.GetString(0));
        }
        Assert.False(rows.Read());
    }

    [Fact]
    public async Task StaffCannotSeeOrOverrideClassPricesEvenOnNewBookings()
    {
        using var admin = await SignedIn("admin");
        using var client = await SignedIn();
        using var staff = await SignedIn("staff");
        var settings = new { revision = 1, requestId = "default", defaultClassPrice = 55000 };
        await Check(await staff.PostAsJsonAsync("/api/settings", settings), Forbidden);
        await Check(await admin.PostAsJsonAsync("/api/settings", settings), OK);
        var lesson = (await Read(client)).Workshop.Bookings[0];
        Assert.Null(lesson.Price);
        await Check(await client.PostAsJsonAsync("/api/bookings", new
        {
            revision = 2, requestId = "price", booking = lesson with { Price = 70000 }
        }), OK);
        var masked = (await Read(staff)).Workshop;
        Assert.Equal(0, masked.DefaultClassPrice);
        Assert.All(masked.Bookings, b => Assert.Equal(0, b.Price));
        var booking = masked.Bookings[0] with { Note = "직원 수정" };
        await Check(await staff.PostAsJsonAsync("/api/bookings", new { revision = 3, requestId = "edit", booking }), OK);
        await Check(await staff.PostAsJsonAsync("/api/bookings", new
        {
            revision = 4, requestId = "add", booking = booking with { Id = "", Price = -1 }
        }), OK);
        var w = (await Read(admin)).Workshop;
        Assert.Equal(55000, w.DefaultClassPrice);
        Assert.Equal(70000, w.Bookings[0].Price);
        Assert.Equal("직원 수정", w.Bookings[0].Note);
        Assert.Equal(55000, w.Bookings.Last().Price);
        await Check(await client.PostAsJsonAsync($"/api/bookings/{lesson.Id}/complete",
            new { revision = 5, requestId = "complete" }), OK);
        var report = await admin.GetFromJsonAsync<Domain.SettlementReport>($"/api/reports/settlement?from={lesson.Date}&to={lesson.Date}");
        Assert.Equal(70000, report!.Classes.Revenue);
        Assert.Equal(1, report.Classes.Priced);
        Assert.Equal((await Read(client)).Workshop.Bookings[0].Completion!.Cost, report.Classes.MaterialCost);
    }

    [Fact]
    public async Task SettlementIsRestrictedAndUsesInclusiveDateLimits()
    {
        using var staff = await SignedIn("staff");
        using var client = await SignedIn();
        const string url = "/api/reports/settlement?from=2024-01-01&to=";
        await Check(await staff.GetAsync(url + "2024-12-31"), Forbidden);
        await Check(await client.GetAsync(url + "2024-12-31"), OK);
        foreach (var to in new[] { "2025-01-01", "2023-12-31", "2024-02-30", "" })
            await Check(await client.GetAsync(url + to), BadRequest);
    }

    [Fact]
    public async Task SettlementUsesConfirmedShippingOnceAndRejectsChangedPreview()
    {
        using var client = await SignedIn();
        var receipt = new ReceiptInput("Mungs 축산", "2025-01-01", [new("소고기 안심", 2, 45001)], 3500);
        var preview = await Preview(client, receipt);
        Assert.Equal(3500, preview.ShippingFee);
        var confirm = new { preview.Revision, requestId = "with-fee", preview.PreviewId, receipt };
        var changed = receipt with { ShippingFee = 0 };
        await Check(await client.PostAsJsonAsync(ConfirmPath, confirm with { receipt = changed }), BadRequest);
        await Check(await client.PostAsJsonAsync(ConfirmPath, confirm), OK);
        Assert.True((await Preview(client, changed)).AlreadyConfirmed);
        var state = await Read(client);
        Assert.Equal(3500, Assert.Single(state.Workshop.Receipts).ShippingFee);
        var report = await client.GetFromJsonAsync<Domain.SettlementReport>(
            $"/api/reports/settlement?from={state.Today}&to={state.Today}");
        Assert.Equal(new Domain.SettlementPurchases(1, 48501), report!.Purchases);
        Assert.Equal(0, report.GrossProfit);
    }
}
