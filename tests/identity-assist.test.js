import test from "node:test";
import assert from "node:assert/strict";
import "../identity.js";
import "../identity-assist.js";
const I=globalThis.DesaboIdentity,A=globalThis.DesaboIdentityAssist;
const fixture=(domain,mailbox="one@example.com",stage="candidate")=>({id:mailbox+"|"+domain,domain,mailbox,stage});
test("directory matches exact aliases and never derives URLs from email domains or CSV labels",()=>{
  assert.equal(A.find("notify.cloudflare.com").name,"Cloudflare");
  assert.equal(A.find("SENDPULSE.COM").name,"SendPulse");
  for(const d of ["sendpulse.com.evil.example","evil.sendpulse.com","https://sendpulse.com","sendpulse.com@bad.example","constructor","__proto__","unlisted.example"]) {
    assert.equal(A.find(d),null);assert.deepEqual(A.links(d,"migrate"),[]);
  }
  assert.ok(Object.isFrozen(A.find("github.com")));
  assert.ok(Object.isFrozen(A.find("github.com").domains));
  for(const s of A.directory)for(const {url} of A.links(s.domains[0],"migrate")){
    const u=new URL(url);
    assert.equal(u.protocol,"https:");assert.equal(u.username+u.password+u.search+u.hash,"");
  }
  assert.match(A.links("github.com","migrate").find(l=>l.kind==="guide").url,/changing-your-primary-email-address/);
  assert.match(A.links("sendpulse.com","cancelSubscription").find(l=>l.kind==="billing").url,/service-subscriptions/);
});
test("potential groups keep distinct mailboxes, ignore lookalikes and never change records",()=>{
  const list=[fixture("cloudflare.com"),fixture("notify.cloudflare.com"),fixture("em1.cloudflare.com","two@example.com"),fixture("fake.cloudflare.com"),fixture("github.com")];
  const before=JSON.stringify(list), gs=A.groups(list);
  assert.equal(gs.length,1);assert.equal(gs[0].records.length,2);
  assert.equal(gs[0].mailbox,"one@example.com");assert.equal(JSON.stringify(list),before);
});
test("guided queue respects view order, skips completed and dismissed records, does not wrap",()=>{
  const list=[fixture("a.example","one@example.com","complete"),fixture("b.example"),fixture("c.example","one@example.com","dismissed"),fixture("d.example")];
  assert.equal(A.next(list),list[1]);assert.equal(A.next(list,list[1].id),list[3]);assert.equal(A.next(list,list[3].id),null);
  assert.equal(A.next([list[0],list[2]]),null);
});
test("subscription cancellation is independent of account closure and requires billing verification and confirmation",()=>{
  const s=I.fresh(),r=I.addManual(s,{domain:"sendpulse.com",mailbox:"one@example.com",name:"SendPulse"});
  const v={name:r.name,action:"cancelSubscription",stage:"planned",priority:"normal"};
  I.plan(s,r.id,v);assert.equal(r.action,"cancelSubscription");assert.equal(r.stage,"planned");
  assert.throws(()=>I.plan(s,r.id,{...v,stage:"complete",confirmed:true}),/billing/);
  assert.throws(()=>I.plan(s,r.id,{...v,stage:"complete",checks:["billing"]}),/confirmation/);
  I.plan(s,r.id,{...v,stage:"complete",confirmed:true,checks:["billing"]});
  assert.equal(r.stage,"complete");assert.equal(r.action,"cancelSubscription");
  const reloaded=I.load({getItem:()=>JSON.stringify(s)});
  assert.equal(reloaded.records[r.id].action,"cancelSubscription");
  assert.match(I.csv([r]),/"cancelSubscription"/);
});
