using System.Security.Claims;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.RateLimiting;

namespace Mungs;

public static class AuthSetup
{
    private static string Scheme(bool production) =>
        production ? "MungsProduction" : CookieAuthenticationDefaults.AuthenticationScheme;

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    private record Login(string? Role, string? Pin);

    public static void AddAuth(WebApplicationBuilder builder)
    {
        var production = builder.Environment.IsProduction();
        var scheme = Scheme(production);
        builder.Services.AddAuthentication(scheme).AddCookie(scheme, options =>
        {
            options.Cookie.Name = production ? "mungs.production" : "mungs.demo";
            options.Cookie.Path = "/api";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.Cookie.SecurePolicy = production ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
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

    public static void MapAuth(WebApplication app, LoginAccess access)
    {
        app.UseRateLimiter();
        app.MapPost("/api/login", async (Login login, HttpContext context) =>
        {
            var result = access.Check(context.Connection.RemoteIpAddress?.ToString() ?? "local", login.Role, login.Pin);
            if (result == LoginResult.Blocked)
            {
                context.Response.Headers.RetryAfter = "60";
                return Results.Json(new { message = "로그인 실패가 반복됐습니다. 1분 후 다시 시도해 주세요." }, statusCode: 429);
            }
            if (result != LoginResult.Success)
                return Results.Json(new { message = "계정과 PIN을 확인해 주세요." }, statusCode: 401);

            var role = login.Role!;
            var name = access.Name(role);
            var scheme = Scheme(access.Production);
            var identity = new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, role),
                new Claim(ClaimTypes.Role, role),
                new Claim(ClaimTypes.Name, name)
            ], scheme);
            await context.SignInAsync(scheme, new ClaimsPrincipal(identity));
            return Results.Ok(new { role, name });
        }).AllowAnonymous().RequireRateLimiting("login");

        app.MapGet("/api/session", (ClaimsPrincipal user) => Results.Ok(new
        {
            role = user.FindFirstValue(ClaimTypes.Role),
            name = user.Identity!.Name
        })).RequireAuthorization();

        app.MapPost("/api/logout", async (HttpContext context) =>
        {
            await context.SignOutAsync(Scheme(access.Production));
            return Results.Ok(new { });
        }).RequireAuthorization();
    }
}
