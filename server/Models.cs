namespace Mungs;

public record Ingredient(string Id, string Name, decimal Stock, decimal Safety, decimal Incoming, decimal PackGrams, decimal PackPrice, string Supplier, string Storage);
public record Part(string IngredientId, decimal Grams);
public record Recipe(string Id, int Version, string Name, string Method, List<Part> Parts);
public record Dog(string Id, string Owner, string Name, string Breed, decimal Weight, List<string> Avoid, string Note);
public record Menu(string RecipeId, int Version, decimal Scale);
public record Consultation(string Id, string BookingId, string Notes, decimal? Weight, string Summary, string SummarySource, string Actor, string UpdatedAt, decimal? PreviousWeight = null);
public record WeightLog(string DogId, string Date, decimal Kg, string Source, string Actor);
public record Booking(string Id, string Date, string Time, string DogId, string Staff, string Note, string Status, List<Menu> Menus, Sheet? Completion = null);
public record Batch(string Id, string Date, string Name, int Quantity, string Status, List<Menu> Menus, Sheet? Completion = null);
public record Workshop(List<Ingredient> Ingredients, List<Recipe> Recipes, List<Dog> Dogs, List<Booking> Bookings, List<Batch> Batches)
{
    public List<Purchase> Purchases { get; init; } = [];
    public List<Consultation> Consultations { get; init; } = [];
    public List<WeightLog> WeightLogs { get; init; } = [];
}
public record Sheet(string Id, List<Part> Parts, decimal Cost, List<string> Warnings, List<List<Part>>? ByMenu = null);
public record Need(string IngredientId, decimal Classes, decimal Production, decimal Required, decimal Shortage, int Packs, decimal Amount);
public record Plan(List<Sheet> Sheets, List<Need> Needs, decimal Cost, decimal Amount);
