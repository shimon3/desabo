// ---------- Outlook / Microsoft 365 (point 10) — MSAL + Microsoft Graph ----------
const O = (function(){
  const BASE = ["User.Read","Mail.ReadWrite","Mail.Send"];
  const RULES = "MailboxSettings.ReadWrite";
  const GRAPH = "https://graph.microsoft.com/v1.0/";
  let app = null, appCid = "", account = null, mailbox = "";
  async function inst(){
    const cid = (S.settings.oClient||"").trim();
    if (!cid) throw { code:"no_client", message:T("Ajoute d'abord ton Application ID Microsoft dans l'onglet Réglages.","הוסף קודם Application ID של Microsoft בלשונית הגדרות.") };
    if (!window.msal) throw { code:"msal", message:T("La bibliothèque Microsoft n'a pas chargé.","ספריית Microsoft לא נטענה.") };
    if (!app || appCid !== cid) {
      app = new msal.PublicClientApplication({ auth:{ clientId: cid, authority:"https://login.microsoftonline.com/common", redirectUri: location.origin + "/" }, cache:{ cacheLocation:"localStorage" } });
      if (app.initialize) await app.initialize();
      appCid = cid; account = app.getAllAccounts()[0] || null; mailbox = "";
    }
    return app;
  }
  async function token(extra){
    const a = await inst(); const scopes = [...BASE, ...(extra||[])];
    if (!account) throw { code:"login", message:T("Connecte-toi d'abord à Outlook.","התחבר קודם ל-Outlook.") };
    try { return (await a.acquireTokenSilent({ scopes, account })).accessToken; }
    catch(e){ return (await a.acquireTokenPopup({ scopes, account })).accessToken; }
  }
  async function g(path, opts, extra){
    const t = await token(extra);
    const url = path.startsWith("http") ? path : GRAPH + path;
    const go = () => fetch(url, Object.assign({}, opts, { headers: Object.assign({ Authorization:"Bearer " + t, ConsistencyLevel:"eventual" }, (opts && opts.headers) || {}) }));
    let r = await go();
    if (r.status === 429 || r.status >= 500) { await new Promise(x => setTimeout(x, (+r.headers.get("retry-after")||2)*1000)); r = await go(); }
    if (r.status === 202 || r.status === 204) return {};
    if (!r.ok) { let m = await r.text(); try { m = JSON.parse(m).error.message; } catch(e){} throw { code:"http"+r.status, message:m }; }
    return r.json();
  }
  async function login(){
    const a = await inst();
    try { const r = await a.loginPopup({ scopes: BASE, prompt:"select_account" }); account = r.account; }
    catch(e){ throw { code:"login", message: (e && e.errorMessage) || (e && e.message) || String(e) }; }
    const me = await g("me?$select=mail,userPrincipalName");
    mailbox = me.mail || me.userPrincipalName || ""; return { account: mailbox };
  }
  async function restore(){ try { await inst(); if (account) { const me = await g("me?$select=mail,userPrincipalName"); mailbox = me.mail || me.userPrincipalName || ""; return mailbox; } } catch(e){} return null; }
  function logout(){ if (app && account) { try { app.logoutPopup({ account }); } catch(e){} } account = null; mailbox = ""; }

  const hdrVal = (hs, n) => { const h = (hs||[]).find(x => x.name.toLowerCase() === n); return h ? h.value : ""; };
  let withHeaders = true;
  async function page(url){
    try { return await g(url); }
    catch(e){ if (withHeaders && /internetMessageHeaders/i.test(e.message||"")) { withHeaders = false; return g(url.replace(",internetMessageHeaders","")); } throw e; }
  }
  async function scan(per, max, progress){
    const since = per === "all" ? 0 : Date.now() - parseInt(per) * DAY;
    const sel = "$select=id,from,subject,receivedDateTime,bodyPreview" + (withHeaders ? ",internetMessageHeaders" : "");
    const terms = ["unsubscribe","désabonner","désinscrire","הסרה","receipt","invoice","facture","קבלה","subscription","abonnement","מנוי","trial","renew"];
    const urls = terms.map(t => "me/messages?$search=" + encodeURIComponent('"' + t + '"') + "&$top=100&" + sel);
    urls.push("me/messages?$filter=" + encodeURIComponent("inferenceClassification eq 'other'" + (since ? " and receivedDateTime ge " + new Date(since).toISOString() : "")) + "&$top=100&" + sel);
    const seen = new Set(); let read = 0; const cap = max || 50000, perQ = Math.ceil(cap / urls.length) + 200;
    for (let i = 0; i < urls.length; i++) {
      progress(0.05 + 0.95 * i / urls.length, T("Analyse Outlook ","סריקת Outlook ") + (i+1) + "/" + urls.length);
      let url = urls[i], n = 0;
      while (url && n < perQ && read < cap) {
        const r = await page(url);
        for (const m of (r.value||[])) {
          n++; const t = Date.parse(m.receivedDateTime);
          if (seen.has(m.id) || (since && t < since)) continue;
          seen.add(m.id); read++;
          ingest({ src:"outlook", from: parseFrom(m.from && m.from.emailAddress), subject: m.subject||"", snippet: m.bodyPreview||"", date: t, id: m.id,
                   lu: hdrVal(m.internetMessageHeaders, "list-unsubscribe"), luPost: hdrVal(m.internetMessageHeaders, "list-unsubscribe-post") });
        }
        url = r["@odata.nextLink"] || null;
      }
      logl("Outlook « " + (terms[i]||"Other") + " » → " + n);
    }
    return { read, fail: 0 };
  }
  // Bounded, read-only search. Only the subject and sender domain reach the inventory.
  async function scanIdentity(onEvidence, progress){
    if (!account || !mailbox) throw new Error(T("Reconnecte Outlook.","חבר את Outlook מחדש."));
    const source = mailbox, active = account;
    const terms = ["welcome","account created","verify your email","verification code","security alert","password reset","invoice","receipt","bienvenue","code de vérification","facture","אימות","חשבונית","התראת אבטחה"];
    const seen = new Set(); let read=0, failed=0, partial=false;
    for (let i=0; i<terms.length; i++){
      progress(i/terms.length);
      if (account !== active || mailbox !== source) throw new Error("session changed");
      try {
        let url = "me/messages?$search=" + encodeURIComponent('"' + terms[i] + '"') + "&$top=100&$select=id,from,subject,receivedDateTime", count = 0;
        while (url && count < 150){
          if (url.startsWith("http") && new URL(url).origin !== "https://graph.microsoft.com") throw new Error("unexpected paging origin");
          const response = await g(url);
          if (account !== active || mailbox !== source) throw new Error("session changed");
          for (const m of response.value||[]) {
            if (++count>150){partial=true;break;}
            if (!m.id || seen.has(m.id)) continue;
            seen.add(m.id); read++;
            const from = parseFrom(m.from && m.from.emailAddress);
            if (from) onEvidence({mailbox:source, from:from.email, subject:m.subject||"", provider:"outlook", date:Date.parse(m.receivedDateTime)||0});
          }
          url = response["@odata.nextLink"] || null;
        }
        if (url) partial=true;
      } catch(e){ failed++; partial=true; }
    }
    progress(1); return {read,failed,partial};
  }
  async function fullMessage(id){
    const m = await g("me/messages/" + id + "?$select=internetMessageHeaders,body");
    const h = {}; (m.internetMessageHeaders||[]).forEach(x => h[x.name.toLowerCase()] = x.value);
    return { headers: h, body: (m.body && m.body.content) || "" };
  }
  const msg = (to, su, body) => ({ subject: su, body:{ contentType:"Text", content: body }, toRecipients:[{ emailAddress:{ address: to } }] });
  const draft = (to, su, body) => g("me/messages", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(msg(to, su, body)) });
  const send = (to, su, body) => g("me/sendMail", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ message: msg(to, su, body), saveToSentItems: true }) });
  async function fromIds(domain, limit){
    const ids = []; let url = "me/messages?$search=" + encodeURIComponent('"from:' + domain + '"') + "&$top=100&$select=id,receivedDateTime";
    while (url && ids.length < limit) { const r = await g(url); (r.value||[]).forEach(m => ids.push({ id:m.id, t:Date.parse(m.receivedDateTime) })); url = r["@odata.nextLink"]; }
    return ids;
  }
  async function countSince(domain, ts){ return (await fromIds(domain, 300)).filter(x => x.t > ts).length; }
  async function block(domain){
    await g("me/mailFolders/inbox/messageRules", { method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ displayName:"Désabo — " + domain, sequence:1, isEnabled:true, conditions:{ senderContains:[domain] }, actions:{ delete:true, stopProcessingRules:true } }) }, [RULES]);
    return "trash";
  }
  async function countFrom(domain){ return (await fromIds(domain, 20000)).map(x => x.id); }
  async function clean(ids, mode, progress){
    let n = 0; const dest = mode === "archive" ? "archive" : "deleteditems";
    await pool(ids, 6, async id => { await g("me/messages/" + id + "/move", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ destinationId: dest }) }); n++; if (n % 20 === 0 && progress) progress(n/ids.length); });
    return ids.length;
  }
  return { login, restore, logout, scan, scanIdentity, fullMessage, draft, send, countSince, block, countFrom, clean, get connected(){ return !!account; } };
})();
