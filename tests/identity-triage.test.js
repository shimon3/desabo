import test from "node:test";
import assert from "node:assert/strict";
import "../identity.js";
import "../identity-import.js";
import "../identity-assist.js";
import "../identity-triage.js";
const I=globalThis.DesaboIdentity,B=globalThis.DesaboIdentityTriage,C=globalThis.DesaboIdentityImport;
const record=(s,domain,mailbox="one@example.com")=>I.putEvidence(s,{mailbox,domain,provider:"gmail",subject:"Verify your email",date:1234});
test("bulk triage works without CSV, leaves candidate stage, other mailboxes and undecided records unchanged",()=>{
  const s=I.fresh(),a=record(s,"a.example"),b=record(s,"b.example"),c=record(s,"c.example"),other=record(s,"a.example","two@example.com");
  const before=JSON.stringify(s),result=B.apply(s,[a.id,b.id,c.id],[{id:a.id,action:"reviewClosure"},{id:b.id,action:"keep"}],123456);
  assert.equal(JSON.stringify(s),before);
  assert.equal(result.count,2);
  assert.deepEqual(result.counts,{keep:1,reviewClosure:1,reviewBilling:0});
  assert.equal(result.state.records[a.id].action,"reviewClosure");
  assert.equal(result.state.records[a.id].stage,"candidate");
  assert.equal(result.state.records[b.id].action,"keep");
  assert.equal(result.state.records[b.id].stage,"candidate");
  assert.deepEqual(result.state.records[c.id],c);
  assert.deepEqual(result.state.records[other.id],other);
  assert.equal(B.eligible(result.state.records[a.id]),false,"Saved local choices must be protected");
  assert.equal(C.untouched(result.state.records[a.id]),false);
  assert.equal(I.load({getItem:()=>JSON.stringify(result.state)}).records[a.id].action,"reviewClosure");
  assert.match(I.csv(Object.values(result.state.records)),/"reviewClosure"/);
});
test("bulk triage protects critical services, prior actions, critical recommendations and manually reviewed candidates",()=>{
  const s=I.fresh(),normal=record(s,"normal.example"),github=record(s,"github.com"),secure=record(s,"secure.example"),critical=record(s,"critical.example"),rated=record(s,"rated.example"),edited=record(s,"edited.example"),checked=record(s,"checked.example");
  secure.recommendation={category:"secure",action:"secure",priority:"high"};
  critical.priority="critical";
  rated.recommendation={category:"review",action:"review",priority:"critical"};
  I.plan(s,edited.id,{name:edited.name,action:"keep",stage:"candidate",priority:"normal"});
  checked.checks=["billing"];
  assert.equal(B.eligible(normal),true);
  for(const r of [github,secure,critical,rated,edited,checked]){
    assert.equal(B.eligible(r),false);
    const before=JSON.stringify(s);
    assert.throws(()=>B.apply(s,[normal.id,r.id],[{id:normal.id,action:"keep"}]),/protected/);
    assert.equal(JSON.stringify(s),before);
  }
});
test("triage rejects out-of-view, duplicated, destructive or forged actions atomically",()=>{
  const s=I.fresh(),a=record(s,"a.example"),b=record(s,"b.example");
  const before=JSON.stringify(s);
  for(const invalid of [
    [{id:b.id,action:"keep"}],
    [{id:a.id,action:"keep"},{id:a.id,action:"reviewClosure"}],
    [{id:a.id,action:"delete"}],
    [{id:a.id,action:"cancelSubscription"}],
    [{id:a.id,action:"ignore"}],
    [{id:a.id,action:"migrate"}],
    [{id:a.id,action:"complete"}],
    [{id:"__proto__",action:"keep"}],
    []
  ]){
    assert.throws(()=>B.apply(s,[a.id],invalid));assert.equal(JSON.stringify(s),before);
  }
  assert.throws(()=>B.apply(s,[a.id,a.id],[{id:a.id,action:"keep"}]));
  assert.throws(()=>B.apply(s,[a.id,"missing"],[{id:a.id,action:"keep"}]));
});
test("review-only billing and closure actions cannot be marked requested or complete",()=>{
  const s=I.fresh(),a=record(s,"a.example");
  for(const action of ["reviewClosure","reviewBilling"]){
    for(const stage of ["requested","complete"])assert.throws(()=>I.plan(s,a.id,{name:a.name,priority:"normal",action,stage,confirmed:true}));
  }
  const next=B.apply(s,[a.id],[{id:a.id,action:"reviewBilling"}],42).state;
  assert.equal(next.records[a.id].stage,"candidate");
  assert.equal(I.load({getItem:()=>JSON.stringify(next)}).records[a.id].action,"reviewBilling");
});
