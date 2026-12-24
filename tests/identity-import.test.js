import test from "node:test";
import assert from "node:assert/strict";
import "../identity.js";
import "../identity-import.js";
const I=globalThis.DesaboIdentity,C=globalThis.DesaboIdentityImport;
const csvHeader="domain,mailbox,categorie_proposee,action_proposee,priorite_proposee,service_probable,motif,stage,action,target,mfa,decision_utilisateur";
const row=(domain,mailbox,category,action,priority,group="Example",extra='"ignored, secret"')=>[domain,mailbox,category,action,priority,group,extra,"complete","delete","bad@example.com","enabled","yes"].join(",");
const csv=(...rows)=>"\uFEFF"+[csvHeader,...rows].join("\r\n");
const make=(mailbox="first@example.com",domain="a.example",s=I.fresh())=>{
  I.putEvidence(s,{mailbox,domain,subject:"Security alert",provider:"gmail",date:1234});return s;
};
const id=(mail,domain)=>mail+"|"+domain;
test("classifications parse BOM, CSV quotes, quoted multiline, ignore unrelated data",()=>{
  const e=C.parse(csv(row("a.example","first@example.com","Sécuriser en priorité","secure","critical",'"Company, Inc."','"ignore ""these""\nlines"')));
  assert.equal(e.length,1);assert.equal(e[0].rec.action,"secure");assert.equal(e[0].group,"company, inc.");
  assert.ok(!JSON.stringify(e).includes("secret")&&!JSON.stringify(e).includes("bad@example.com")&&!JSON.stringify(e).includes("ignore"));
});
test("strict validation rejects malformed CSV, duplicates and forbidden or inconsistent actions",()=>{
  const valid=row("a.example","first@example.com","Sécuriser en priorité","secure","critical");
  const wrongs=[csv(valid,valid),csv(row("a.example","first@example.com","Sécuriser en priorité","delete","critical")),csv(row("a.example","first@example.com","Fermeture à envisager si inutilisé","ignore","normal")),csv(row("a.example","first@example.com","Conserver si confirmé","secure","normal")),csv(row("javascript:bad","first@example.com","Conserver si confirmé","keep","normal")),csv(row("a.example","first@example.com|other","Conserver si confirmé","keep","normal")),csv(row("a.example","first@example.com","Conserver si confirmé","keep","normal","x",'"unterminated')),csv(valid+",extra"),"name,domain\nfoo,a.example","x".repeat(C.LIMIT+1)];
  for(const v of wrongs)assert.throws(()=>C.parse(v));
});
test("import only matches exact existing untouched mailbox/domain, skips protected/missing, no plan changes",()=>{
  let s=make();make("second@example.com","a.example",s);make("first@example.com","b.example",s);
  const protectedId=id("first@example.com","b.example");I.plan(s,protectedId,{name:"Existing",action:"keep",stage:"confirmed",priority:"high",target:"",due:""});
  const e=C.parse(csv(row("a.example","first@example.com","Sécuriser en priorité","secure","critical"),row("b.example","first@example.com","Conserver si confirmé","keep","normal"),row("a.example","other@example.com","Conserver si confirmé","keep","normal")));
  const orig=JSON.stringify(s);const preview=C.preview(s,e);assert.equal(preview.matched,1);assert.equal(preview.protected,1);assert.equal(preview.missing,1);
  const result=C.applyImport(s,e);assert.equal(JSON.stringify(s),orig);assert.deepEqual(result.state.records[protectedId],s.records[protectedId]);
  const r=result.state.records[id("first@example.com","a.example")];assert.equal(r.stage,"candidate");assert.equal(r.action,"review");assert.equal(r.priority,"high");assert.equal(r.mfa,"unknown");
  assert.equal(result.state.records[id("second@example.com","a.example")].recommendation,undefined);
  assert.equal(C.preview(result.state,e).existing,1);assert.equal(Object.keys(result.state.records).length,3);
});
test("group counts do not merge records; suggestions persist as enum only",()=>{
  let s=make();make("first@example.com","b.example",s);
  const e=C.parse(csv(row("a.example","first@example.com","Conserver si confirmé","keep","normal"),row("b.example","first@example.com","Migration professionnelle à envisager","migrate","normal")));
  const a=C.applyImport(s,e);assert.equal(a.summary.groups,1);assert.equal(Object.keys(a.state.records).length,2);
  const raw=JSON.stringify(a.state);const loaded=I.load({getItem:()=>raw});
  assert.deepEqual(loaded.records[id("first@example.com","a.example")].recommendation,{category:"keep",action:"keep",priority:"normal"});
  let poisoned=JSON.parse(raw);poisoned.records[id("first@example.com","a.example")].recommendation={category:"secure",action:"delete",priority:"critical",secret:"secret"};
  assert.equal(I.load({getItem:()=>JSON.stringify(poisoned)}).records[id("first@example.com","a.example")].recommendation,undefined);
});
test("batch validates atomically; no blank/equal migration destination, no automatic account confirmation",()=>{
  let s=make();make("first@example.com","b.example",s);make("first@example.com","c.example",s);
  const entries=C.parse(csv(row("a.example","first@example.com","Conserver si confirmé","keep","normal"),row("b.example","first@example.com","Migration professionnelle à envisager","migrate","critical"),row("c.example","first@example.com","Fermeture à envisager si inutilisé","review","normal")));
  s=C.applyImport(s,entries).state;const a=id("first@example.com","a.example"),b=id("first@example.com","b.example"),c=id("first@example.com","c.example");const original=JSON.stringify(s);
  for(const t of ["","first@example.com","invalid"])assert.throws(()=>C.applyBatch(s,[a,b],t),/target/);
  assert.throws(()=>C.applyBatch(s,[a,c],"new@example.com"),/protected/);
  assert.throws(()=>C.applyBatch(s,[a,a]),/selection/);
  assert.equal(JSON.stringify(s),original);
  const out=C.applyBatch(s,[a,b],"new@example.com");
  assert.equal(out.count,2);assert.equal(out.state.records[a].action,"keep");assert.equal(out.state.records[a].priority,"high");
  assert.equal(out.state.records[b].action,"migrate");assert.equal(out.state.records[b].target,"new@example.com");assert.equal(out.state.records[b].priority,"critical");
  assert.equal(out.state.records[a].stage,"candidate");assert.equal(out.state.records[b].stage,"candidate");assert.equal(out.state.records[c].action,"review");
  assert.equal(C.eligible(out.state.records[a]),false);assert.equal(C.eligible(s.records[c]),false);
});
test("a later manual decision takes precedence over imported suggestion",()=>{
  let s=make();const key=id("first@example.com","a.example");
  s=C.applyImport(s,C.parse(csv(row("a.example","first@example.com","Sécuriser en priorité","secure","critical")))).state;
  I.plan(s,key,{name:"Edited by user",action:"review",stage:"candidate",priority:"normal",target:"",due:""});
  assert.equal(C.eligible(s.records[key]),false);
  assert.throws(()=>C.applyBatch(s,[key]),/protected/);
});

test("subscription cancellation cannot be imported or applied as a bulk recommendation",()=>{
  assert.throws(()=>C.parse(csv(row("a.example","first@example.com","Facturation / preuve insuffisante","cancelSubscription","normal"))));
});
