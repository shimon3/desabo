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
 const requestsBeforeImport=calls.length;
 const csvHeader="domain,mailbox,categorie_proposee,action_proposee,priorite_proposee,service_probable,motif,action,stage,target";
 const classified=[csvHeader,
   'portal.example,primary@example.com,Sécuriser en priorité,secure,critical,Service A,"secret, <img src=x onerror=alert(1)>",delete,complete,wrong@example.com',
   'vendor.example,outlook@example.com,Migration professionnelle à envisager,migrate,normal,Service B,ignored,delete,complete,wrong@example.com',
   'absent.example,primary@example.com,Conserver si confirmé,keep,high,Service C,ignored,delete,complete,wrong@example.com'
 ].join("\r\n");
 const fixture={name:"classification.csv",mimeType:"text/csv",buffer:Buffer.from("\uFEFF"+classified)};
 await page.locator("#identityImportFile").setInputFiles(fixture);
 await page.locator("#identityImportApply:enabled").waitFor();
 assert.match(await page.locator("#identityImportPreview").innerText(),/2 recommandations importables/);
 assert.match(await page.locator("#identityImportPreview").innerText(),/1 dossiers absents/);
 assert.equal(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")),raw,"preview must not mutate storage");
 await page.locator("#identityImportApply").click();
 let imported=JSON.parse(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")));
 assert.equal(imported.records["primary@example.com|portal.example"].action,"review");
 assert.equal(imported.records["primary@example.com|portal.example"].recommendation.category,"secure");
 assert.ok(!JSON.stringify(imported).includes("wrong@example.com")&&!JSON.stringify(imported).includes("onerror"));
 assert.equal(await page.locator("#identityTotal").innerText(),"2");
 // Filtered selection cannot affect a hidden recommendation.
 await page.locator("#identityRecommendation").selectOption("secure");
 await page.locator("#identitySelectAll").click();
 assert.match(await page.locator("#identitySelectionCount").innerText(),/1 sélectionnés/);
 await page.locator("#identityBatchApply").click();
 assert.equal(await page.locator("#identityBatchConfirm").isChecked(),false);
 await page.locator("#identityBatchConfirm").check();
 await page.locator("#identityBatchForm button[type=submit]").click();
 imported=JSON.parse(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")));
 assert.equal(imported.records["primary@example.com|portal.example"].action,"secure");
 assert.equal(imported.records["primary@example.com|portal.example"].stage,"candidate");
 assert.equal(imported.records["outlook@example.com|vendor.example"].action,"review");
 await page.locator("#identityRecommendation").selectOption("migrate");
 await page.locator("#identitySelectAll").click();
 await page.locator("#identityBatchApply").click();
 await page.locator("#identityBatchTarget").fill("outlook@example.com");
 await page.locator("#identityBatchConfirm").check();
 await page.locator("#identityBatchForm button[type=submit]").click();
 assert.match(await page.locator("#identityBatchError").innerText(),/différente/);
 await page.locator("#identityBatchTarget").fill("destination@example.com");
 await page.locator("#identityBatchForm button[type=submit]").click();
 imported=JSON.parse(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")));
 assert.equal(imported.records["outlook@example.com|vendor.example"].action,"migrate");
 assert.equal(imported.records["outlook@example.com|vendor.example"].target,"destination@example.com");
 assert.equal(imported.records["outlook@example.com|vendor.example"].stage,"candidate");
 assert.equal(calls.length,requestsBeforeImport,"CSV import and batch are local only");
 await page.locator("#identityRecommendation").selectOption("");
 // A repeated file cannot override the accepted decisions.
 await page.locator("#identityImportFile").setInputFiles(fixture);
 await page.locator("#identityImportPreview").getByText(/2 décisions protégées/).waitFor();
 assert.equal(await page.locator("#identityImportApply").isEnabled(),false);
 await page.locator("#identityImportCancel").click();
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
 await page.locator("#identityPlanForm button.primary[type=submit]").click();
 assert.match(await page.locator("#identityFormError").innerText(),/différente/);
 await page.locator("#ipTarget").fill("new@example.com");await page.locator("#ipDue").fill("2027-01-04");
 await page.locator("#ipAuthMethod").selectOption("google"); await page.locator("#ipMfa").selectOption("enabled"); await page.locator("#ipAccess").selectOption("review"); await page.locator('[data-id-check="permissions"]').check();
 await page.locator("#identityPlanForm button.primary[type=submit]").click();
 assert.match(await page.locator("#identityRows").innerText(),/new@example.com/);
 await page.locator("#identityRows button").click();await page.locator("#ipStage").selectOption("complete");
 await page.locator("#identityPlanForm button.primary[type=submit]").click();
 assert.match(await page.locator("#identityFormError").innerText(),/Confirme/);
 await page.locator("#ipVerified").check();await page.locator("#identityPlanForm button.primary[type=submit]").click();
 assert.equal(await page.locator("#identityDone").innerText(),"1");
 await page.reload();
 await page.waitForFunction(()=>document.querySelector("#identityTotal").textContent==="3");
 assert.equal(await page.locator("#identityDone").innerText(),"1");
 const reloaded=JSON.parse(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")));
 assert.equal(reloaded.records["primary@example.com|portal.example"].recommendation.category,"secure");
 assert.equal(reloaded.records["outlook@example.com|vendor.example"].action,"migrate");
 await page.locator("#identityQuery").fill("Manual service"); await page.locator("#identityRows button").click(); assert.equal(await page.locator("#ipAuthMethod").inputValue(),"google"); assert.equal(await page.locator("#ipAccess").inputValue(),"review"); assert.equal(await page.locator('[data-id-check="permissions"]').isChecked(),true); await page.locator('[data-identity-modal="close"]').click();
 // New guided workflow: use only synthetic records; merely rendering links must not call providers.
 await page.evaluate(()=>{
   const I=window.DesaboIdentity,s=I.load(localStorage);
   for(const [name,domain] of [["A SendPulse","sendpulse.com"],["B SendPulse imitation","sendpulse.com.evil.example"],["Cloudflare","cloudflare.com"],["Cloudflare notifications","notify.cloudflare.com"]])I.addManual(s,{name,domain,mailbox:"assist@example.com"});
   I.save(localStorage,s);
 });
 await page.reload();
 await page.waitForFunction(()=>document.querySelector("#identityTotal").textContent==="7");
 await page.locator("#identityMailbox").selectOption("assist@example.com");
 const beforeGuide=await page.evaluate(()=>localStorage.getItem("desabo:identity:v1"));
 const guideCalls=calls.length;
 await page.locator("#identityGroups").click();
 assert.match(await page.locator("#modalBox").innerText(),/Cloudflare/);
 assert.equal(await page.locator("[data-identity-group-edit]").count(),2);
 assert.equal(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")),beforeGuide);
 await page.locator('[data-identity-modal="close"]').click();
 await page.locator("#identityQuery").fill("SendPulse");
 await page.locator("#identityNext").click();
 assert.equal(await page.locator("#ipName").inputValue(),"A SendPulse");
 assert.equal(await page.locator('#ipGuide a[href="https://fast.sendpulse.com/login/"]').getAttribute("rel"),"noopener noreferrer");
 assert.equal(await page.locator('#ipGuide a[href="https://fast.sendpulse.com/login/"]').getAttribute("referrerpolicy"),"no-referrer");
 assert.match(await page.locator("#ipGuide").innerText(),/Vérifier les abonnements/);
 await page.locator("#ipAction").selectOption("cancelSubscription");
 await page.locator("#ipStage").selectOption("complete");
 await page.locator("#ipVerified").check();
 await page.locator("#identityPlanForm button.primary[type=submit]").click();
 assert.match(await page.locator("#identityFormError").innerText(),/facturation/);
 await page.locator('[data-id-check="billing"]').check();
 await page.locator("#ipSaveNext").click();
 assert.equal(await page.locator("#ipName").inputValue(),"B SendPulse imitation");
 assert.equal(await page.locator("#ipGuide a").count(),0,"Unlisted or lookalike sender cannot create links");
 assert.match(await page.locator("#ipGuide").innerText(),/aucun lien généré/);
 await page.locator('[data-identity-modal="close"]').click();
 const afterGuide=JSON.parse(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")));
 assert.equal(afterGuide.records["assist@example.com|sendpulse.com"].action,"cancelSubscription");
 assert.equal(afterGuide.records["assist@example.com|sendpulse.com"].stage,"complete");
 assert.equal(afterGuide.records["assist@example.com|sendpulse.com.evil.example"].action,"review");
 assert.equal(afterGuide.records["outlook@example.com|vendor.example"].target,"destination@example.com");
 assert.equal(calls.length,guideCalls,"Assisted navigation and planning are local-only");
 await page.locator("#identityQuery").fill("");
 // Bulk triage without classified CSV. Protect existing decisions, sensitive services and filters.
 await page.evaluate(()=>{
   const I=window.DesaboIdentity,s=I.load(localStorage);
   for(const domain of ["unused-a.example","unused-b.example","unused-c.example","github.com","used.example"]){
     const r=I.putEvidence(s,{mailbox:"triage@example.com",domain,provider:"gmail",subject:"Verify your email",date:1234});
     if(domain==="used.example")I.plan(s,r.id,{name:r.name,action:"keep",stage:"candidate",priority:"normal"});
   }
   I.putEvidence(s,{mailbox:"othertriage@example.com",domain:"unused-a.example",provider:"gmail",subject:"Verify your email",date:1234});
   I.save(localStorage,s);
 });
 await page.reload();
 await page.waitForFunction(()=>document.querySelector("#identityTotal").textContent==="13");
 await page.locator("#identityMailbox").selectOption("triage@example.com");
 await page.locator("#identityTriage").click();
 assert.equal(await page.locator("[data-triage-decision]").count(),3);
 assert.match(await page.locator("#modalBox").innerText(),/Dossiers protégés dans la vue : 2/);
 const beforeTriage=await page.evaluate(()=>localStorage.getItem("desabo:identity:v1"));
 const beforeTriageCalls=calls.length;
 assert.equal(await page.locator("#identityTriageSave").isEnabled(),false);
 await page.locator("#identityTriageRule").selectOption("reviewClosure");
 await page.locator("#identityTriageSetAll").click();
 await page.locator('[data-triage-decision="triage@example.com|unused-b.example"]').selectOption("keep");
 await page.locator('[data-triage-decision="triage@example.com|unused-c.example"]').selectOption("");
 assert.match(await page.locator("#identityTriageSummary").innerText(),/Examiner si inutilisé : 1/);
 assert.equal(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")),beforeTriage,"Triage preview must not save");
 await page.locator("#identityTriageConfirm").check();
 await page.locator("#identityTriageSave").click();
 const triaged=JSON.parse(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1")));
 assert.equal(triaged.records["triage@example.com|unused-a.example"].action,"reviewClosure");
 assert.equal(triaged.records["triage@example.com|unused-a.example"].stage,"candidate");
 assert.equal(triaged.records["triage@example.com|unused-b.example"].action,"keep");
 assert.equal(triaged.records["triage@example.com|unused-b.example"].stage,"candidate");
 assert.equal(triaged.records["triage@example.com|unused-c.example"].action,"review");
 assert.equal(triaged.records["triage@example.com|github.com"].action,"review");
 assert.equal(triaged.records["triage@example.com|used.example"].action,"keep");
 assert.equal(triaged.records["othertriage@example.com|unused-a.example"].action,"review");
 assert.equal(triaged.records["outlook@example.com|vendor.example"].target,"destination@example.com");
 await page.locator("#identityTriage").click();
 assert.equal(await page.locator("[data-triage-decision]").count(),1);
 await page.locator("#identityTriageRule").selectOption("reviewBilling");
 await page.locator("#identityTriageSetAll").click();
 // A change in another tab must cause the entire operation to be rejected.
 await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem("desabo:identity:v1"));s.records["triage@example.com|unused-c.example"].updatedAt=1;localStorage.setItem("desabo:identity:v1",JSON.stringify(s));});
 await page.locator("#identityTriageConfirm").check();
 await page.locator("#identityTriageSave").click();
 assert.match(await page.locator("#identityTriageError").innerText(),/modifié/);
 assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem("desabo:identity:v1"))).records["triage@example.com|unused-c.example"].action,"review");
 await page.locator('[data-identity-modal="close"]').click();
 assert.equal(calls.length,beforeTriageCalls,"Batch triage makes no provider calls");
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
 await isolated.locator("#scan:enabled").waitFor();
 await isolated.locator("#scan").click();
 await isolated.locator("#result").getByText(/1 domaines candidats/).waitFor();
 assert.equal(await isolated.evaluate(()=>localStorage.length+sessionStorage.length),0);
 assert.ok(!(await isolated.locator("body").innerText()).includes("isolated.example"));
 await isolated.locator("#disconnect").click();
 assert.equal(await isolated.locator("#result").innerText(),"");
 await isolated.close();
 console.log("Browser smoke passed: mocked Gmail + Outlook scan, local CSV preview, guarded filtered batch acceptance, migration destination validation, no provider writes, no secret persistence, manual record, reload, RTL and mobile.");
}finally{await browser.close();server.close();}
