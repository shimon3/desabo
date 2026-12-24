import test from "node:test";
import assert from "node:assert/strict";
import "../identity.js";
const I = globalThis.DesaboIdentity;
const msg = (overrides={})=>({mailbox:"me@example.com",from:"notify@service.example",subject:"Verify your email 123456",provider:"gmail",date:42,...overrides});
const manual = s=>I.addManual(s,{name:"Service",domain:"service.example",mailbox:"me@example.com"});
const plan = (overrides={})=>({name:"Service",action:"migrate",stage:"planned",priority:"high",target:"new@example.com",due:"2027-01-04",...overrides});
test("classifies EN, FR, HE subjects but excludes marketing",()=>{
  assert.equal(I.classify("Verify your email 123456"),"verification");
  assert.equal(I.classify("Alerte de sécurité"),"security");
  assert.equal(I.classify("אישור הרשמה"),"verification");
  assert.equal(I.classify("Invoice #123"),"billing");
  assert.equal(I.classify("Bienvenue chez Example"),"registration");
  assert.equal(I.classify("Welcome to our newsletter"),null);
  assert.equal(I.classify("Daily deals"),null);
});
test("deduplicates evidence, keeps distinct mailboxes, never persists subject/OTP",()=>{
  const s=I.fresh();
  I.putEvidence(s,msg());I.putEvidence(s,msg({date:10}));
  I.putEvidence(s,msg({subject:"Security alert",date:50}));
  I.putEvidence(s,msg({mailbox:"other@example.com"}));
  assert.equal(Object.keys(s.records).length,2);
  const r=s.records["me@example.com|service.example"];
  assert.deepEqual(r.evidence,["verification","security"]);assert.equal(r.lastSeen,50);assert.equal(r.priority,"high");
  assert.ok(!JSON.stringify(s).includes("123456"));assert.ok(!JSON.stringify(s).includes("notify@"));
});
test("uses exact domain instead of merging unrelated mail senders",()=>{
  const s=I.fresh(); I.putEvidence(s,msg()); I.putEvidence(s,msg({from:"a@other.service.example"}));
  assert.equal(Object.keys(s.records).length,2);
});
test("manual addition confirms candidate without discarding evidence",()=>{
  const s=I.fresh(); I.putEvidence(s,msg());const r=manual(s);
  assert.equal(r.stage,"confirmed");assert.deepEqual(r.evidence,["verification","manual"]);
});
test("migration must use different valid address",()=>{
  const s=I.fresh(),r=manual(s);
  assert.throws(()=>I.plan(s,r.id,plan({target:r.mailbox})),/target/);
  assert.throws(()=>I.plan(s,r.id,plan({target:"invalid"})),/target/);
  assert.equal(I.plan(s,r.id,plan()).target,"new@example.com");
});
test("completion demands confirmation and meaningful action",()=>{
  const s=I.fresh(),r=manual(s);
  assert.throws(()=>I.plan(s,r.id,plan({stage:"complete"})),/confirmation/);
  assert.throws(()=>I.plan(s,r.id,plan({stage:"complete",action:"review",confirmed:true})),/confirmation/);
  I.plan(s,r.id,plan({stage:"complete",confirmed:true}),1234);
  assert.equal(r.completedAt,1234);assert.equal(I.pending(r),false);
});
test("rejects invalid plan states and dates",()=>{
  const s=I.fresh(),r=manual(s);
  assert.throws(()=>I.plan(s,r.id,plan({due:"2027-02-30"})),/date/);
  assert.throws(()=>I.plan(s,r.id,plan({action:"ignore",stage:"planned"})),/invalid/);
  assert.throws(()=>I.plan(s,r.id,plan({action:"keep",stage:"requested"})),/invalid/);
});
test("subsequent scans preserve reviewed action and completion",()=>{
  const s=I.fresh(),r=manual(s); I.plan(s,r.id,plan({stage:"complete",confirmed:true}),1234);
  I.putEvidence(s,msg({subject:"Password reset",date:10000}));
  assert.equal(r.stage,"complete");assert.equal(r.completedAt,1234);assert.equal(r.target,"new@example.com");
});
test("rejects non-email mailbox and URL-like domain",()=>{
  assert.equal(I.normalizeMailbox("x@"),"");
  assert.equal(I.normalizeDomain("https://service.example/?a=1"),"");
  assert.equal(I.normalizeDomain("a..b"),"");
  assert.throws(()=>I.addManual(I.fresh(),{domain:"127.0.0.1",mailbox:"me@example.com"}));
});
test("local-only storage strips arbitrary injected fields, preserves inventory",()=>{
  const memory=new Map(),storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
  const s=I.fresh(),r=manual(s);r.secret="do not persist on reload";I.save(storage,s);
  const restored=I.load(storage);assert.equal(Object.keys(restored.records).length,1);
  assert.equal(restored.records[r.id].secret,undefined);
});
test("queries filter and prioritize critical pending accounts",()=>{
  const s=I.fresh(),r=manual(s);I.plan(s,r.id,plan({priority:"critical"}));
  I.putEvidence(s,msg({mailbox:"other@example.com"}));
  assert.equal(I.select(s,{mailbox:r.mailbox}).length,1);assert.equal(I.select(s)[0].id,r.id);
  assert.equal(I.dueRecords(s,"2027-01-04").length,1);
});
test("CSV escapes formula injection and emits current filters only",()=>{
  const s=I.fresh(),r=manual(s);r.name="=HYPERLINK(1)";
  const csv=I.csv([r]);assert.match(csv,/"'=HYPERLINK/);assert.ok(csv.startsWith("\uFEFF"));
});
test("calendar export contains pending dated tasks without mailbox",()=>{
  const s=I.fresh(),r=manual(s);I.plan(s,r.id,plan());r.name="Test, tool; new";
  const ics=I.reminders([r],new Date("2026-12-24T00:00:00Z"));
  assert.match(ics,/DTSTART;VALUE=DATE:20270104/);assert.ok(ics.includes("Test\\, tool\\; new"));
  assert.ok(!ics.includes(r.mailbox));I.plan(s,r.id,plan({stage:"complete",confirmed:true}));
  assert.ok(!I.reminders([r]).includes("BEGIN:VEVENT"));
});
test("tracks login method, MFA, third-party access and manual checklist without credentials",()=>{
  const s=I.fresh(),r=manual(s);
  I.plan(s,r.id,plan({authMethod:"google",mfa:"enabled",access:"review",checks:["billing","permissions","billing"]}));
  assert.equal(r.authMethod,"google");assert.equal(r.mfa,"enabled");assert.deepEqual(r.checks,["billing","permissions"]);
  assert.throws(()=>I.plan(s,r.id,plan({authMethod:"arbitrary"})),/invalid/);
  assert.throws(()=>I.plan(s,r.id,plan({checks:["password"]})),/invalid/);
  const restored=I.load({getItem:()=>JSON.stringify(s)});
  assert.equal(restored.records[r.id].access,"review");
  assert.deepEqual(restored.records[r.id].checks,["billing","permissions"]);
  assert.match(I.csv([r]),/"google","enabled","review","billing;permissions"/);
});
