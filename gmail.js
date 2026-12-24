// ---------- ingestion commune Gmail / Outlook ----------
const IGNORE = /(accounts\.google\.com|calendar-notification|mailer-daemon|postmaster@|microsoftonline|account-security-noreply@accountprotection)/i;
const DUE_RX = /(trial|essai|ניסיון|renew|renouvel|יחודש|חידוש|expire|expir|פג תוקף|will be charged|sera débité|יחויב)/i;
function parseFrom(f){
  if (!f) return null;
  if (typeof f === "object") { const e = (f.address||f.email||"").toLowerCase(); return e ? { name: f.name || e, email: e } : null; }
  const m = String(f).match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/); if (m) return { name: m[1].trim() || m[2], email: m[2].trim().toLowerCase() };
  const e = String(f).match(/[\w.+-]+@[\w.-]+\.\w+/); return e ? { name: e[0], email: e[0].toLowerCase() } : null;
}
function domainOf(email){ const d=(email.split("@")[1]||"").toLowerCase(); const p=d.split("."); const sld=["co","org","net","ac","gov","com"]; if (p.length>2 && sld.includes(p[p.length-2])) return p.slice(-3).join("."); return p.slice(-2).join("."); }
function parseLU(s){ const urls=[], mails=[]; String(s||"").replace(/<([^>]+)>/g,(_,u)=>{ u=u.trim(); if (/^https?:/i.test(u)) urls.push(u); else if (/^mailto:/i.test(u)) mails.push(u); }); return {urls, mails}; }
function parseMailto(m){ const u=m.replace(/^mailto:/i,""); const [addr,qs]=u.split("?"); const p=new URLSearchParams(qs||""); return { to: decodeURIComponent(addr), subject: p.get("subject")||"unsubscribe", body: p.get("body")||"unsubscribe" }; }

function ingest(m){
  if (!m.from || IGNORE.test(m.from.email)) return;
  const domain = domainOf(m.from.email), key = domain;
  const s = S.senders[key] || (S.senders[key] = { key, name:m.from.name, email:m.from.email, domain, count:0, last:0, unsubUrls:[], unsubMails:[], oneClick:"", subjects:[], src:{}, ids:{}, paidHits:0, promoHits:0, amount:null });
  s.src = s.src || {}; s.ids = s.ids || {}; s.src[m.src] = true; s.ids[m.src] = s.ids[m.src] || [];
  s.count++;
  const text = (m.subject||"") + " " + (m.snippet||"");
  if (m.date > s.last) { s.last = m.date; s.name = m.from.name || s.name; s.email = m.from.email; }
  const isPaid = PAID_STRICT.test(m.subject||"") || (PAID_STRICT.test(m.snippet||"") && !PROMO_RX.test(m.subject||""));
  if (isPaid) {
    s.paidHits = (s.paidHits||0) + 1;
    const a = parseAmounts(text)[0];
    if (a && (!s.amount || m.date >= (s.amount.at||0))) s.amount = { v:a.v, cur:a.cur, yearly: YEARLY_RX.test(text), at:m.date };
  }
  if (SUB_RX.test(m.subject||"") || (isPaid && SUB_RX.test(m.snippet||""))) s.subHits = (s.subHits||0) + 1;
  if (PROMO_RX.test(text)) s.promoHits = (s.promoHits||0) + 1;
  if (m.subject && s.subjects.length < 4 && !s.subjects.includes(m.subject)) s.subjects.push(m.subject);
  if (m.id && s.ids[m.src].length < 3 && !s.ids[m.src].includes(m.id)) s.ids[m.src].push(m.id);
  if (m.lu) { const p = parseLU(m.lu); p.urls.forEach(u=>{ if (!s.unsubUrls.includes(u)) s.unsubUrls.push(u); }); p.mails.forEach(u=>{ if (!s.unsubMails.includes(u)) s.unsubMails.push(u); }); if (/one-click/i.test(m.luPost||"") && p.urls[0]) s.oneClick = p.urls[0]; }
  if (DUE_RX.test(text) && !PROMO_RX.test(m.subject||"")) {
    const t = parseDueDate(text, m.date || Date.now());
    if (t) {
      const id = domain + ":" + new Date(t).toISOString().slice(0,10);
      if (!S.due.some(d => d.id === id)) {
        const a = parseAmounts(text)[0];
        S.due.push({ id, key, name: s.name, domain, date: t, kind: TRIAL_RX.test(text) ? "trial" : "renewal", subject: m.subject||"", amount: a ? toILS(a.v, a.cur) : null, src: m.src });
      }
    }
  }
}

