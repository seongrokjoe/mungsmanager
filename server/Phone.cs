using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using QRCoder;

namespace Mungs;

// Pair synthetic demo clients on private interfaces only. Never expose real records via HTTP.
public static class Phone
{
    public record Token(string Value);
    private const string Cookie = "mungs.paired";
    private static string Secret() => Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
    private static bool Private(IPAddress ip)
    {
        if (ip.AddressFamily != AddressFamily.InterNetwork) return false;
        var b = ip.GetAddressBytes();
        return b[0]==10 || (b[0]==192 && b[1]==168) || (b[0]==172 && b[1] is >=16 and <=31)
            || (b[0]==100 && b[1] is >=64 and <128);
    }

    // 프록시가 전달한 IP 헤더로는 기기 연결을 생략할 수 없다.
    public static void UseTailnet(WebApplication app)
    {
        var host = app.Configuration["MUNGS_TAILNET_HOST"]?.Trim().TrimEnd('.');
        if (string.IsNullOrEmpty(host) || Uri.CheckHostName(host) != UriHostNameType.Dns) return;
        app.Use(async (ctx, next) =>
        {
            if (string.Equals(ctx.Request.Host.Host, host, StringComparison.OrdinalIgnoreCase))
            {
                if (ctx.Connection.RemoteIpAddress is not { } ip || !IPAddress.IsLoopback(ip)
                    || ctx.Request.Host.Port is not (null or 443) || ctx.Request.Path.StartsWithSegments("/phone"))
                {
                    ctx.Response.StatusCode = 403;
                    return;
                }
                ctx.Request.Scheme = "https";
                ctx.Request.Host = new HostString(host);
                ctx.Items[Tailnet] = true;
            }
            await next();
        });
    }

    private static readonly object Tailnet = new();

