namespace Mungs;

public static class Seed
{
    public static DateOnly Today => DateOnly.FromDateTime(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(9)).Date);

    public static Workshop Create(DateOnly today)
    {
        string Day(int offset) => today.AddDays(offset).ToString("yyyy-MM-dd");
        var workshop = new Workshop(
        [
            new("chicken", "닭가슴살", 850, 100, 0, 1000, 11900, "Mungs 축산", "냉동"),
            new("pumpkin", "단호박", 260, 50, 0, 500, 3500, "아침 농장", "냉장"),
            new("carrot", "당근", 380, 40, 0, 500, 2600, "아침 농장", "냉장"),
            new("beef", "소고기 안심", 400, 100, 0, 500, 24900, "Mungs 축산", "냉동"),
            new("broccoli", "브로콜리", 270, 50, 0, 300, 3300, "아침 농장", "냉장"),
            new("rice", "현미밥", 550, 0, 0, 500, 3200, "우리 곡간", "냉동"),
            new("duck", "오리 안심", 680, 100, 200, 500, 8900, "Mungs 축산", "냉동"),
            new("sweet", "고구마", 320, 50, 0, 500, 4200, "아침 농장", "실온")
        ],
        [
            new("chicken-bowl", 1, "닭가슴살 단호박 화식", "닭가슴살과 채소를 손질한 뒤 각각 익혀 섞어요.",
                [new("chicken",400),new("pumpkin",100),new("carrot",50)]),
            new("beef-bowl", 1, "소고기 현미 화식", "안심과 채소를 잘게 다지고 익혀 현미밥과 섞어요.",
                [new("beef",300),new("rice",120),new("broccoli",80),new("carrot",50)]),
            new("duck-bowl", 1, "오리 고구마 화식", "고구마를 쪄서 으깨고 익힌 오리, 채소를 더해요.",
                [new("duck",350),new("sweet",120),new("pumpkin",75),new("broccoli",50)]),
            new("muffin", 1, "단호박 한입볼", "재료를 익혀 으깬 다음 한입 크기로 빚어요.",
                [new("pumpkin",120),new("sweet",80),new("carrot",20)])
        ],
        [
            new("bomi","김하늘","봄이","말티푸",4.2m,["duck"],"작게 다진 식감을 좋아해요."),
            new("kong","이유진","콩이","비숑 프리제",6.8m,["beef"],"수업 전에 보호자와 재료 확인"),
            new("bori","정민지","보리","웰시코기",11.5m,[],""),
            new("tori","오지우","토리","푸들",5.1m,["chicken"],"")
        ],
        [
            new("class-1",Day(0),"10:30","bomi","대표","첫 방문 · 소분 용기 준비","planned",
                [new("chicken-bowl",1,1.5m),new("muffin",1,0.5m)]),
            new("class-2",Day(0),"14:00","kong","직원","보호자와 재료 확인 후 진행","planned",[new("beef-bowl",1,1.5m)]),
            new("class-3",Day(1),"11:00","bori","대표","","planned",[new("duck-bowl",1,2),new("chicken-bowl",1,1)]),
            new("class-4",Day(3),"13:30","tori","직원","","planned",[new("duck-bowl",1,1)]),
            new("class-5",Day(5),"10:00","bomi","대표","","planned",[new("chicken-bowl",1,1)])
        ],
        [
            new("batch-1",Day(0),"단호박 한입볼 소포장",6,"planned",[new("muffin",1,0.25m)]),
            new("batch-2",Day(2),"오리 화식 1팩",10,"planned",[new("duck-bowl",1,0.25m)])
        ]);
        return Domain.InitializeCatalog(Domain.InitializeProduction(workshop, today));
    }
}
