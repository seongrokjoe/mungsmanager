using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.HttpOverrides;
using Mungs;

if (BackupSetup.TryCommand(args)) return;
if (await StoreTransfer.TryCommand(args)) return;
var builder = WebApplication.CreateBuilder(Deployment.Options(args));
builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 128 * 1024);
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore.Database.Command", LogLevel.Warning);
StoreSetup.AddStore(builder);
AuthSetup.AddAuth(builder);
// MUNGS_AI_MODE 등 설정에 따른 구현 교체 지점. 외부 AI는 아직 연결하지 않는다.
builder.Services.AddSingleton<ISummarizer, RuleSummarizer>();
builder.Services.AddSingleton<IReceiptReader, MockReceiptReader>();
NotificationApi.Add(builder);
AutomationSetup.AddAutomation(builder);
IntegrationSetup.AddIntegrations(builder);
BackupSetup.AddBackup(builder);
builder.Services.AddSingleton<RecordingFiles>();
var app = builder.Build();
var access = new LoginAccess(app.Environment, app.Configuration, app.Services.GetRequiredService<TimeProvider>());
var createSeed = app.Services.GetService<Func<DateOnly, Workshop>>() ?? Seed.Create;
StoreSetup.InitStore(app, createSeed(Domain.KoreanDay(app.Services.GetRequiredService<TimeProvider>())));

if (access.Production)
    app.UseForwardedHeaders(new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedProto });
Phone.UseTailnet(app);
app.UseRouting();
app.Use(async (context, next) =>
{
    var request = context.Request;
    var headers = context.Response.Headers;
    headers.XContentTypeOptions = "nosniff";
    headers.ContentSecurityPolicy = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'";
    headers.CacheControl = "no-store";
    if (HttpMethods.IsPost(request.Method))
    {
        var origin = request.Headers.Origin.ToString();
        if (origin.Length > 0 && !origin.Equals($"{request.Scheme}://{request.Host}", StringComparison.OrdinalIgnoreCase))
        {
            await Results.Json(new { message = "다른 사이트에서 보낸 요청입니다." }, statusCode:403).ExecuteAsync(context);
            return;
        }
        if (context.GetEndpoint()?.Metadata.GetMetadata<AudioLimit>() is { } audio)
        {
            var feature = context.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpMaxRequestBodySizeFeature>();
            if (feature is { IsReadOnly: false }) feature.MaxRequestBodySize = audio.Bytes;
        }
        else if (!request.HasJsonContentType())
        {
            await Results.BadRequest(new { message = "JSON 형식으로 다시 보내 주세요." }).ExecuteAsync(context);
            return;
        }
    }
    try { await next(); }
    catch (Exception ex) when (!context.Response.HasStarted)
    {
        var (code,message) = ex switch
        {
            ArgumentException => (400,ex.Message),
            BadHttpRequestException { StatusCode: 413 } => (413, "녹음 크기 한도를 초과했습니다."),
            JsonException or BadHttpRequestException or FormatException or OverflowException => (400,"입력값의 형식과 범위를 확인해 주세요."),
            _ => (500,"저장 상태를 확인할 수 없습니다. 새로고침 후 확인해 주세요.")
        };
        if (code == 500) app.Logger.LogError(ex, "Request failed {Path}", request.Path);
        await Results.Json(new { message }, statusCode:code).ExecuteAsync(context);
    }
});
Phone.Setup(app);
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();
AuthSetup.MapAuth(app, access);
app.MapGet("/api/health", (WorkshopDb db, CancellationToken token) =>
    Deployment.Health(db, access.Production, token)).AllowAnonymous();
Assistant.Map(app);
AutomationSetup.MapAutomation(app);
MockSetup.MapMock(app);