// ---------- Gmail : OAuth Google + API ----------
const G = (function(){
  const BASE = ["https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.compose"];
  const MODIFY = "https://www.googleapis.com/auth/gmail.modify";
  const FILTERS = "https://www.googleapis.com/auth/gmail.settings.basic";
  const URL = "https://gmail.googleapis.com/gmail/v1/users/me/";
  let token = null, exp = 0, granted = new Set(), account = "";
  function ready(){ return new Promise((res, rej) => { let n=0; (function w(){ if (window.google && google.accounts && google.accounts.oauth2) return res(); if (++n > 100) return rej({ code:"gis", message:T("Le script de connexion Google n'a pas chargé (bloqueur de pub ?).","סקריפט ההתחברות של Google לא נטען (חוסם פרסומות?).") }); setTimeout(w,100); })(); }); }
  function getToken(extra, interactive){
    const need = [...BASE, ...(extra||[])];
    return new Promise(async (res, rej) => {
      if (token && Date.now() < exp - 60000 && need.every(s => granted.has(s))) return res(token);
      const cid = (S.settings.gClient||"").trim();
      if (!cid) return rej({ code:"no_client", message:T("Ajoute d'abord ton Client ID Google dans l'onglet Réglages.","הוסף קודם Client ID של Google בלשונית הגדרות.") });
      try { await ready(); } catch(e){ return rej(e); }
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: cid, scope: need.join(" "), include_granted_scopes: true,
        callback: r => {
          if (r.error) return rej({ code:r.error, message: r.error === "access_denied" ? T("Accès refusé par Google. Vérifie que ton adresse est dans « Test users » (console Google → Audience).","הגישה נדחתה. ודא שהכתובת שלך נמצאת ב-Test users.") : (r.error_description||r.error) });
          (r.scope||"").split(" ").forEach(s => granted.add(s));
          if (!granted.has(BASE[0])) return rej({ code:"scope", message:T("Coche l'accès en lecture Gmail dans la fenêtre Google.","סמן את הרשאת הקריאה ב-Gmail.") });
          if (extra && extra.some(s => !granted.has(s))) return rej({ code:"scope", message:T("Permission supplémentaire refusée.","ההרשאה הנוספת נדחתה.") });
          token = r.access_token; exp = Date.now() + (+r.expires_in||3600)*1000; res(token);
        },
        error_callback: e => rej({ code: e.type||"popup", message: e.type === "popup_closed" ? T("Fenêtre Google fermée.","חלון Google נסגר.") : T("Fenêtre Google bloquée : autorise les popups pour ce site.","החלון נחסם — אפשר חלונות קופצים לאתר.") })
      });
      tc.requestAccessToken({ prompt: (interactive || (extra && extra.length)) ? "consent" : "" });
    });
  }
  async function api(path, opts, extra){
    const t = await getToken(extra);
    const go = () => fetch(URL + path, Object.assign({}, opts, { headers: Object.assign({ Authorization: "Bearer " + t }, (opts && opts.headers) || {}) }));
    let r = await go();
    if (r.status === 429 || r.status >= 500) { await new Promise(x => setTimeout(x, 1500 + Math.random()*1000)); r = await go(); }
    if (r.status === 401) { token = null; throw { code:"auth", message:T("Session Google expirée : reconnecte-toi.","פג תוקף החיבור ל-Google — התחבר מחדש.") }; }
    if (r.status === 204) return {};
    if (!r.ok) { let m = await r.text(); try { m = JSON.parse(m).error.message; } catch(e){} throw { code:"http"+r.status, message:m }; }
    return r.json();
  }
  const hdrs = msg => { const o = {}; ((msg.payload && msg.payload.headers) || []).forEach(h => o[h.name.toLowerCase()] = h.value); return o; };

  async function login(){
    await getToken(null, true);
    const p = await api("profile"); account = p.emailAddress;
    return { account, total: p.messagesTotal || 0 };
  }
  function logout(){ try { if (token) google.accounts.oauth2.revoke(token); } catch(e){} token = null; granted.clear(); account = ""; }

  async function listIds(q, max, onPage){
    const ids = []; let pt = null;
    do {
      const r = await api("messages?maxResults=500&q=" + encodeURIComponent(q) + (pt ? "&pageToken=" + pt : ""));
      (r.messages||[]).forEach(m => ids.push(m.id));
      pt = r.nextPageToken; if (onPage) onPage(ids.length);
    } while (pt && (!max || ids.length < max));
    return max ? ids.slice(0, max) : ids;
  }

  async function scan(per, max, progress){
    const when = per === "all" ? "" : " newer_than:" + per;
    const Q = [
      'unsubscribe' + when, '(désabonner OR désinscrire OR désinscription)' + when, '(הסרה OR "להסרה" OR "הסר מרשימת")' + when,
      'category:promotions' + when,
      '(subscription OR abonnement OR מנוי OR renewal OR renouvellement OR "free trial")' + when,
      '(receipt OR invoice OR facture OR קבלה OR חשבונית)' + when,
      '("trial ends" OR "trial will end" OR "will renew" OR "will be renewed" OR "auto-renew" OR "renews on" OR "fin de votre essai" OR "sera renouvelé" OR "renouvellement automatique" OR "תקופת הניסיון" OR "יחודש" OR "חידוש אוטומטי") newer_than:120d'
    ];
    const seen = new Set(), ids = [];
    for (let i = 0; i < Q.length; i++) {
      progress(0.02 + 0.18 * i / Q.length, T("Recherche Gmail ","חיפוש ב-Gmail ") + (i+1) + "/" + Q.length);
      const got = await listIds(Q[i], max ? Math.min(max, 5000) : 50000);
      got.forEach(id => { if (!seen.has(id)) { seen.add(id); ids.push(id); } });
      logl("Gmail requête " + (i+1) + " → " + got.length + " (cumul unique " + ids.length + ")");
    }
    const list = max ? ids.slice(0, max) : ids;
    let done = 0, fail = 0;
    await pool(list, 12, async id => {
      try {
        const m = await api("messages/" + id + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=List-Unsubscribe&metadataHeaders=List-Unsubscribe-Post");
        const h = hdrs(m);
        ingest({ src:"gmail", from: parseFrom(h.from), subject: h.subject||"", snippet: (m.snippet||"").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,"&"), date: +m.internalDate || Date.parse(h.date) || 0, id, lu: h["list-unsubscribe"]||"", luPost: h["list-unsubscribe-post"]||"" });
      } catch(e){ fail++; if (e.code === "auth") throw e; }
      done++; if (done % 25 === 0) progress(0.2 + 0.8 * done / list.length, T("Lecture Gmail ","קריאה מ-Gmail ") + done + "/" + list.length);
    });
    return { read: list.length, fail };
  }

  // Dedicated metadata-only identity scan; never reads message bodies or invokes mail mutations.
  async function scanIdentity(onEvidence, progress){
    if (!account || !token || Date.now() >= exp) throw new Error(T("Reconnecte Gmail.","חבר את Gmail מחדש."));
    const mailbox = account, activeToken = token;
    const getIdentity = async path => {
      if (token !== activeToken || account !== mailbox || Date.now() >= exp) throw new Error("session changed");
      const r = await fetch(URL + path, {headers:{Authorization:"Bearer " + activeToken}});
      if (!r.ok) throw new Error("identity HTTP " + r.status);
      return r.json();
    };
    const profile = await getIdentity("profile");
    if (DesaboIdentity.normalizeMailbox(profile.emailAddress) !== DesaboIdentity.normalizeMailbox(mailbox)) throw new Error("mailbox mismatch");
    const identityIds = async q => {
      let pageToken="", ids=[];
      do {
        const r = await getIdentity("messages?maxResults=300&q="+encodeURIComponent(q)+(pageToken?"&pageToken="+encodeURIComponent(pageToken):""));
        ids.push(...(r.messages||[]).map(m=>m.id).filter(Boolean)); pageToken=r.nextPageToken||"";
      } while(pageToken && ids.length<300);
      return {ids:ids.slice(0,300), partial:!!pageToken || ids.length>300};
    };
    const queries = [
      '{subject:"welcome to" subject:"account created" subject:"your new account" subject:"registration confirmation" subject:"bienvenue chez" subject:"bienvenue sur" subject:"compte créé" subject:"ברוכים הבאים" subject:"ברוך הבא"}',
      '{subject:"verify your email" subject:"confirm your email" subject:"verification code" subject:"confirm your account" subject:"code de vérification" subject:"confirmez votre adresse" subject:"אימות חשבון" subject:"קוד אימות"}',
      '{subject:"security alert" subject:"password reset" subject:"new login" subject:"new sign-in" subject:"alerte de sécurité" subject:"nouvelle connexion" subject:"התראת אבטחה" subject:"כניסה חדשה"}',
      '{subject:invoice subject:receipt subject:facture subject:reçu subject:חשבונית subject:קבלה}'
    ];
    const ids = new Set(); let partial = false, failed = 0, read = 0;
    for (let i=0; i<queries.length; i++){
      progress(i / queries.length * .25);
      const found = await identityIds(queries[i]);
      if (found.partial) partial = true;
      found.ids.forEach(id => ids.add(id));
    }
    const list = [...ids]; let attempted=0;
    await pool(list, 6, async id => {
      try {
        if (!token || Date.now() >= exp || account !== mailbox) throw new Error("session changed");
        const m = await getIdentity("messages/" + encodeURIComponent(id) + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject");
        if (account !== mailbox) throw new Error("session changed");
        const h = hdrs(m), from = parseFrom(h.from);
        if (from) onEvidence({mailbox, from:from.email, subject:h.subject||"", provider:"gmail", date:+m.internalDate||0});
        read++;
      } catch(e) { failed++; partial = true; }
      attempted++; if (attempted%20===0 || attempted===list.length) progress(.25 + .75*attempted/Math.max(1,list.length));
    });
    return {read, failed, partial};
  }

  function b64d(s){ try { const b = atob(s.replace(/-/g,"+").replace(/_/g,"/")); return new TextDecoder().decode(Uint8Array.from(b, c => c.charCodeAt(0))); } catch(e){ return ""; } }
  function bodyText(p, acc){ acc = acc || []; if (!p) return acc; if (p.body && p.body.data) acc.push(b64d(p.body.data)); (p.parts||[]).forEach(x => bodyText(x, acc)); return acc; }
  async function fullMessage(id){ const m = await api("messages/" + id + "?format=full"); return { headers: hdrs(m), body: bodyText(m.payload).join("\n") }; }

  function b64url(str){ const bytes = new TextEncoder().encode(str); let bin = ""; bytes.forEach(x => bin += String.fromCharCode(x)); return btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); }
  function mime(to, subject, body){ const enc = s => "=?UTF-8?B?" + btoa(String.fromCharCode(...new TextEncoder().encode(s))) + "?="; return b64url(["To: " + to, "Subject: " + enc(subject), "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: 8bit", "", body].join("\r\n")); }
  const draft = (to, su, body) => api("drafts", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ message:{ raw: mime(to, su, body) } }) });
  const send = (to, su, body) => api("messages/send", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ raw: mime(to, su, body) }) });

  // point 4 — encore des mails après la désinscription ?
  async function countSince(domain, ts){
    const r = await api("messages?maxResults=50&q=" + encodeURIComponent("from:" + domain + " after:" + Math.floor(ts/1000)));
    return r.resultSizeEstimate || (r.messages||[]).length;
  }
  // point 4 — bloquer : filtre Gmail → corbeille (repli : archive + libellé)
  async function block(domain){
    const sc = [FILTERS, MODIFY];
    try {
      await api("settings/filters", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ criteria:{ from: domain }, action:{ addLabelIds:["TRASH"], removeLabelIds:["INBOX","UNREAD"] } }) }, sc);
      return "trash";
    } catch(e) {
      if (e.code === "auth" || e.code === "no_client" || e.code === "scope") throw e;
      logl("Filtre corbeille refusé (" + e.message + "), repli archive + libellé");
      const labels = await api("labels", null, sc);
      let lab = (labels.labels||[]).find(l => l.name === "Désabo/Bloqués");
      if (!lab) lab = await api("labels", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ name:"Désabo/Bloqués", labelListVisibility:"labelShow", messageListVisibility:"show" }) }, sc);
      await api("settings/filters", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ criteria:{ from: domain }, action:{ addLabelIds:[lab.id], removeLabelIds:["INBOX","UNREAD"] } }) }, sc);
      return "archive";
    }
  }
  // point 5 — nettoyer les anciens mails d'un expéditeur
  async function countFrom(domain){ const ids = await listIds("from:" + domain, 20000); return ids; }
  async function clean(ids, mode, progress){
    await getToken([MODIFY]);
    if (mode === "archive") {
      for (let i = 0; i < ids.length; i += 1000) { await api("messages/batchModify", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ ids: ids.slice(i, i+1000), removeLabelIds:["INBOX"] }) }, [MODIFY]); progress && progress(Math.min(1,(i+1000)/ids.length)); }
    } else {
      let n = 0;
      await pool(ids, 10, async id => { await api("messages/" + id + "/trash", { method:"POST" }, [MODIFY]); n++; if (n % 20 === 0 && progress) progress(n/ids.length); });
    }
    return ids.length;
  }
  return { login, logout, scan, scanIdentity, fullMessage, draft, send, countSince, block, countFrom, clean, get account(){ return account; }, get connected(){ return !!token && Date.now() < exp; } };
})();
