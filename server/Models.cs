namespace Mungs;

public record Ingredient(string Id, string Name, decimal Stock, decimal Safety, decimal Incoming, decimal PackGrams, decimal PackPrice, string Supplier, string Storage, decimal Loss = 0)
{
    public decimal Unassigned { get; init; } = Stock;
    public IngredientNutrition? Nutrition { get; init; }
    public string Category { get; init; } = Domain.InferCategory(Name);
}
public record StockLot(string Id, string IngredientId, decimal Remaining, string ReceivedAt, string? ExpiresAt, string LotNote);
public record StockMovement(string At, string IngredientId, string? LotId, decimal Delta, string Kind,
    string Reason, string Note, string Actor, string? BookingId = null, string? BatchId = null, string? PurchaseId = null);
public record Part(string IngredientId, decimal Grams);
public record Recipe(string Id, int Version, string Name, string Method, List<Part> Parts, decimal Yield = 1);
public partial record Dog(string Id, string Owner, string Name, string Breed, decimal Weight, List<string> Avoid, string Note);
public record Menu(string RecipeId, int Version, decimal Scale);
public record Consultation(string Id, string BookingId, string Notes, decimal? Weight, string Summary, string SummarySource, string Actor, string UpdatedAt, decimal? PreviousWeight = null);
public record WeightLog(string DogId, string Date, decimal Kg, string Source, string Actor);
public record Booking(string Id, string Date, string Time, string DogId, string Staff, string Note, string Status,
    List<Menu> Menus, Sheet? Completion = null, decimal? Price = null);
public record Batch(string Id, string Date, string Name, int Quantity, string Status, List<Menu> Menus, Sheet? Completion = null, string? ProductId = null);
public record SalesProduct(string Id, string Name, decimal Price, List<Menu> Menus, bool Active = true)
{
    public string? RecipeId { get; init; } = Menus is [var menu] ? menu.RecipeId : null;
    public int? UnitsPerBatch { get; init; } = Menus is [{ Scale: > 0 } single]
        ? (int)Math.Max(1, decimal.Floor(1 / single.Scale)) : null;
}
public record DayNote(string Id, string Date, string Text, string Actor, DateTimeOffset UpdatedAt);
public record RunItem(string ProductId, string RecipeId, int Version, int UnitsPerBatch, int TargetQuantity,
    decimal Scale, int ExpectedQuantity, int? ProducedQuantity = null);
public record ProductionRun(string Id, string Name, string StartDate, string EndDate, string Status,
    List<RunItem> Items, string Note, Sheet? Completion = null, DateTimeOffset? CompletedAt = null)
{
    internal List<Menu> Menus => Items.Select(i => new Menu(i.RecipeId, i.Version, i.Scale)).ToList();
}
public record ProductionTarget(string ProductId, string Month, int Quantity);
public record FinishedLot(string Id, string? ProductId, string ProductName, string ProducedAt, int Quantity,
    int Remaining, string? ExpiresAt, string BatchId);
public record ShipmentLine(string LotId, int Quantity);
public record Shipment(string OrderId, string ProductId, string ShippedAt, decimal UnitPrice, List<ShipmentLine> Lines);
public record WorkTask(string Id, string Title, string Detail, string? Assignee, string? DueDate, string Status,
    string CreatedBy, string? CompletedBy = null, string? CompletedAt = null,
    string? BookingId = null, string? BatchId = null, string? PurchaseId = null, string? LotId = null,
    string Source = "manual", string? RuleKey = null, string? TargetId = null);
public record Alert(string Kind, string Severity, string Title, string Content, string RelatedId, string Screen);
public partial record Workshop(List<Ingredient> Ingredients, List<Recipe> Recipes, List<Dog> Dogs, List<Booking> Bookings, List<Batch> Batches)
{
    public decimal DefaultClassPrice { get; init; }
    public List<DayNote> DayNotes { get; init; } = [];
    public List<ProductionRun> ProductionRuns { get; init; } = [];
    public List<Purchase> Purchases { get; init; } = [];
    public List<SupplierProduct> Catalog { get; init; } = [];
    public List<PriceChange> PriceHistory { get; init; } = [];
    public List<ConfirmedReceipt> Receipts { get; init; } = [];
    public List<Consultation> Consultations { get; init; } = [];
    public List<WeightLog> WeightLogs { get; init; } = [];
    public List<StockLot> Lots { get; init; } = [];
    public List<StockMovement> StockMovements { get; init; } = [];
    public List<WorkTask> Tasks { get; init; } = [];
    public List<SalesProduct> Products { get; init; } = [];
    public List<ProductionTarget> ProductionTargets { get; init; } = [];
    public List<FinishedLot> FinishedLots { get; init; } = [];
    public List<Shipment> Shipments { get; init; } = [];
    public string? MockOrderMonth { get; init; }
    public List<CommerceOrder> CommerceOrders { get; init; } = [];
    public List<CommerceCommand> PendingCommerce { get; init; } = [];
    public DateTimeOffset? CommerceCursor { get; init; }
    public List<CalendarLink> CalendarLinks { get; init; } = [];
    public DateTimeOffset? CalendarCursor { get; init; }
}
public record Sheet(string Id, List<Part> Parts, decimal Cost, List<string> Warnings, List<List<Part>>? ByMenu = null)
{
    // 이전 완료 기록은 순중량 그대로 차감했다.
    public List<Part> RawParts { get; init; } = Parts;
    public List<List<Part>>? RawByMenu { get; init; } = ByMenu;
}
public record Need(string IngredientId, decimal Classes, decimal Production, decimal Required, decimal Shortage, int Packs, decimal Amount);
public record Plan(List<Sheet> Sheets, List<Need> Needs, decimal Cost, decimal Amount)
{
    public List<PurchaseLine> PurchaseLines { get; init; } = [];
    public List<SupplierTotal> SupplierTotals { get; init; } = [];
    public List<UnavailableItem> Unavailable { get; init; } = [];
}