var api = app.MapGroup("/api").RequireAuthorization();
NotificationApi.Map(api);
RecordingFiles.Map(api);
var readOnlyOrders = app.Configuration.GetValue("Commerce:ReadOnly", true);
decimal purchaseLimit = Math.Max(0,app.Configuration.GetValue("Purchases:Limit",200_000m));
api.MapGet("/state", async (Store store, ClaimsPrincipal user, TimeProvider clock, string? from, string? to) =>
{
    var date = Domain.KoreanDay(clock);
    var role = user.FindFirstValue(ClaimTypes.Role)!;
    var today = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    from ??= today;
    to ??= from;
    if (!ValidDate(from) || !ValidDate(to) || string.CompareOrdinal(from,to) > 0)
        return Results.BadRequest(new { message = "조회 기간을 확인해 주세요." });
    var (revision, workshop) = await store.Read();
    workshop = workshop with
    {
        StockMovements = [], PriceHistory = [], CommerceOrders = Domain.CurrentOrders(workshop),
        PendingCommerce = [], CommerceCursor = null, CalendarCursor = null
    };
    var plan = Domain.Calculate(workshop, from, to);
    if (user.IsInRole("staff"))
    {
        static Sheet? Hide(Sheet? sheet) => sheet is null ? null : sheet with { Cost = 0 };
        workshop = workshop with
        {
            Ingredients = workshop.Ingredients.Select(i => i with { PackPrice = 0 }).ToList(),
            Owners = workshop.Owners.Select(Domain.MaskContact).ToList(),
            Catalog = [], Receipts = [],
            CommerceOrders = workshop.CommerceOrders.Select(Domain.StaffOrder).ToList(),
            ProductionRuns = workshop.ProductionRuns.Select(r => r with { Completion = Hide(r.Completion) }).ToList(),
            Products = workshop.Products.Select(p => p with { Price = 0 }).ToList(),
            Shipments = workshop.Shipments.Select(s => s with { UnitPrice = 0 }).ToList(),
            Tasks = workshop.Tasks.Where(Domain.StaffTask).ToList(),
            Purchases = workshop.Purchases.Select(Purchasing.HidePrice).ToList(),
            DefaultClassPrice = 0,
            Bookings = workshop.Bookings.Select(b => b with { Price = 0, Completion = Hide(b.Completion) }).ToList(),
            Batches = workshop.Batches.Select(b => b with { Completion = Hide(b.Completion) }).ToList()
        };
        plan = plan with
        {
            Cost = 0, Amount = 0, Sheets = plan.Sheets.Select(s => Hide(s)!).ToList(),
            PurchaseLines = plan.PurchaseLines.Select(Purchasing.HidePrice).ToList(), SupplierTotals = [],
            Needs = plan.Needs.Select(n => n with { Amount = 0 }).ToList()
        };
    }
    var recipeCosts = Domain.RecipeCosts(workshop);
    var recipeWeights = Domain.RecipeWeights(workshop);
    var earlier = Domain.Forecast(workshop,from,to);
    var reserved = Domain.Reserved(workshop);
    var used = reserved.ToDictionary(r => r.IngredientId, r => r.Grams);
    var lowStock = workshop.Ingredients.Where(i => i.Stock + i.Incoming < i.Safety + used.GetValueOrDefault(i.Id))
        .Select(i => i.Id).ToArray();
    var stockouts = Domain.Stockouts(workshop);
    var expiring = Domain.Expiring(workshop, date);
    var alerts = Domain.Alerts(workshop, date, role, stockouts, expiring);
    return Results.Ok(new { revision, today, workshop, plan, recipeCosts, recipeWeights, expiring, alerts,
        earlier, reserved, lowStock, stockouts, role,
        purchaseLimit=user.IsInRole("staff")?0:purchaseLimit });
});
api.MapGet("/audit", (Store store) => store.Audit()).RequireAuthorization(p => p.RequireRole("owner","admin"));
api.MapGet("/dogs/{id}/history", async (Store store, string id) =>
    Domain.DogHistory((await store.Read()).Workshop, id));
api.MapGet("/recipes/{id}/nutrition", async (Store store, string id, int version, decimal? scale, decimal? feed) =>
    Domain.RecipeNutrition((await store.Read()).Workshop, id, version, scale ?? 1, feed));
api.MapGet("/bookings/{id}/nutrition", async (Store store, string id, decimal? feed) =>
    Domain.BookingNutrition((await store.Read()).Workshop, id, feed));
api.MapGet("/catalog/history", async (Store store, string ingredientId) =>
{
    var (_, w) = await store.Read();
    if (!w.Ingredients.Any(i => i.Id == ingredientId)) throw new ArgumentException("재료를 확인해 주세요.");
    return w.PriceHistory.Where(h => h.IngredientId == ingredientId);
}).RequireAuthorization(p => p.RequireRole("owner", "admin"));
api.MapPost("/receipts/preview", async (Store store, IReceiptReader reader, JsonElement body) =>
{
    var (revision, w) = await store.Read();
    return Domain.PreviewReceipt(w, revision, reader.Read(body));
}).RequireAuthorization(p => p.RequireRole("owner", "admin"));
api.MapGet("/integrations", async (Store store, IntegrationSync sync) => sync.Status((await store.Read()).Workshop))
    .RequireAuthorization(p => p.RequireRole("owner", "admin"));
api.MapGet("/production/preview", async (Store store, TimeProvider clock, ClaimsPrincipal user,
    string? runId, string? startDate, string? items) =>
    Domain.PreviewRun((await store.Read()).Workshop, Domain.KoreanDay(clock), runId, startDate, items, user.IsInRole("staff")));
api.MapGet("/production/monthly", async (Store store, string month) =>
    Domain.Monthly((await store.Read()).Workshop, month));
api.MapGet("/reports/settlement", async (Store store, string from, string to) =>
    Domain.Settlement((await store.Read()).Workshop, from, to)).RequireAuthorization(p => p.RequireRole("owner", "admin"));
