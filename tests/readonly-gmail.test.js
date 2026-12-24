import test from "node:test";
import assert from "node:assert/strict";
import "../identity.js";
import "../identity-gmail.js";
const I=globalThis.DesaboIdentity,{create,SCOPE}=globalThis.DesaboIdentityGmail;
const client="123456-test.apps.googleusercontent.com";
const response=(b,ok=true)=>({ok,status:ok?200:500,json:async()=>b});
function setup({scope=SCOPE,ttl=3600,fetcher,now,token="test-token"}={}){
  let config,options;const calls=[];
  const G=create({identity:I,now,oauth:()=>({initTokenClient:c=>{config=c;return {requestAccessToken:o=>{options=o;c.callback({scope,access_token:token,expires_in:ttl})}}}}),fetcher:async(url,opts)=>{
    const u=new URL(url);calls.push({u,opts});
    return fetcher?fetcher(u,opts):response({emailAddress:"a@example.com"});
  }});
  return {G,calls,get config(){return config},get options(){return options}};
}
test("refuses missing or broad permissions before Gmail request",async()=>{
  for(const scope of ["",SCOPE+" https://www.googleapis.com/auth/gmail.compose", "https://mail.google.com/", "https://www.googleapis.com/auth/gmail.modify"]){
    const x=setup({scope});await assert.rejects(()=>x.G.login(client),/exact Gmail read-only/);assert.equal(x.calls.length,0);assert.equal(x.G.connected,false);
  }
});
test("requests only read-only and does not include existing grants",async()=>{
  const x=setup(); assert.equal(await x.G.login(client),"a@example.com");assert.equal(x.config.scope,SCOPE);assert.equal(x.config.include_granted_scopes,false);assert.match(x.options.prompt,/select_account/);
  assert.equal(x.calls[0].opts.method,"GET");assert.equal(x.calls[0].opts.credentials,"omit");assert.equal(x.calls[0].opts.redirect,"error");assert.equal(x.calls[0].opts.cache,"no-store");
  x.G.disconnect();assert.equal(x.G.connected,false);assert.equal(x.calls.length,1);
});
test("read-only scan sends only metadata GETs, dedupes and excludes raw data",async()=>{
  const x=setup({fetcher:u=>{
    if(u.pathname.endsWith("/profile"))return response({emailAddress:"a@example.com"});
    if(u.pathname.endsWith("/messages"))return response({messages:[{id:"good"},{id:"bad"}],nextPageToken:"more"});
    if(u.pathname.endsWith("/good"))return response({internalDate:1234,snippet:"secret",payload:{headers:[{name:"From",value:"Service <notify@service.example>"},{name:"Subject",value:"Verification code 123456"}]}});
    return response({},false);
  }});
  await x.G.login(client);const state=I.fresh();const r=await x.G.scanIdentity(e=>I.putEvidence(state,e),()=>{},2);
  assert.deepEqual(r,{read:1,failed:1,partial:true});assert.equal(Object.keys(state.records).length,1);
  assert.equal(x.calls.filter(c=>c.u.pathname.endsWith("/good")).length,1);
  assert.ok(x.calls.every(c=>c.u.hostname==="gmail.googleapis.com"&&c.opts.method==="GET"));
  const m=x.calls.find(c=>c.u.pathname.endsWith("/good"));assert.equal(m.u.searchParams.get("format"),"metadata");assert.deepEqual(m.u.searchParams.getAll("metadataHeaders"),["From","Subject"]);assert.ok(!m.u.searchParams.get("fields").includes("snippet"));
  assert.ok(!JSON.stringify(state).includes("123456")&&!JSON.stringify(state).includes("test-token")&&!JSON.stringify(state).includes("secret"));
});
test("mailbox mismatch and expiry fail closed",async()=>{
  let n=0;const x=setup({fetcher:()=>response({emailAddress:++n===1?"a@example.com":"b@example.com"})});await x.G.login(client);
  await assert.rejects(()=>x.G.scanIdentity(()=>assert.fail("must not produce evidence")),/Mailbox mismatch/);assert.equal(x.G.connected,false);
  let clock=1000;const y=setup({now:()=>clock,ttl:1});await y.G.login(client);clock=2000;await assert.rejects(()=>y.G.scanIdentity(()=>{}),/Connect Gmail/);assert.equal(y.calls.length,1);
});
test("disconnect during pending OAuth or API request cannot reuse session",async()=>{
  let resolve;const p=create({identity:I,oauth:()=>({initTokenClient:c=>({requestAccessToken:()=>{resolve=c.callback}})}),fetcher:()=>assert.fail("no requests")});
  const pending=p.login(client);p.disconnect();resolve({scope:SCOPE,access_token:"old",expires_in:3600});await assert.rejects(pending,/Session changed/);
  let release,started;const x=setup({fetcher:u=>u.pathname.endsWith("/profile")?response({emailAddress:"a@example.com"}):new Promise(r=>{release=r;started?.()})});
  await x.G.login(client);const start=new Promise(r=>{started=r});const scan=x.G.scanIdentity(()=>assert.fail("must not run"));await start;x.G.disconnect();release(response({messages:[{id:"good"}]}));await assert.rejects(scan,/Session expired or changed/);
});