    public static void Setup(WebApplication app)
    {
        var ips = (app.Configuration["MUNGS_PHONE_IPS"] ?? "").Split(',',StringSplitOptions.RemoveEmptyEntries)
            .Select(IPAddress.Parse).Where(Private).ToArray();
        var ticket = new Dictionary<string, DateTimeOffset>();
        var clients = new Dictionary<string, DateTimeOffset>();
        var gate = new object();
        static bool Local(HttpContext c) =>
            (c.Connection.RemoteIpAddress == null || IPAddress.IsLoopback(c.Connection.RemoteIpAddress)) &&
            c.Request.Host.Host is "127.0.0.1" or "localhost" or "[::1]";

        app.Use(async (ctx, next) =>
        {
            if (!Local(ctx) && !ctx.Items.ContainsKey(Tailnet))
            {
                var remote = ctx.Connection.RemoteIpAddress;
                var host = ctx.Request.Host.Host;
                if (remote == null || !Private(remote.MapToIPv4()) || !ips.Any(ip=>ip.ToString()==host))
                {
                    ctx.Response.StatusCode = 403;
                    return;
                }
                var path=ctx.Request.Path;
                if (HttpMethods.IsGet(ctx.Request.Method) && path == "/api/health")
                {
                    await next();
                    return;
                }
                bool connected;
                lock (gate)
                    connected = clients.TryGetValue(ctx.Request.Cookies[Cookie]??"", out var expiry) && expiry>DateTimeOffset.UtcNow;
                if (path.StartsWithSegments("/phone") || (!connected && path!="/connect" && path!="/connect.js"))
                {
                    ctx.Response.StatusCode=403;
                    if (HttpMethods.IsGet(ctx.Request.Method) && ctx.Request.Headers.Accept.ToString().Contains("text/html"))
                    {
                        ctx.Response.ContentType = "text/html; charset=utf-8";
                        await ctx.Response.WriteAsync(Page("<h1>PC에 다시 연결해 주세요</h1><p>Mungs를 실행한 PC에서 ‘휴대폰 연결’을 열고 새 QR을 스캔하세요.<br>서버를 다시 시작했거나 연결 후 12시간이 지나면 새 코드가 필요해요.</p>"));
                        return;
                    }
                    await ctx.Response.WriteAsJsonAsync(new { message="PC에서 휴대폰 연결 QR을 다시 스캔해 주세요." });
                    return;
                }
            }
            await next();
        });

        app.MapGet("/phone", (HttpContext c) =>
        {
            var cards = ips.Length == 0 ? "<p>연결할 사설 네트워크가 없어요. Wi-Fi 연결 후 Start.cmd를 다시 실행해 주세요.</p>"
                : string.Join("",ips.Select((ip,i)=>$"""
                    <article><h2>{(ip.GetAddressBytes()[0]==100?"Tailscale":"같은 Wi-Fi")}</h2>
                    <img width="220" height="220" alt="휴대폰 연결 코드" src="/phone/qr/{i}"><p>{ip}</p></article>
                    """));
            return Results.Content(Page($"""
                <h1>휴대폰으로 열기</h1><p>PC와 같은 네트워크에서 아이폰 카메라로 코드를 스캔해 주세요.<br>열린 화면에서 체험 계정을 선택하면 됩니다.</p>
                <div>{cards}</div>
                <p>코드는 10분 동안 한 번만 사용할 수 있어요. <a href="/phone">새 코드 받기</a></p>
                <small>가상 데이터 전용 · 신뢰하는 네트워크에서만 이용하세요.<br>연결이 막히면 PC 방화벽과 기기 간 통신 설정을 확인해 주세요.</small>
                <p><a href="/">공방으로 돌아가기</a></p>
                """), "text/html; charset=utf-8");
        });
        app.MapGet("/phone/qr/{index:int}", (HttpContext ctx,int index) =>
        {
            if (index<0 || index>=ips.Length) return Results.NotFound();
            var key=Secret();
            lock(gate)
            {
                foreach(var id in ticket.Where(k=>k.Value<=DateTimeOffset.UtcNow).Select(k=>k.Key).ToList())ticket.Remove(id);
                if(ticket.Count>=40)ticket.Remove(ticket.Keys.First());
                ticket[key]=DateTimeOffset.UtcNow.AddMinutes(10);
            }
            var url = $"http://{ips[index]}:{ctx.Connection.LocalPort}/connect#{key}";
            using var data=QRCodeGenerator.GenerateQrCode(url,QRCodeGenerator.ECCLevel.M);
            using var png=new PngByteQRCode(data);
            return Results.File(png.GetGraphic(8),"image/png");
        });
        app.MapGet("/connect",()=>Results.Content(Page("""
            <h1>MungsManager</h1><p id="result">PC에 연결 중입니다…</p><script src="/connect.js"></script>
            """),"text/html; charset=utf-8"));
        app.MapGet("/connect.js",()=>Results.Text("""
            (async()=>{
              const value=location.hash.slice(1);
              history.replaceState(null,'','/connect');
              try{
                const r=await fetch('/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({value})});
                if(r.ok){location.replace('/');return}
              }catch{}
              document.querySelector('#result').textContent='PC에서 새 QR을 발급해 다시 스캔해 주세요.';
            })()
            ""","text/javascript"));
        app.MapPost("/connect",(HttpContext ctx,Token input)=>{
            string token=Secret();
            lock(gate)
            {
                if(!ticket.Remove(input.Value??"",out var end)||end<=DateTimeOffset.UtcNow)return Results.StatusCode(403);
                foreach(var id in clients.Where(k=>k.Value<=DateTimeOffset.UtcNow).Select(k=>k.Key).ToList())clients.Remove(id);
                clients[token]=DateTimeOffset.UtcNow.AddHours(12);
            }
            ctx.Response.Cookies.Append(Cookie,token,new CookieOptions{HttpOnly=true,SameSite=SameSiteMode.Lax,Path="/",MaxAge=TimeSpan.FromHours(12)});
            return Results.Ok();
        });
    }

    private static string Page(string html)=>"""
        <!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Mungs · 휴대폰 연결</title><style>
        body{background:#f7f8f4;color:#173c32;text-align:center;font:16px/1.7 system-ui,sans-serif;word-break:keep-all;margin:6vh auto;padding:20px}
        div{display:flex;justify-content:center;gap:18px;flex-wrap:wrap;margin:28px auto} article{border-radius:24px;background:white;padding:20px 30px}
        h1{letter-spacing:-1.3px}h2{font-size:19px;margin:4px}p{color:#456459}a{color:#137159;font-weight:700}small{color:#65736e}
        </style><body>
        """ + html + "</body></html>";
}