api.MapGet("/reports/monthly", async (Store store, string month) =>
    Domain.Report((await store.Read()).Workshop, month)).RequireAuthorization(p => p.RequireRole("owner", "admin"));
api.MapGet("/stock/history", async (Store store, string? ingredientId, int? limit) =>
{
    if (limit is < 1 or > 500) throw new ArgumentException("조회 건수는 1~500 사이로 입력해 주세요.");
    var (_, workshop) = await store.Read();
    return workshop.StockMovements.Where(m => ingredientId == null || m.IngredientId == ingredientId).Take(limit ?? 100);
}).RequireAuthorization(p => p.RequireRole("owner","staff","admin"));

foreach (var action in new[] { "consultations","consultations/{id}/summarize", "bookings","batches","dogs","recipes","ingredients","stock",
    "owners","owners/{id}/split","owners/{id}/merge","settings",
    "tasks","tasks/{id}/complete","tasks/{id}/reopen","tasks/{id}/cancel",
    "products","production/targets","mock/orders/{id}/ship", "daynotes","daynotes/{id}/delete",
    "production/runs", "production/runs/{id}/cancel", "production/runs/{id}/complete",
    "commerce/orders/{id}/confirm","commerce/orders/{id}/invoice",
    "purchases","purchases/{id}/approve","purchases/{id}/cancel","catalog","receipts/confirm",
    "bookings/{id}/complete","bookings/{id}/cancel","batches/{id}/complete","batches/{id}/cancel" })
{
    var ownerAction = action is "owners" or "owners/{id}/split" or "owners/{id}/merge";
    var endpoint = api.MapPost("/" + action, async (HttpContext ctx, Store store, ISummarizer summarizer,
        IReceiptReader reader, TimeProvider clock, JsonElement body) =>
    {
        if (ctx.Request.Headers.TryGetValue("X-Mungs-Role",out var expectedRole)
            && ctx.User.FindFirstValue(ClaimTypes.Role) != expectedRole.ToString())
            return Results.Conflict(new { message="다른 창에서 계정이 변경됐어요." });
        if (readOnlyOrders && action is "commerce/orders/{id}/confirm" or "commerce/orders/{id}/invoice" or "mock/orders/{id}/ship")
            return Results.BadRequest(new { message = "주문 처리는 스마트스토어에서 진행해 주세요." });
        if (body.ValueKind != JsonValueKind.Object ||
            !body.TryGetProperty("revision",out var rev) || rev.ValueKind != JsonValueKind.Number ||
            !rev.TryGetInt32(out var revision) || revision < 1 ||
            !body.TryGetProperty("requestId",out var key) || key.ValueKind != JsonValueKind.String)
            return Results.BadRequest(new { message = "버전과 요청 번호가 필요합니다." });
        var path = action.Replace("{id}", ctx.Request.RouteValues["id"]?.ToString());
        try
        {
            var actor = ctx.User.Identity!.Name!;
            var receipt = ownerAction ? Domain.OwnerReceipt(body, action != "owners") : body;
            var result = await store.Change(revision, key.GetString()!, actor, path, receipt,
                workshop => action.Split('/')[0] switch
                {
                    "tasks" => Domain.ChangeTask(workshop, path, body, actor, ctx.User.FindFirstValue(ClaimTypes.Role)!, clock.GetUtcNow()),
                    "commerce" => Domain.CommerceAction(workshop, path, body, clock.GetUtcNow()),
                    "ingredients" => Domain.ApplyIngredient(workshop, body, actor, clock.GetUtcNow()),
                    "consultations" => Consultations.Change(workshop, path, body, actor, summarizer),
                    "purchases" => Purchasing.Change(workshop, path, body, actor, purchaseLimit),
                    "receipts" => Domain.ConfirmReceipt(workshop, revision, body, reader, actor, clock.GetUtcNow()),
                    _ => Domain.Apply(workshop, path, body, actor, Domain.KoreanDay(clock), clock.GetUtcNow(), ctx.User.IsInRole("staff"))
                });
            return Results.Ok(new { revision = result });
        }
        catch (InvalidOperationException ex) { return Results.Conflict(new { message = ex.Message }); }
        catch (UnauthorizedAccessException ex) when (action.StartsWith("tasks", StringComparison.Ordinal))
        {
            return Results.Json(new { message = ex.Message }, statusCode: 403);
        }
    });
    if (ownerAction || action is "settings" or "recipes" or "ingredients" or "products" or "production/targets" or "catalog" or "receipts/confirm"
        or "purchases/{id}/approve" or "purchases/{id}/cancel")
        endpoint.RequireAuthorization(p => p.RequireRole("owner","admin"));
}

app.Run();
static bool ValidDate(string s) => DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
public partial class Program { }
