using System.Net.Http.Json;
using System.Text.Json;
using Mungs;
using static System.Net.HttpStatusCode;
namespace ApiTests;
public sealed partial class WorkshopApiTests
{
    [Fact]
    public async Task ConsultationWeightReplacementAndRevertPreserveOriginalWeight()
    {
        using var client=await SignedIn("staff");
        var initial=await Read(client);
        var before=initial.Workshop.Dogs.Single(d=>d.Id=="bomi").Weight;
        async Task Save(int revision, decimal weight) => await Check(await client.PostAsJsonAsync("/api/consultations",
            new {revision,requestId="weight-"+revision,consultation=new {bookingId="class-1",notes="체중 확인",weight}}),OK);
        await Save(1,before+0.2m);
        var first=await Read(client);
        Assert.Equal(before,Assert.Single(first.Workshop.Consultations).PreviousWeight);
        Assert.Equal(before+0.2m,Assert.Single(first.Workshop.WeightLogs).Kg);
        Assert.Contains("4.2kg → 4.4kg (+0.2kg)",new RuleSummarizer().Summarize(first.Workshop,first.Workshop.Bookings.Single(b=>b.Id=="class-1"),first.Workshop.Consultations[0]));
        await Save(2,before+0.4m);
        var second=await Read(client);
        Assert.Equal(before,Assert.Single(second.Workshop.Consultations).PreviousWeight);
        Assert.Equal(before+0.4m,Assert.Single(second.Workshop.WeightLogs).Kg);
        Assert.Equal(before+0.4m,second.Workshop.Dogs.Single(d=>d.Id=="bomi").Weight);
        await Check(await client.PostAsJsonAsync("/api/consultations/class-1/summarize",new {revision=3,requestId="weight-summary"}),OK);
        Assert.Contains("4.2kg → 4.6kg (+0.4kg)",Assert.Single((await Read(client)).Workshop.Consultations).Summary);
        await Save(4,before);
        var reverted=await Read(client);
        Assert.Equal(5,reverted.Revision);
        Assert.Empty(reverted.Workshop.WeightLogs);
        Assert.Equal(before,reverted.Workshop.Dogs.Single(d=>d.Id=="bomi").Weight);
        Assert.Equal(before,Assert.Single(reverted.Workshop.Consultations).PreviousWeight);
        await Save(5,before-0.1m);
        await Check(await client.PostAsJsonAsync("/api/consultations/class-1/summarize",new {revision=6,requestId="weight-summary-minus"}),OK);
        var final=await Read(client);
        Assert.Single(final.Workshop.WeightLogs);
        Assert.Contains("4.2kg → 4.1kg (-0.1kg)",Assert.Single(final.Workshop.Consultations).Summary);
    }
    [Fact]
    public void OldConsultationWithoutPreviousWeightDeserializes()
    {
        var value=JsonSerializer.Deserialize<Consultation>("""{"id":"c","bookingId":"b","notes":"메모","weight":5,"summary":"","summarySource":"","actor":"직원","updatedAt":"2026-12-18T12:00:00+09:00"}""",JsonSerializerOptions.Web);
        Assert.NotNull(value);
        Assert.Null(value.PreviousWeight);
    }
}
