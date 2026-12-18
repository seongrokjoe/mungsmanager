using System.Text.Json;
using Mungs;

namespace DomainTests;

public class AssistantTests : Fixtures
{
    private static readonly DateOnly Thursday = new(2026, 12, 31);
    private static Assistant.Answer Ask(string text, Workshop? w = null, bool costs = true) =>
        Assistant.Interpret(text, w ?? Data(), 17, Thursday, costs);

    [Theory]
    [InlineData("닭가슴살 두 팩 입고됐어.", "chicken", "receive", 2000)]
    [InlineData("당근은 현재 500g 남았어.", "carrot", "count", 500)]
    [InlineData("당근 0g 남음", "carrot", "count", 0)]
    [InlineData("당근 12그램 입고해줘", "carrot", "receive", 12)]
    [InlineData("단호박 0.125KG 입고", "pumpkin", "receive", 125)]
    [InlineData("당근 1.5킬로 실사", "carrot", "count", 1500)]
    public void ReturnsOnlyAConfirmableIntentWithNoSideEffect(string text, string id, string kind, int grams)
    {
        var w = Data();
        var before = JsonSerializer.Serialize(w);
        var answer = Ask(text, w);
        Assert.Equal(17, answer.Revision);
        var intent = Assert.IsType<Assistant.StockIntent>(answer.Preview);
        Assert.Equal(id, intent.IngredientId);
        Assert.Equal(kind, intent.Kind);
        Assert.Equal(grams, intent.Grams);
        Assert.Contains("확인", answer.Text);
        Assert.Equal(before, JsonSerializer.Serialize(w));

        // 저장은 확인 후 별도 요청으로만 가능하다.
        var confirmed = Apply(w, "stock", intent);
        var initial = w.Ingredients.Single(i => i.Id == id).Stock;
        Assert.Equal(kind == "count" ? grams : initial + grams, confirmed.Ingredients.Single(i => i.Id == id).Stock);
    }

    [Theory]
    [InlineData("닭가슴살 두 팩 입고하지 마")]
    [InlineData("닭가슴살 두 팩 입고 안 됐어")]
    [InlineData("닭가슴살 두 팩 입고됐어?")]
    [InlineData("닭가슴살 두 팩 입고됐어. 아니 세 팩이야.")]
    [InlineData("닭가슴살 두 팩 입고 취소")]
    [InlineData("닭가슴살 두 팩 입고 예정")]
    [InlineData("당근 500g 남았어?")]
    [InlineData("당근 500g 남았어. 재고 바꾸지마")]
    [InlineData("당근 500g, 단호박 1kg 입고")]
    [InlineData("당근 -500g 입고")]
    [InlineData("당근 0g 입고")]
    [InlineData("당근 1.5팩 입고")]
    [InlineData("당근 99999999kg 입고")]
    [InlineData("당근 100 입고")]
    [InlineData("당근 1 2g 입고")]
    [InlineData("당근 0.0009g 입고")]
    [InlineData("이번 주 금요일 예약 취소됐어.")]
    [InlineData("쿠팡에서 평소 주문하는 상품 장바구니에 담아줘.")]
    [InlineData("이번 달 스마트스토어 판매 현황 알려줘.")]
    [InlineData("당근 2팩 구매해")]
    [InlineData("양배추 2kg 입고")]
    public void AmbiguousUnsupportedOrNegativeRequestsNeverProposeWrites(string text)
    {
        var w = Data();
        var before = JsonSerializer.Serialize(w);
        var result = Ask(text, w);
        Assert.Null(result.Preview);
        Assert.DoesNotContain("확인을 누르면", result.Text);
        Assert.Equal(before, JsonSerializer.Serialize(w));
    }

    [Fact]
    public void DoNotGuessWhenTwoIngredientNamesDifferOnlyBySpaces()
    {
        var w = Data();
        w.Ingredients.Add(w.Ingredients[0] with { Id = "fresh", Name = "닭 가슴살" });
        Assert.Null(Ask("닭가슴살 두 팩 입고됐어.", w).Preview);
    }

