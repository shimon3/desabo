// Optional integration test: npm install --no-save playwright; npx playwright install chromium.
// All provider APIs are intercepted. No genuine mailboxes, credentials or network calls are used.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url),{chromium}=require("playwright");
const root=resolve(new URL("..",import.meta.url).pathname);
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,"http://127.0.0.1").pathname;
  if(path.startsWith("/api/")){res.writeHead(401);res.end("{}");return;}
  if(path==="/vendor/msal-browser.min.js"){
    res.setHeader("content-type","application/javascript");
    res.end('window.msal={PublicClientApplication:class{async initialize(){} getAllAccounts(){return [{username:"outlook@example.com"}]} async acquireTokenSilent(){return {accessToken:"mock-outlook"}} async loginPopup(){return {account:{username:"outlook@example.com"}}} async logoutPopup(){}}}');return;
  }
  if(path.startsWith("/vendor/")){res.setHeader("content-type","application/javascript");res.end("");return;}
  const file=resolve(root,"."+ (path==="/"?"/index.html":path));
  if(!file.startsWith(root+"/")){res.writeHead(403);res.end();return;}
  try{res.setHeader("content-type",({".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css"})[extname(file)]||"application/octet-stream");res.end(await readFile(file));}
  catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[],calls=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.addInitScript(()=>{if(!localStorage.getItem("desabo:state"))localStorage.setItem("desabo:state",JSON.stringify({settings:{gClient:"mock-google",oClient:"mock-microsoft",rates:{USD:3.7,EUR:4,GBP:4.7}}}));});
 await page.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin===origin)return route.continue();
  if(u.hostname==="accounts.google.com")return route.fulfill({contentType:"application/javascript",body:'window.google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>c.callback({scope:c.scope,access_token:"mock-gmail",expires_in:3600})}),revoke:()=>{}}}}'});
  const cors={"access-control-allow-origin":"*","access-control-allow-headers":"authorization, consistencylevel, content-type","access-control-allow-methods":"GET,OPTIONS"};
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:cors});
  if(u.hostname==="gmail.googleapis.com" || u.hostname==="graph.microsoft.com"){
    calls.push({host:u.hostname,method:req.method(),path:u.pathname,query:u.search});
    assert.equal(req.method(),"GET","Identity scan must not write to email provider");
    let body;
    if(u.hostname==="gmail.googleapis.com"){
      if(u.pathname.endsWith("/profile"))body={emailAddress:"primary@example.com",messagesTotal:10};
      else if(u.pathname.endsWith("/messages"))body={messages:[{id:"registration"},{id:"security"}]};
      else if(u.pathname.endsWith("/registration"))body={internalDate:"1798060800000",snippet:"sensitive snippet",payload:{headers:[{name:"From",value:"Sender <notify@portal.example>"},{name:"Subject",value:"Verify your email 123456"}]}};
      else if(u.pathname.endsWith("/security"))body={internalDate:"1798060900000",payload:{headers:[{name:"From",value:"notify@portal.example"},{name:"Subject",value:"New login"}]}};
    }else{
      if(u.pathname.endsWith("/me"))body={mail:"outlook@example.com"};
      else if(u.pathname.endsWith("/messages"))body={value:[{id:"mail-1",from:{emailAddress:{address:"billing@vendor.example"}},subject:"Invoice 999",receivedDateTime:"2026-12-24T10:00:00Z"}]};
    }
    return route.fulfill({status:body?200:404,headers:cors,contentType:"application/json",body:JSON.stringify(body||{})});
  }
  return route.abort();
 });
 await page.goto(origin+"/#identite");
 await page.locator("#identityTotal").waitFor();
 await page.locator('#tabs a[href="#scanner"]').click();
 await page.locator("#oLogin").click();
 await page.waitForFunction(()=>document.querySelector("#connStatus").textContent.includes("outlook@example.com"));
 await page.locator('#tabs a[href="#identite"]').click();
 await page.locator("#identityGmailClient").fill("123456-test.apps.googleusercontent.com");
 await page.locator("#identityGmailConnect").click();
 await page.waitForFunction(()=>document.querySelector("#identityGmailState").textContent.includes("primary@example.com"));
 await page.locator("#identityScan").click();
 await page.waitForFunction(()=>!document.querySelector("#identityScan").disabled);
 assert.equal(await page.locator("#identityTotal").innerText(),"1");
 await page.locator("#identityOutlookScan").click();
 await page.waitForFunction(()=>!document.querySelector("#identityOutlookScan").disabled);
 assert.equal(await page.locator("#identityTotal").innerText(),"2",JSON.stringify({status:await page.locator("#identityStatus").innerText(),rows:await page.locator("#identityRows").innerText(),errors,calls:calls.map(c=>c.host+":"+c.path)}));
 assert.match(await page.locator("#identityRows").innerText(),/primary@example.com/);
 assert.match(await page.locator("#identityRows").innerText(),/outlook@example.com/);
 assert.equal(await page.locator("#identityRows tr").count(),2);
 let raw=await page.evaluate(()=>localStorage.getItem("desabo:identity:v1"));
 assert.ok(!raw.includes("123456")&&!raw.includes("sensitive snippet")&&!raw.includes("mock-gmail"));
 assert.ok(!JSON.stringify(await page.evaluate(()=>localStorage.getItem("desabo:state"))).includes("portal.example"));
 await page.locator("#identityAdd").click();
 await page.locator("#iaName").fill("Manual service");
 await page.locator("#iaDomain").fill("manual.example");
 await page.locator("#iaMailbox").fill("second@example.com");
 await page.locator("#identityAddForm button[type=submit]").click();
 assert.equal(await page.locator("#identityTotal").innerText(),"3");
 await page.locator("#identityQuery").fill("Manual service");
 await page.locator("#identityRows button").click();
 await page.locator("#ipAction").selectOption("migrate");await page.locator("#ipStage").selectOption("planned");
 await page.locator("#ipTarget").fill("second@example.com");
 await page.locator("#identityPlanForm button[type=submit]").click();
 assert.match(await page.locator("#identityFormError").innerText(),/différente/);
 await page.locator("#ipTarget").fill("new@example.com");await page.locator("#ipDue").fill("2027-01-04");
 await page.locator("#ipAuthMethod").selectOption("google"); await page.locator("#ipMfa").selectOption("enabled"); await page.locator("#ipAccess").selectOption("review"); await page.locator('[data-id-check="permissions"]').check();
 await page.locator("#identityPlanForm button[type=submit]").click();
 assert.match(await page.locator("#identityRows").innerText(),/new@example.com/);
 await page.locator("#identityRows button").click();await page.locator("#ipStage").selectOption("complete");
 await page.locator("#identityPlanForm button[type=submit]").click();
 assert.match(await page.locator("#identityFormError").innerText(),/Confirme/);
 await page.locator("#ipVerified").check();await page.locator("#identityPlanForm button[type=submit]").click();
 assert.equal(await page.locator("#identityDone").innerText(),"1");
 await page.reload();
 await page.waitForFunction(()=>document.querySelector("#identityTotal").textContent==="3");
 assert.equal(await page.locator("#identityDone").innerText(),"1");
 await page.locator("#identityQuery").fill("Manual service"); await page.locator("#identityRows button").click(); assert.equal(await page.locator("#ipAuthMethod").inputValue(),"google"); assert.equal(await page.locator("#ipAccess").inputValue(),"review"); assert.equal(await page.locator('[data-id-check="permissions"]').isChecked(),true); await page.locator('[data-identity-modal="close"]').click();
 await page.locator('#langSw button[data-l="he"]').click();
 assert.equal(await page.locator("html").getAttribute("dir"),"rtl");
 await page.setViewportSize({width:390,height:844});
 // A wide table may scroll internally; the page itself must not overflow.
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
 assert.equal(overflow,false);
 assert.equal(errors.length,0,errors.join("\n"));
 assert.ok(calls.some(c=>c.host==="gmail.googleapis.com"&&c.query.includes("format=metadata")));
 assert.ok(calls.some(c=>c.host==="graph.microsoft.com"&&(c.query.includes("%24search")||c.query.includes("$search"))));
 const isolated=await browser.newPage();
 await isolated.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===origin)return route.continue();
   if(u.hostname==="accounts.google.com")return route.fulfill({contentType:"application/javascript",body:'window.google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>{if(c.include_granted_scopes!==false||c.scope!=="https://www.googleapis.com/auth/gmail.readonly")throw Error("scope");c.callback({scope:c.scope,access_token:"isolated-token",expires_in:3600})}})}}}'});
   const headers={"access-control-allow-origin":"*","access-control-allow-headers":"authorization","access-control-allow-methods":"GET,OPTIONS"};
   if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
   assert.equal(u.hostname,"gmail.googleapis.com");assert.equal(req.method(),"GET");
   const body=u.pathname.endsWith("/profile")?{emailAddress:"isolated@example.com"}:u.pathname.endsWith("/messages")?{messages:[{id:"test"}]}:{internalDate:"1234",payload:{headers:[{name:"From",value:"notify@isolated.example"},{name:"Subject",value:"Verification code 123456"}]}};
   return route.fulfill({headers,contentType:"application/json",body:JSON.stringify(body)});
 });
 await isolated.goto(origin+"/identity-check.html");
 await isolated.locator("#client").fill("123456-test.apps.googleusercontent.com");
 await isolated.locator("#connect").click();
 await isolated.waitForFunction(()=>!document.querySelector("#scan").disabled);
 await isolated.locator("#scan").click();
 await isolated.waitForFunction(()=>document.querySelector("#result").textContent.includes("1 domaines candidats"));
 assert.equal(await isolated.evaluate(()=>localStorage.length+sessionStorage.length),0);
 assert.ok(!(await isolated.locator("body").innerText()).includes("isolated.example"));
 await isolated.locator("#disconnect").click();
 assert.equal(await isolated.locator("#result").innerText(),"");
 await isolated.close();
 console.log("Browser smoke passed: Gmail + Outlook mocked scan, no provider writes, no secret persistence, manual record, migration validation, completion confirmation, reload, RTL, mobile.");
}finally{await browser.close();server.close();}
