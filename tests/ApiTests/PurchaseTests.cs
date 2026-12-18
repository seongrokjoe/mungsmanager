using System.Net.Http.Json;
using System.Text.Json;
using Mungs;
using static System.Net.HttpStatusCode;

namespace ApiTests;

public sealed partial class WorkshopApiTests
{
    [Fact]
    public async Task StaffRequestsOwnerVerifiesAndIncomingIsCountedOnce()
    {
        using var staff=await SignedIn("staff");
        using var owner=await SignedIn();
        var day=(await Read(staff)).Today;
        var request = new {revision=1,requestId="buy",from=day,to=day,amount=1,lines=Array.Empty<int>()};
        await Check(await staff.PostAsJsonAsync("/api/purchases",request), OK);
        await Check(await staff.PostAsJsonAsync("/api/purchases",request), OK);
        var view=Assert.Single((await Read(staff)).Workshop.Purchases);
        Assert.Equal(0,view.Amount);
        Assert.All(view.Lines,l=>Assert.Equal(0,l.PackPrice));
        var data=await Read(owner);
        var purchase=Assert.Single(data.Workshop.Purchases);
        Assert.Equal("직원",purchase.Actor);
        Assert.Equal(28400,purchase.Amount);
        Assert.Equal(2,purchase.Lines.Count);
        await Check(await staff.PostAsJsonAsync("/api/purchases",new {revision=2,requestId="dup",from=day,to=day}),BadRequest);
        var path="/api/purchases/"+purchase.Id;
        var approve=new {revision=2,requestId="approve"};
        await Check(await staff.PostAsJsonAsync(path+"/approve",approve),Forbidden);
        await Check(await staff.PostAsJsonAsync(path+"/cancel",approve),Forbidden);
        await Check(await owner.PostAsJsonAsync(path+"/approve",approve),OK);
        await Check(await owner.PostAsJsonAsync(path+"/approve",approve),OK);
        var done=await Read(owner);
        Assert.Equal(3,done.Revision);
        Assert.Equal("Completed",done.Workshop.Purchases.Single().Status);
        Assert.Equal(0,done.Plan.Amount);
        Assert.Equal(500,done.Workshop.Ingredients.First(i=>i.Id=="beef").Incoming);
        Assert.Equal(400,done.Workshop.Ingredients.First(i=>i.Id=="beef").Stock);
        await Check(await owner.PostAsJsonAsync(path+"/approve",new {revision=3,requestId="again"}),BadRequest);
    }

    [Fact]
    public async Task StaleQuotesRequireCancellationAndRecalculation()
    {
        using var admin=await SignedIn("admin");
        var day=(await Read(admin)).Today;
        await Check(await admin.PostAsJsonAsync("/api/purchases",new{revision=1,requestId="q",from=day,to=day}),OK);
        var id=(await Read(admin)).Workshop.Purchases.Single().Id;
        await Check(await admin.PostAsJsonAsync("/api/stock",new{revision=2,requestId="stock",ingredientId="beef",kind="receive",grams=500}),OK);
        var path="/api/purchases/"+id;
        await Check(await admin.PostAsJsonAsync(path+"/approve",new{revision=3,requestId="approve"}),BadRequest);
        await Check(await admin.PostAsJsonAsync(path+"/cancel",new{revision=3,requestId="cancel"}),OK);
        var after=await Read(admin);
        Assert.Equal("Cancelled",after.Workshop.Purchases.Single().Status);
        Assert.Equal(3500,after.Plan.Amount);
    }

    [Fact]
    public void LimitIsEnforcedOnServerWithoutChangingInventory()
    {
        var w=LegacySeed.Create(Seed.Today);
        var date=Seed.Today.ToString("yyyy-MM-dd");
        var body=JsonSerializer.SerializeToElement(new{from=date,to=date});
        var next=Purchasing.Change(w,"purchases",body,"직원",100);
        var path="purchases/"+next.Purchases.Single().Id+"/approve";
        Assert.Throws<ArgumentException>(()=>Purchasing.Change(next,path,body,"대표",100));
        Assert.Equal(w.Ingredients,next.Ingredients);
        Assert.Equal("ApprovalRequired",next.Purchases.Single().Status);
    }
}
