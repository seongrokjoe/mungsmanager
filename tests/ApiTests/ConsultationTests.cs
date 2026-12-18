using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mungs;
using static System.Net.HttpStatusCode;
namespace ApiTests;
public sealed partial class WorkshopApiTests
{
    [Fact]
    public async Task ConsultationUpsertSummaryAndReplayAreAtomic()
    {
        using var staff = await SignedIn("staff");
        var request = new { revision=1, requestId="consult", consultation=new { bookingId="class-2", notes="식감 확인\n소분 요청", weight=7.1m } };
        await Check(await staff.PostAsJsonAsync("/api/consultations",request),OK);
        await Check(await staff.PostAsJsonAsync("/api/consultations",request),OK);
        var state=await Read(staff);
        Assert.Equal(2,state.Revision);
        Assert.Equal(7.1m,state.Workshop.Dogs.Single(d=>d.Id=="kong").Weight);
        var log=Assert.Single(state.Workshop.WeightLogs);
        Assert.Equal("consultation",log.Source);
        Assert.Equal(state.Workshop.Bookings.Single(b=>b.Id=="class-2").Date,log.Date);
        var original=Assert.Single(state.Workshop.Consultations);
        Assert.EndsWith("+09:00",original.UpdatedAt);
        await Check(await staff.PostAsJsonAsync("/api/consultations/class-2/summarize",new {revision=2,requestId="sum"}),OK);
        var summary=Assert.Single((await Read(staff)).Workshop.Consultations);
        Assert.Equal("rule",summary.SummarySource);
        foreach(var text in new[]{"체중 변화", "7.1kg", "소고기 현미 화식", "1.5배", "소고기 안심", "식감 확인", "소분 요청"}) Assert.Contains(text,summary.Summary);
        await Check(await staff.PostAsJsonAsync("/api/consultations",new {revision=3,requestId="edit",consultation=new {bookingId="class-2",notes="수정",weight=7.1m}}),OK);
        state=await Read(staff);
        Assert.Single(state.Workshop.WeightLogs);
        Assert.Equal(original.Id,Assert.Single(state.Workshop.Consultations).Id);
        Assert.Equal(summary.Summary,state.Workshop.Consultations[0].Summary);
        using var owner=await SignedIn();
        Assert.DoesNotContain("식감 확인",await (await owner.GetAsync("/api/audit")).Content.ReadAsStringAsync());
        var json=await staff.GetFromJsonAsync<JsonElement>("/api/state");
        Assert.Equal(JsonSerializer.Serialize(Domain.Stockouts(state.Workshop),JsonSerializerOptions.Web),json.GetProperty("stockouts").GetRawText());
        Assert.Single(json.GetProperty("workshop").GetProperty("consultations").EnumerateArray());
        await Check(await staff.PostAsJsonAsync("/api/consultations",request with { }),OK);
        staff.DefaultRequestHeaders.Add("X-Mungs-Role","owner");
        await Check(await staff.PostAsJsonAsync("/api/consultations",request),Conflict);
    }
    [Theory]
    [InlineData(-1)] [InlineData(0)] [InlineData(150.1)]
    public async Task InvalidConsultationWeightDoesNotChangeState(decimal weight)
    {
        using var c=await SignedIn();
        await Check(await c.PostAsJsonAsync("/api/consultations",new {revision=1,requestId="invalid",consultation=new {bookingId="class-1",notes="메모",weight}}),BadRequest);
        Assert.Equal(1,(await Read(c)).Revision);
    }
    [Fact]
    public async Task EmptyNotesLongNotesCancelledBookingsAndStaleRevisionAreRejected()
    {
        using var c=await SignedIn();
        await Check(await c.PostAsJsonAsync("/api/consultations",new {revision=1,requestId="long",consultation=new {bookingId="class-1",notes=new string('가',20001),weight=(decimal?)null}}),BadRequest);
        await Check(await c.PostAsJsonAsync("/api/consultations",new {revision=1,requestId="empty",consultation=new {bookingId="class-1",notes=" ",weight=(decimal?)null}}),OK);
        await Check(await c.PostAsJsonAsync("/api/consultations/class-1/summarize",new {revision=2,requestId="empty-sum"}),BadRequest);
        await Check(await c.PostAsJsonAsync("/api/bookings/class-1/cancel",new {revision=2,requestId="cancel"}),OK);
        await Check(await c.PostAsJsonAsync("/api/consultations",new {revision=3,requestId="cancelled",consultation=new {bookingId="class-1",notes="메모",weight=5m}}),BadRequest);
        await Check(await c.PostAsJsonAsync("/api/consultations",new {revision=1,requestId="stale",consultation=new {bookingId="class-2",notes="메모",weight=5m}}),Conflict);
    }
    [Fact]
    public async Task OldDatabaseSnapshotWithoutNewFieldsStillLoads()
    {
        using(var c=await SignedIn()) await Read(c);
        host.Dispose();
        using(var db=new SqliteConnection($"Data Source={System.IO.Path.Combine(directory.FullName,"mungs.db")}"))
        {
            db.Open();
            using var command=db.CreateCommand();
            command.CommandText="UPDATE WorkshopRevisions SET Snapshot=json_remove(Snapshot, '$.consultations', '$.weightLogs')";
            command.ExecuteNonQuery();
        }
        host=new App(directory.FullName);
        using var restarted=await SignedIn();
        var state=await Read(restarted);
        Assert.Empty(state.Workshop.Consultations);
        Assert.Empty(state.Workshop.WeightLogs);
    }
}
