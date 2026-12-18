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
        []);
        var monday = 7 - ((int)today.DayOfWeek + 6) % 7;
        workshop.ProductionRuns.Add(new("run-1", "다음 주 생산", Day(monday), Day(monday + 2), "planned",
            [new("ball-pack", "muffin", 1, 4, 4, 1, 4), new("duck-pack", "duck-bowl", 1, 4, 4, 1, 4)], ""));
        workshop = workshop with { Ingredients = workshop.Ingredients.Select(WithExampleNutrition).ToList() };
        return Domain.InitializeCatalog(Domain.InitializeProduction(workshop, today));
    }

    private static Ingredient WithExampleNutrition(Ingredient ingredient)
    {
        // 가상 계산 예시. kcal, 수분·단백·지방·NFE·섬유·회분(g), 칼슘·인(mg) 순서다.
        Nutrients? values = ingredient.Id switch
        {
            "chicken" => new(120, 74, 22, 3, 0, 0, 1, 10, 200),
            "pumpkin" => new(45, 87, 1, 0.2m, 10, 1, 0.8m, 20, 40),
            "carrot" => new(36, 89, 1, 0.2m, 7, 2, 0.8m, 30, 30),
            "beef" => new(170, 69, 21, 9, 0, 0, 1, 10, 180),
            "broccoli" => new(32, 89, 3, 0.5m, 4, 2.5m, 1, 40, 60),
            "rice" => new(110, 72, 2.5m, 1, 23, 1, 0.5m, 10, 70),
            "duck" => new(155, 71, 20, 8, 0, 0, 1, 10, 190),
            "sweet" => new(90, 76, 1.5m, 0.2m, 19, 2.5m, 0.8m, 25, 45),
            _ => null
        };
        return ingredient with
        {
            Nutrition = values is null ? null : new("가상 예시", ingredient.Id == "rice" ? "cooked" : "raw", values),
            Category = ingredient.Id switch
            {
                "chicken" or "beef" or "duck" => "meat", "rice" => "grain",
                "pumpkin" or "carrot" or "broccoli" or "sweet" => "vegetable", _ => "other"
            }
        };
    }
}
