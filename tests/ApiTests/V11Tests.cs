using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    private void UseV11()
    {
        host.Dispose();
        host = new App(directory.FullName, new MonthClock(), legacy: false);
    }

    [Fact]
    public async Task V11DayNotesAndCategories()
    {
        UseV11();
        using var staff = await SignedIn("staff");
        var note = new { id = "", date = "2026-12-31", text = "  확인  " };
        await Check(await staff.PostAsJsonAsync("/api/daynotes", new { revision = 1, requestId = "note", note }), OK);
        var state = await Read(staff);
        var saved = Assert.Single(state.Workshop.DayNotes);
        Assert.Equal("직원", saved.Actor);
        Assert.Equal("확인", saved.Text);
        await Check(await staff.PostAsJsonAsync($"/api/daynotes/{saved.Id}/delete", new { revision = 2, requestId = "remove" }), OK);
        using var owner = await SignedIn();
        var i = (await Read(owner)).Workshop.Ingredients[0];
        var input = new { revision = 3, requestId = "category", ingredient = i with { Category = "bad" } };
        await Check(await owner.PostAsJsonAsync("/api/ingredients", input), BadRequest);
        await Check(await owner.PostAsJsonAsync("/api/ingredients", input with { ingredient = i with { Category = "grain" } }), OK);
        var legacy = JsonSerializer.SerializeToNode(i, JsonSerializerOptions.Web)!.AsObject();
        legacy.Remove("category");
        await Check(await owner.PostAsJsonAsync("/api/ingredients", new { revision = 4, requestId = "legacy", ingredient = legacy }), OK);
        legacy["id"] = "";
        legacy["name"] = "가상 닭";
        await Check(await owner.PostAsJsonAsync("/api/ingredients", new { revision = 5, requestId = "new", ingredient = legacy }), OK);
        var w = (await Read(owner)).Workshop;
        Assert.Empty(w.DayNotes);
        Assert.Equal("grain", w.Ingredients[0].Category);
        Assert.Equal("other", w.Ingredients[^1].Category);
    }

    [Fact]
    public async Task V11PreviewBeforeReservationsAndStaffRedaction()
    {
        UseV11();
        using var owner = await SignedIn();
        using var staff = await SignedIn("staff");
        const string url = "/api/production/preview?startDate=2027-01-01&items=ball-pack:5:1.25";
        var preview = await owner.GetFromJsonAsync<JsonElement>(url);
        var item = preview.GetProperty("items")[0];
        Assert.Equal(1.25m, item.GetProperty("exactScale").GetDecimal());
        Assert.Equal(0, item.GetProperty("surplus").GetInt32());
        Assert.Equal([1, 1.5m, 2], item.GetProperty("suggestions").EnumerateArray().Select(s => s.GetProperty("scale").GetDecimal()));
        var pumpkin = preview.GetProperty("needs").Deserialize<Domain.RunNeed[]>(JsonSerializerOptions.Web)!.Single(n => n.IngredientId == "pumpkin");
        Assert.Equal(210, pumpkin.ReservedBefore);
        Assert.Equal(150, pumpkin.Required);
        Assert.Equal(150, pumpkin.Shortage);
        Assert.True(preview.GetProperty("amount").GetDecimal() > 0);
        var hidden = await staff.GetFromJsonAsync<JsonElement>(url);
        Assert.Equal(0, hidden.GetProperty("amount").GetDecimal());
        Assert.Equal(0, hidden.GetProperty("cost").GetDecimal());
        Assert.Equal(0, hidden.GetProperty("sheet").GetProperty("cost").GetDecimal());
        await Check(await staff.GetAsync("/api/production/preview?items=broken"), BadRequest);
        var run = new { id = "", startDate = "2027-01-01", endDate = "2027-01-03",
            items = new[] { new { productId = "ball-pack", targetQuantity = 5, scale = 1.25m } } };
        await Check(await staff.PostAsJsonAsync("/api/production/runs", new { revision = 1, requestId = "save", run }), OK);
        var id = (await Read(staff)).Workshop.ProductionRuns.Last().Id;
        var pinned = await owner.GetFromJsonAsync<JsonElement>("/api/production/preview?runId=" + id);
        Assert.True(JsonElement.DeepEquals(preview, pinned));
        var path = $"/api/production/runs/{id}/complete";
        var body = new { revision = 2, requestId = "complete" };
        await Check(await staff.PostAsJsonAsync(path, body), OK);
        await Check(await staff.PostAsJsonAsync(path, body), OK);
        await Check(await staff.PostAsJsonAsync(path, new { revision = 3, requestId = "again" }), BadRequest);
        var after = (await Read(owner)).Workshop;
        Assert.Equal(5, Assert.Single(after.FinishedLots).Quantity);
        Assert.Equal(110, after.Ingredients.Single(i => i.Id == "pumpkin").Stock);
        Assert.True(after.ProductionRuns.Last().Completion!.Cost > 0);
        Assert.Equal(0, (await Read(staff)).Workshop.ProductionRuns.Last().Completion!.Cost);
    }

    [Fact]
    public async Task V11OrdersAreReadOnlyAndMasked()
    {
        UseV11();
        using var owner = await SignedIn();
        using var staff = await SignedIn("staff");
        foreach (var path in new[] { OrderPath + "confirm", OrderPath + "invoice", ShipBall })
        {
            var response = await owner.PostAsJsonAsync(path, new { revision = 1, requestId = "read" });
            Assert.Equal(BadRequest, response.StatusCode);
            Assert.Equal("주문 처리는 스마트스토어에서 진행해 주세요.",
                (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString());
        }
        Assert.All((await Read(owner)).Workshop.CommerceOrders, o =>
        {
            Assert.Matches(@"^010-\*{4}-\d{4}$", o.OrdererPhone);
            Assert.True(o.Amount > 0);
            Assert.NotNull(o.OrderedAt);
        });
        Assert.All((await Read(staff)).Workshop.CommerceOrders, o =>
        {
            Assert.Null(o.OrdererPhone);
            Assert.Contains("*", o.OrdererName);
            Assert.Equal(0, o.Amount);
        });
    }

    [Fact]
    public async Task V11ParallelCompletionCommitsOneSheetAndOneLotPerProduct()
    {
        UseV11();
        using var client = await SignedIn("staff");
        var run = Assert.Single((await Read(client)).Workshop.ProductionRuns);
        var body = new { revision = 1, requestId = "parallel-run" };
        var path = $"/api/production/runs/{run.Id}/complete";
        foreach (var response in await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => client.PostAsJsonAsync(path, body))))
            await Check(response, OK);
        var after = await Read(client);
        Assert.Equal(2, after.Revision);
        Assert.Equal(2, after.Workshop.FinishedLots.Count);
        Assert.All(after.Workshop.FinishedLots, l => Assert.Equal(run.EndDate, l.ProducedAt));
        Assert.Equal(65, after.Workshop.Ingredients.Single(i => i.Id == "pumpkin").Stock);
        var stored = (await Stored()).Workshop;
        Assert.Equal(-195, stored.StockMovements.Where(m => m.BatchId == run.Id && m.IngredientId == "pumpkin").Sum(m => m.Delta));
        Assert.Single((await client.GetFromJsonAsync<JsonElement>("/api/production/preview?runId=run-1"))
            .GetProperty("items")[0].GetProperty("suggestions").EnumerateArray());
    }

    [Fact]
    public async Task V11NewProductUsesLatestRecipeAndChecksBatchSize()
    {
        UseV11();
        using var owner = await SignedIn();
        var recipe = (await Read(owner)).Workshop.Recipes.Single(r => r.Id == "muffin");
        await Check(await owner.PostAsJsonAsync("/api/recipes", new { revision = 1, requestId = "v2", recipe }), OK);
        var product = new { id = "", name = "가상 제품", price = 10, active = true, recipeId = recipe.Id, unitsPerBatch = 3 };
        foreach (var units in new[] { 0, 100001 })
            await Check(await owner.PostAsJsonAsync("/api/products", new
            {
                revision = 2, requestId = "invalid", product = product with { unitsPerBatch = units }
            }), BadRequest);
        await Check(await owner.PostAsJsonAsync("/api/products", new { revision = 2, requestId = "new", product }), OK);
        var saved = (await Read(owner)).Workshop.Products.Last();
        Assert.Equal(3, saved.UnitsPerBatch);
        Assert.Equal(2, Assert.Single(saved.Menus).Version);
        var preview = await owner.GetFromJsonAsync<JsonElement>($"/api/production/preview?items={saved.Id}:5:1.5");
        Assert.Equal(4, preview.GetProperty("items")[0].GetProperty("expectedQuantity").GetInt32());
        Assert.Equal(-1, preview.GetProperty("items")[0].GetProperty("surplus").GetInt32());
    }

    private const string Recordings = "/api/recordings";
    private static ByteArrayContent AudioBytes(byte[] data, string type = "audio/webm")
    {
        var content = new ByteArrayContent(data);
        content.Headers.ContentType = MediaTypeHeaderValue.Parse(type);
        return content;
    }

    [Theory]
    [InlineData("audio/x-m4a", "mp4", "audio/mp4")]
    [InlineData("audio/m4a", "mp4", "audio/mp4")]
    [InlineData("audio/aac", "mp4", "audio/mp4")]
    [InlineData("audio/x-wav", "wav", "audio/wav")]
    [InlineData("audio/wave", "wav", "audio/wav")]
    [InlineData("audio/vnd.wave", "wav", "audio/wav")]
    [InlineData("audio/mp3", "mp3", "audio/mpeg")]
    public async Task V11AudioAliasesUseStandardPlaybackType(string alias, string extension, string standard)
    {
        UseV11();
        using var client = await SignedIn("staff");
        byte[] sample = [1, 2, 3];
        var uploaded = await client.PostAsync(Recordings + "/upload?bookingId=class-1", AudioBytes(sample, alias));
        await Check(uploaded, OK);
        var started = await client.PostAsJsonAsync(Recordings, new { bookingId = "class-1", contentType = alias });
        await Check(started, OK);
        var id = (await started.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var path = $"{Recordings}/{id}";
        await Check(await client.PostAsync(path + "/chunk?seq=0", AudioBytes(sample, alias)), OK);
        await Check(await client.PostAsync(path + "/chunk?seq=0", AudioBytes(sample, standard)), OK);
        await Check(await client.PostAsJsonAsync(path + "/finish", new { durationSeconds = 1 }), OK);
        var list = await client.GetFromJsonAsync<JsonElement>(Recordings + "?bookingId=class-1");
        Assert.Equal(2, list.GetArrayLength());
        foreach (var item in list.EnumerateArray())
        {
            var key = item.GetProperty("id").GetString();
            Assert.Equal(standard, item.GetProperty("contentType").GetString());
            Assert.True(File.Exists(Path.Combine(directory.FullName, "recordings", "class-1", $"{key}.{extension}")));
            using var playback = await client.GetAsync($"{Recordings}/{key}/file");
            await Check(playback, OK);
            Assert.Equal(standard, playback.Content.Headers.ContentType?.ToString());
            Assert.Equal(sample, await playback.Content.ReadAsByteArrayAsync());
        }
    }

    [Fact]
    public async Task V11AudioSequenceReplayRangeAndDelete()
    {
        UseV11();
        using var staff = await SignedIn("staff");
        using var owner = await SignedIn();
        var create = await staff.PostAsJsonAsync(Recordings, new { bookingId = "class-1", contentType = "audio/webm;codecs=opus" });
        await Check(create, OK);
        var id = (await create.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var path = $"{Recordings}/{id}";
        Task<HttpResponseMessage> Send(int seq, params byte[] data) =>
            staff.PostAsync(path + "/chunk?seq=" + seq, AudioBytes(data));
        await Check(await Send(1, 1), Conflict);
        await Check(await Send(0, 1, 2, 3), OK);
        await Check(await Send(0, 3, 2, 1), OK);
        await Check(await Send(0, 1), Conflict);
        await Check(await Send(1, 4, 5), OK);
        await Check(await staff.PostAsJsonAsync(path + "/finish", new { durationSeconds = 1.5m }), OK);
        await Check(await Send(2, 6), Conflict);
        var listing = await owner.GetFromJsonAsync<JsonElement>(Recordings + "?bookingId=class-1");
        var info = Assert.Single(listing.EnumerateArray());
        Assert.Equal(5, info.GetProperty("bytes").GetInt32());
        Assert.Equal("done", info.GetProperty("status").GetString());
        Assert.Equal("직원", info.GetProperty("actor").GetString());
        Assert.Equal(new byte[] { 1, 2, 3, 4, 5 }, await staff.GetByteArrayAsync(path + "/file"));
        using var range = new HttpRequestMessage(HttpMethod.Get, path + "/file");
        range.Headers.Range = new RangeHeaderValue(1, 3);
        var response = await staff.SendAsync(range);
        Assert.Equal(PartialContent, response.StatusCode);
        Assert.Equal(new byte[] { 2, 3, 4 }, await response.Content.ReadAsByteArrayAsync());
        var delete = new { revision = 1, requestId = "remove" };
        await Check(await staff.PostAsJsonAsync(path + "/delete", delete), Forbidden);
        await Check(await owner.PostAsJsonAsync(path + "/delete", delete), OK);
        await Check(await owner.GetAsync(path + "/file"), BadRequest);
        Assert.DoesNotContain(directory.GetFiles("*", SearchOption.AllDirectories), f => f.Name.StartsWith(id!));
        Assert.Equal(1, (await Read(owner)).Revision);
    }

    [Fact]
    public async Task V11AudioRestartAndCumulativeLimit()
    {
        UseV11();
        using var client = await SignedIn();
        var started = await client.PostAsJsonAsync(Recordings, new { bookingId = "class-1", contentType = "audio/ogg" });
        var id = (await started.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var path = $"{Recordings}/{id}/chunk?seq=";
        await Check(await client.PostAsync(path + 0, AudioBytes([9], "audio/ogg")), OK);
        UseV11();
        using var again = await SignedIn();
        await Check(await again.PostAsync(path + 0, AudioBytes([9], "audio/ogg")), OK);
        await Check(await again.PostAsync(path + 1, AudioBytes([1], "audio/wav")), BadRequest);
        // 대용량 파일을 만들지 않고 누적 크기 검사 경계를 재현한다.
        var file = Path.Combine(directory.FullName, "recordings", "class-1", id + ".json");
        var metadata = JsonNode.Parse(await File.ReadAllTextAsync(file))!;
        metadata["info"]!["bytes"] = 500L * 1024 * 1024;
        await File.WriteAllTextAsync(file, metadata.ToJsonString());
        await Check(await again.PostAsync(path + 1, AudioBytes([1], "audio/ogg")), RequestEntityTooLarge);
        Assert.Equal(1, new FileInfo(Path.ChangeExtension(file, ".ogg")).Length);
    }

    [Fact]
    public async Task V11AudioLimitsPathsOriginAndCancellation()
    {
        UseV11();
        using var staff = await SignedIn("staff");
        using var guest = host.CreateClient();
        const string upload = Recordings + "/upload?bookingId=class-1";
        await Check(await guest.PostAsync(upload, AudioBytes([0])), Unauthorized);
        await Check(await staff.PostAsync(upload, AudioBytes([0], "text/plain")), BadRequest);
        await Check(await staff.PostAsync(Recordings, AudioBytes([0])), BadRequest);
        await Check(await staff.GetAsync(Recordings + "/..%5Cbad/file"), BadRequest);
        await Check(await staff.GetAsync(Recordings + "?bookingId=..%2foutside"), BadRequest);
        await Check(await staff.PostAsJsonAsync(Recordings, new { bookingId = "../x", contentType = "audio/webm" }), BadRequest);
        using var bad = new HttpRequestMessage(HttpMethod.Post, upload) { Content = AudioBytes([0]) };
        bad.Headers.Add("Origin", "https://invalid.example");
        await Check(await staff.SendAsync(bad), Forbidden);
        using var huge = AudioBytes([0]);
        huge.Headers.ContentLength = 500L * 1024 * 1024 + 1;
        await Check(await staff.PostAsync(upload, huge), RequestEntityTooLarge);
        var response = await staff.PostAsync(upload, AudioBytes(new byte[150000], "audio/mpeg"));
        await Check(response, OK);
        var id = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        Assert.Equal(150000, (await staff.GetByteArrayAsync($"{Recordings}/{id}/file")).Length);
        await Check(await staff.PostAsync($"{Recordings}/{id}/chunk?seq=0", AudioBytes(new byte[10 * 1024 * 1024 + 1])), RequestEntityTooLarge);
        await Check(await staff.PostAsJsonAsync("/api/bookings/class-1/cancel", new { revision = 1, requestId = "cancel" }), OK);
        await Check(await staff.PostAsync(upload, AudioBytes([0])), BadRequest);
    }
}