    [Fact]
    public void SameDogNameRequiresDisambiguationBeforeShowingPersonalDetails()
    {
        var w = Data();
        w.Dogs.Add(w.Dogs[0] with { Id = "dog-2", Owner = "별도 보호자", Avoid = ["chicken"] });
        var result = Ask("봄이 식이 주의사항 알려줘.", w);
        Assert.DoesNotContain("가상 고객", result.Text);
        Assert.DoesNotContain("별도 보호자", result.Text);
        Assert.DoesNotContain("단호박", result.Text);
        Assert.DoesNotContain("닭가슴살", result.Text);
    }

    [Fact]
    public void APreviewCannotExceedTheStockLimitAfterReceipt()
    {
        var w = Stock(Data(), "count", 99_999_999);
        Assert.Null(Ask("닭가슴살 2g 입고", w).Preview);
        Assert.NotNull(Ask("닭가슴살 1g 입고", w).Preview);
    }

    [Fact]
    public void ProductionShortageDoesNotCountClassIngredients()
    {
        var w = Stock(Data() with { Batches = [Sale] }, "count", 0);
        var result = Ask("이번 달 생산량 기준으로 부족한 재료 알려줘.", w);
        Assert.Contains("닭가슴살 400g 부족", result.Text);
        Assert.Contains("닭가슴살 800g 부족", Ask("이번 달 장보기", w).Text);
    }

    [Fact]
    public void WeeklyAndMonthlyQueriesRespectDayBoundariesAndIncludeBatches()
    {
        var w = Data() with
        {
            Bookings =
            [
                Lesson,
                Lesson with { Id = "before", Date = "2026-12-27" },
                Lesson with { Id = "mon", Date = "2026-12-28" },
                Lesson with { Id = "sun", Date = "2027-01-03" },
                Lesson with { Id = "after", Date = "2027-01-04" },
                Lesson with { Id = "friday", Date = Next, Menus = [new("bowl", 1, 0.5m)] }
            ],
            Batches = [Sale, Sale with { Id = "second", Date = Next }]
        };
        Assert.Contains("닭가슴살 2,000g", Ask("이번 주에 필요한 식재료 전부 정리해줘.", w).Text);
        Assert.Contains("닭가슴살 1,500g", Ask("이번 달 재료량", w).Text);
        var tomorrow = Ask("내일 수업 재료 준비표 보여줘.", w);
        Assert.Contains("닭가슴살 200g", tomorrow.Text);
        Assert.Null(tomorrow.Preview);
        Assert.Contains("닭가슴살 300g", Ask("내일 생산 준비", w).Text);
        Assert.Contains("닭가슴살 700g", Ask("오늘 업무 정리", w).Text);
    }

    [Fact]
    public void StaffCannotSeeCosts()
    {
        var w = Stock(Data(), "count", 0);
        var message = Ask("이번 주 장보기", w);
        Assert.Contains("닭가슴살 500g 부족 · 1팩", message.Text);
        Assert.Contains("구매 예상", message.Text);
        Assert.Null(message.Preview);
        Assert.Contains("예정 재료비", Ask("오늘 원가", w).Text);
        Assert.DoesNotContain("원", Ask("이번 주 장보기", w, false).Text);
        Assert.DoesNotContain("원", Ask("오늘 원가", w, false).Text);
    }

    [Fact]
    public void ProfileInventoryAndEmptyDayQueriesAreReadOnly()
    {
        var dog = Ask("봄이 식이 주의사항 알려줘.");
        Assert.Contains("주의 재료 단호박", dog.Text);
        Assert.Null(dog.Preview);
        var inventory = Ask("당근 재고 알려줘", Stock(Data(), "incoming", 400, "carrot"));
        Assert.Contains("보유량은 500g", inventory.Text);
        Assert.Contains("입고 예정량은 400g", inventory.Text);
        Assert.Null(inventory.Preview);
        Assert.Contains("해당 재료가 없습니다", Ask("내일 수업 준비").Text);
    }
}
