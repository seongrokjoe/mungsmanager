using Mungs;
namespace DomainTests;
public class ConsultationSummaryTests
{
    [Fact]
    public void RuleSummaryIncludesRecordedWeightChangeAndPinnedMenuVersion()
    {
        var w=Seed.Create(new DateOnly(2026,12,18));
        var b=w.Bookings.Single(b=>b.Id=="class-2");
        w=w with { WeightLogs=[new("kong",b.Date,6.8m,"consultation","직원"),new("kong",b.Date,7.1m,"consultation","직원")], Recipes=[..w.Recipes,new("beef-bowl",2,"다른 메뉴","",[])] };
        var c=new Consultation("c",b.Id,"첫 항목\n둘째 항목",7.1m,"","","직원","");
        var text=new RuleSummarizer().Summarize(w,b,c);
        Assert.Contains("6.8kg → 7.1kg",text);
        Assert.Contains("소고기 현미 화식 1.5배",text);
        Assert.DoesNotContain("다른 메뉴",text);
        Assert.Contains("주의 재료 충돌: 소고기 안심",text);
        Assert.Contains("• 첫 항목",text);
        Assert.Contains("• 둘째 항목",text);
    }
}
