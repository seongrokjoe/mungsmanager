using System.Net.Http.Json;
using System.Text.Json;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    [Fact]
    public async Task MockDataAndAssistantArePrivateAndReadOnly()
    {
        using var guest = host.CreateClient();
        using var staff = await SignedIn("staff");
        foreach (var url in new[] { "/api/mock/calendar", "/api/mock/store" })
        {
            await Check(await guest.GetAsync(url), Unauthorized);
            await Check(await staff.GetAsync(url), OK);
        }
        var store = await staff.GetFromJsonAsync<JsonElement>("/api/mock/store");
        Assert.Equal(4,store.GetProperty("orders").GetArrayLength());
        const string path="/api/assistant";
        var body=new {text="닭가슴살 두 팩 입고됐어."};
        await Check(await guest.PostAsJsonAsync(path,body),Unauthorized);
        var result = await staff.PostAsJsonAsync(path,body);
        await Check(result,OK);
        var answer = await result.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2000,answer.GetProperty("preview").GetProperty("grams").GetDecimal());
        Assert.Equal(1,(await Read(staff)).Revision);
        var costs = await staff.PostAsJsonAsync(path,new {text="이번 주 장보기"});
        Assert.DoesNotContain("원",(await costs.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("text").GetString()!);
    }

    [Fact]
    public async Task WrongActiveRoleCannotSubmitAnOldForm()
    {
        using var client = await SignedIn();
        client.DefaultRequestHeaders.Add("X-Mungs-Role","staff");
        await Check(await client.PostAsJsonAsync("/api/stock", Receive(1,"other-role")),Conflict);
        var state = await client.GetFromJsonAsync<JsonElement>("/api/state");
        Assert.Equal("owner",state.GetProperty("role").GetString());
        Assert.Contains(state.GetProperty("lowStock").EnumerateArray(),x=>x.GetString()=="chicken");
        Assert.Equal(1,state.GetProperty("revision").GetInt32());
    }

    [Fact]
    public async Task RejectUnknownHostAndCrossOriginWrites()
    {
        using var client = await SignedIn();
        using var post = new HttpRequestMessage(HttpMethod.Post,"/api/stock");
        post.Headers.Add("Origin","https://outside.invalid");
        post.Content = JsonContent.Create(new {revision=1,requestId="foreign",kind="count",ingredientId="chicken",grams=0});
        await Check(await client.SendAsync(post),Forbidden);
        Assert.Equal(1,(await Read(client)).Revision);
        using var request = new HttpRequestMessage(HttpMethod.Get, "/phone");
        request.Headers.Host="outside.invalid";
        Assert.Equal(Forbidden,(await client.SendAsync(request)).StatusCode);
        Assert.Equal(Forbidden,(await client.PostAsJsonAsync("/connect",new {value="invalid"})).StatusCode);
    }
}
