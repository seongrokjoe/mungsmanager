using Mungs;

// v10까지의 batch, 구매, 출고·원가 회귀 테스트용 기존 일정.
internal static class LegacySeed
{
    internal static Workshop Create(DateOnly day)
    {
        var w = Seed.Create(day);
        return w with
        {
            ProductionRuns = [],
            Batches = [
                new("batch-1", day.ToString("yyyy-MM-dd"), "단호박 한입볼 소포장", 6, "planned", [new("muffin", 1, 0.25m)], ProductId: "ball-pack"),
                new("batch-2", day.AddDays(2).ToString("yyyy-MM-dd"), "오리 화식 1팩", 10, "planned", [new("duck-bowl", 1, 0.25m)], ProductId: "duck-pack")
            ]
        };
    }
}
