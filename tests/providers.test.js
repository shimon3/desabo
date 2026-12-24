import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import "../identity.js";
const I=globalThis.DesaboIdentity;
const source=(file)=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
const mockResponse=(body,ok=true)=>({ok,status:ok?200:500,json:async()=>body,text:async()=>JSON.stringify(body),headers:{get:()=>null}});
const common=()=>({console,Date,Set,URL,URLSearchParams,location:{origin:"https://desabo.test"},DesaboIdentity:I,S:{settings:{gClient:"fake",oClient:"fake"}},T:(fr)=>fr,DAY:86400000,pool:async(items,n,fn)=>{for(const x of items)await fn(x)},logl:()=>{},setTimeout,clearTimeout});
test("Gmail scan uses pinned account, metadata GETs and dedupes IDs",async()=>{
  const calls=[],ctx=common();
  const google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>c.callback({scope:c.scope,access_token:"test-token",expires_in:3600})})}}};
  ctx.window={google};ctx.google=google;ctx.fetch=async(path,opts)=>{
    const u=new URL(path);calls.push({u,opts});
    if(u.pathname.endsWith("/profile"))return mockResponse({emailAddress:"mail@example.com",messagesTotal:2});
    if(u.pathname.endsWith("/messages"))return mockResponse({messages:[{id:"a"},{id:"b"}]});
    if(u.pathname.endsWith("/a"))return mockResponse({internalDate:1234,snippet:"do not store",payload:{headers:[{name:"From",value:"<notify@service.example>"},{name:"Subject",value:"Verification code 123456"}]}});
    return mockResponse({},false);
  };
  vm.createContext(ctx);vm.runInContext(source("gmail.js")+"\nthis.Provider=G;",ctx);
  const G=ctx.Provider,s=I.fresh();await G.login();
  const r=await G.scanIdentity(e=>I.putEvidence(s,e),()=>{});
  assert.equal(r.read,1);assert.equal(r.failed,1);assert.equal(r.partial,true);
  assert.equal(calls.filter(c=>c.u.pathname.endsWith("/a")).length,1);
  assert.equal(calls.filter(c=>c.u.pathname.endsWith("/b")).length,1);
  assert.ok(calls.every(c=>!c.opts.method||c.opts.method==="GET"));
  assert.equal(calls.find(c=>c.u.pathname.endsWith("/a")).u.searchParams.get("format"),"metadata");
  assert.equal(Object.keys(s.records).length,1);
  assert.ok(!JSON.stringify(s).includes("123456"));
});
test("Gmail scan aborts if the token's profile and selected mailbox differ",async()=>{
  let profileCalls=0;const ctx=common();
  const google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>c.callback({scope:c.scope,access_token:"test",expires_in:3600})})}}};
  ctx.google=google;ctx.window={google};ctx.fetch=async()=>mockResponse({emailAddress:++profileCalls===1?"a@example.com":"b@example.com"});
  vm.createContext(ctx);vm.runInContext(source("gmail.js")+"\nthis.Provider=G;",ctx);
  const G=ctx.Provider;await G.login();
  await assert.rejects(()=>G.scanIdentity(()=>assert.fail("wrong mailbox"),()=>{}),/mailbox mismatch/);
});
test("Outlook scan separates mailbox, dedupes subjects, makes no provider mutations",async()=>{
  const calls=[],ctx=common();
  const msal={PublicClientApplication:class {async initialize(){} getAllAccounts(){return [];} async loginPopup(){return {account:{username:"outlook@example.com"}};} async acquireTokenSilent(){return {accessToken:"test"}}}};
  ctx.msal=msal;ctx.window={msal};
  ctx.fetch=async(path,opts)=>{
    const u=new URL(path);calls.push({u,opts});
    if(u.pathname.endsWith("/me"))return mockResponse({mail:"outlook@example.com"});
    return mockResponse({value:[{id:"msg",from:{emailAddress:{address:"billing@service.example"}},subject:"Invoice 1234",receivedDateTime:"2026-12-24T10:00:00.000Z"}]});
  };
  vm.createContext(ctx);vm.runInContext(source("gmail.js")+"\n"+source("outlook.js")+"\nthis.Provider=O;",ctx);
  const O=ctx.Provider,s=I.fresh();await O.login();
  const result=await O.scanIdentity(e=>I.putEvidence(s,e),()=>{});
  assert.equal(result.read,1);assert.equal(result.failed,0);
  assert.equal(Object.keys(s.records).length,1);assert.ok(s.records["outlook@example.com|service.example"]);
  assert.ok(calls.every(c=>!c.opts.method||c.opts.method==="GET"));
});
