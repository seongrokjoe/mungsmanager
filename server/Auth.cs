using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.RateLimiting;

namespace Mungs;

public static class AuthSetup
{
    private const string Scheme = CookieAuthenticationDefaults.AuthenticationScheme;

    // Demo identities for the synthetic workshop. Replace before using real records.
    private static readonly Dictionary<string, (string Name, string Pin)> Accounts = new()
    {
        ["owner"] = ("대표", "1111"),
        ["staff"] = ("직원", "2222"),
        ["admin"] = ("관리자", "3333")
    };

    private record Login(string? Role, string? Pin);

    public static void AddAuth(WebApplicationBuilder builder)
    {
        builder.Services.AddAuthentication(Scheme).AddCookie(options =>
        {
            options.Cookie.Name = "mungs.demo";
            options.Cookie.Path = "/api";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            options.ExpireTimeSpan = TimeSpan.FromHours(12);
            options.SlidingExpiration = false;
            options.Events.OnRedirectToLogin = context =>
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return context.Response.WriteAsJsonAsync(new { message = "다시 로그인해 주세요." });
            };
            options.Events.OnRedirectToAccessDenied = context =>
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return context.Response.WriteAsJsonAsync(new { message = "이 작업을 수행할 권한이 없습니다." });
            };
        });
        builder.Services.AddAuthorization();
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.OnRejected = async (context, token) =>
                await context.HttpContext.Response.WriteAsJsonAsync(
                    new { message = "로그인 시도가 많습니다. 1분 후 다시 시도해 주세요." }, token);
            options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
                context.Connection.RemoteIpAddress?.ToString() ?? "local",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 15, Window = TimeSpan.FromMinutes(1) }));
        });
    }

    public static void MapAuth(WebApplication app)
    {
        app.UseRateLimiter();
        app.MapPost("/api/login", async (Login login, HttpContext context) =>
        {
            if (login.Role is null || !Accounts.TryGetValue(login.Role, out var account) ||
                account.Pin != login.Pin)
                return Results.Json(new { message = "계정과 PIN을 확인해 주세요." }, statusCode: 401);

            var identity = new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, login.Role),
                new Claim(ClaimTypes.Role, login.Role),
                new Claim(ClaimTypes.Name, account.Name)
            ], Scheme);
            await context.SignInAsync(Scheme, new ClaimsPrincipal(identity));
            return Results.Ok(new { role = login.Role, name = account.Name });
        }).AllowAnonymous().RequireRateLimiting("login");

        app.MapGet("/api/session", (ClaimsPrincipal user) => Results.Ok(new
        {
            role = user.FindFirstValue(ClaimTypes.Role),
            name = user.Identity!.Name
        })).RequireAuthorization();

        app.MapPost("/api/logout", async (HttpContext context) =>
        {
            await context.SignOutAsync(Scheme);
            return Results.Ok(new { });
        }).RequireAuthorization();
    }
}
