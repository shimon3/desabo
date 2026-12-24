// ---------- statuts & économies ----------
const ST_LABEL = () => ({ cancel:T("À résilier","לביטול"), keep:T("À garder","לשמור"), done:T("Fait","בוצע"), ignore:T("Pas un abo","לא מנוי") });
function setSt(key, v, monthly){
  if (S.status[key] === v) { delete S.status[key]; if (v === "done") delete S.meta[key]; }
  else {
    S.status[key] = v;
    if (v === "done") S.meta[key] = { at: Date.now(), monthly: monthly || 0 };
    else delete S.meta[key];
  }
  save();
}
function itemMonthlyByKey(key){
  if (key.startsWith("bank:")) { const r = RECURRING.find(x => x.key === key); return monthlyOf(key, r ? r.monthly : 0); }
  if (key.startsWith("svc:")) return monthlyOf(key, +S.svcPrice[key.slice(4)] || 0);
  const s = S.senders[key]; return monthlyOf(key, s ? senderMonthly(s) : 0);
}
function markDone(key){ if (S.status[key] !== "done") setSt(key, "done", itemMonthlyByKey(key)); }

// liste unifiée des abonnements payants, dédoublonnée par service
function paidItems(){
  const items = [], seen = {};
  const push = (it) => { const ent = it.svc || it.key; if (seen[ent]) { seen[ent].alt.push(it.key); if (!seen[ent].monthly && it.monthly) seen[ent].monthly = it.monthly; return; } it.alt = []; seen[ent] = it; items.push(it); };
  RECURRING.filter(r => S.status[r.key] !== "ignore").forEach(r => push({ key:r.key, name:r.label, src:T("Relevé","דף חיובים"), monthly: monthlyOf(r.key, r.monthly), svc:r.svc }));
  Object.keys(S.svcHave).filter(id => S.svcHave[id]).forEach(id => { const c = allServices().find(x => x.id === id); if (c) push({ key:"svc:"+id, name:c.n, src:T("Catalogue","קטלוג"), monthly: monthlyOf("svc:"+id, +S.svcPrice[id]||0), svc:id }); });
  Object.values(S.senders).filter(s => typeOf(s) === "paid" || (typeOf(s) === "maybe" && s.amount)).forEach(s => { const c = catalogFor(s.domain, s.name); push({ key:s.key, name:s.name, src:T("Mails","מיילים"), monthly: monthlyOf(s.key, senderMonthly(s)), svc: c ? c.id : null }); });
  items.forEach(it => { const keys = [it.key, ...it.alt]; it.status = keys.map(k => S.status[k]).find(v => v === "done") || S.status[it.key] || ""; const c = it.svc && allServices().find(x => x.id === it.svc); it.url = c ? c.u : ""; });
  return items;
}
function totals(){
  const items = paidItems();
  const monthly = items.filter(i => i.status !== "done").reduce((a,i) => a + (i.monthly||0), 0);
  let saved = 0, savedYear = 0;
  Object.entries(S.meta).forEach(([k, m]) => { if (S.status[k] !== "done") return; const mo = m.monthly || itemMonthlyByKey(k); saved += mo * Math.max(0, Date.now() - m.at) / (30.44*DAY); savedYear += mo * 12; });
  return { items, monthly, saved, savedYear };
}

// ---------- en-tête, stats, alertes ----------
function renderStats(){
  const t = totals();
  $("#sMonthly").textContent = ils(t.monthly); $("#sSaved").textContent = ils(t.saved);
  const soon = S.due.filter(d => d.date >= Date.now() - DAY && d.date <= Date.now() + 7*DAY && !d.done);
  $("#sDue").textContent = soon.length;
  $("#sTotal").textContent = Object.keys(S.senders).length + RECURRING.length;
  $("#kMonthly").textContent = ils(t.monthly); $("#kYearly").textContent = ils(t.monthly*12);
  $("#kSaved").textContent = ils(t.saved); $("#kSavedYear").textContent = ils(t.savedYear);
  $("#alerts").innerHTML = soon.length ? '<div class="banner b-warn"><b>' + T("Bientôt : ","בקרוב: ") + '</b>' + soon.map(d => esc(d.name) + " — " + (d.kind==="trial"?T("fin d'essai","סוף ניסיון"):T("renouvellement","חידוש")) + " " + fmtDate(d.date)).join(" · ") + ' — <a href="#echeances">' + T("voir","לצפייה") + '</a></div>' : "";
}
function renderSecBadge(){
  const b = $("#secBadge");
  if (API.ok && API.access) b.textContent = "🔒 " + API.user;
  else if (API.err === "access_required") b.textContent = T("🔓 Worker actif — active Cloudflare Access","🔓 Worker פעיל — הפעל Cloudflare Access");
  else b.textContent = T("Mode site statique","מצב אתר סטטי");
}

// ---------- onglets ----------
function show(v){
  if (!document.getElementById("v-" + v)) v = "scanner";
  $$("section.view").forEach(s => s.classList.toggle("on", s.id === "v-" + v));
  $$("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.v === v));
  renderView(v);
}
function renderView(v){
  ({ identite:renderIdentity, scanner:renderSenders, releve:renderBank, payants:renderSvc, echeances:renderDue, mails:renderMailProviders, suivi:renderTrack, reglages:renderSettings })[v]?.();
}
function curView(){ return (location.hash.slice(1) || "scanner"); }
window.addEventListener("hashchange", () => show(curView()));
function renderAll(){ refreshRecurring(); applyI18n(); renderStats(); renderSecBadge(); renderView(curView()); renderConn(); }

// ---------- 1. connexion & scan ----------
function connStatus(html, cls){ $("#connStatus").innerHTML = html ? '<div class="banner ' + (cls||"b-info") + '">' + html + '</div>' : ""; }
function renderConn(){
  const g = G.connected, o = O.connected;
  $("#gState").className = "pill " + (g ? "p-on" : "p-off"); $("#gState").textContent = g ? (G.account || T("connecté","מחובר")) : T("non connecté","לא מחובר");
  $("#oState").className = "pill " + (o ? "p-on" : "p-off"); $("#oState").textContent = o ? T("connecté","מחובר") : T("non connecté","לא מחובר");
  $("#gLogout").classList.toggle("hidden", !g); $("#oLogout").classList.toggle("hidden", !o);
}
$("#gLogin").onclick = async () => {
  try { const r = await G.login(); if (!S.me.email) { S.me.email = r.account; save(); }
    connStatus("Gmail : <b>" + esc(r.account) + "</b> — " + r.total.toLocaleString() + T(" mails dans la boîte."," מיילים בתיבה."), "b-ok"); }
  catch(e){ connStatus(esc(e.message||e), "b-err"); }
  renderConn(); renderMailProviders();
};
$("#gLogout").onclick = () => { G.logout(); renderConn(); };
$("#oLogin").onclick = async () => {
  try { const r = await O.login(); if (!S.me.email) { S.me.email = r.account; save(); } connStatus("Outlook : <b>" + esc(r.account) + "</b>", "b-ok"); }
  catch(e){ connStatus(esc(e.message||e), "b-err"); }
  renderConn(); renderMailProviders();
};
$("#oLogout").onclick = () => { O.logout(); renderConn(); };

function setScan(html, cls){ $("#scanStatus").innerHTML = html ? '<div class="banner ' + (cls||"b-info") + '">' + html + '</div>' : ""; }
function setProg(p){ const b = $("#prog"); if (p == null) { b.classList.add("hidden"); return; } b.classList.remove("hidden"); b.firstElementChild.style.width = Math.round(p*100) + "%"; }
$("#btnScan").onclick = async () => {
  const btn = $("#btnScan"); btn.disabled = true;
  const per = $("#period").value, max = +$("#maxScan").value;
  if (!G.connected && !O.connected) {
    try { if (S.settings.gClient) await $("#gLogin").onclick(); } catch(e){}
    if (!G.connected && !O.connected) { setScan(T("Connecte d'abord Gmail ou Outlook ci-dessus.","חבר קודם את Gmail או Outlook."), "b-warn"); btn.disabled = false; return; }
  }
  const prov = [G.connected && ["Gmail", G], O.connected && ["Outlook", O]].filter(Boolean);
  let read = 0, fail = 0;
  for (const [name, P] of prov) {
    try {
      const r = await P.scan(per, max, (p, msg) => { setProg(p); setScan(name + " — " + esc(msg)); });
      read += r.read; fail += r.fail;
    } catch(e){ setScan(name + " : " + esc(e.message||e), "b-err"); logl("ERR " + name + " " + (e.message||e)); }
  }
  save(); setProg(null); btn.disabled = false;
  const all = Object.values(S.senders);
  setScan(T("<b>","<b>") + all.length + T("</b> expéditeurs sur "," </b>שולחים מתוך ") + read + T(" mails"," מיילים") + (fail ? " (" + fail + T(" illisibles"," לא נקראו") + ")" : "") +
    T(" — dont <b>"," — מתוכם <b>") + all.filter(s => typeOf(s) === "paid").length + T("</b> payants, <b>","</b> בתשלום, <b>") + all.filter(s => s.oneClick).length + T("</b> désinscriptibles en 1 clic, <b>","</b> ניתנים להסרה בלחיצה, <b>") + S.due.filter(d => d.date > Date.now()).length + T("</b> échéances à venir.","</b> מועדים קרובים."), "b-ok");
  renderAll();
};

// ---------- 1. tableau des expéditeurs ----------
let filter = "all"; const selected = new Set();
function typePill(t){ return t === "paid" ? '<span class="pill p-paid">' + T("Payant","בתשלום") + '</span>' : t === "maybe" ? '<span class="pill p-maybe">' + T("Payant ?","אולי בתשלום") + '</span>' : '<span class="pill p-news">' + T("Newsletter","ניוזלטר") + '</span>'; }
function statusPill(st){ return st ? '<span class="pill p-' + (st==="ignore"?"done":st) + '">' + ST_LABEL()[st] + '</span>' : '<span class="muted">—</span>'; }
function rowsFiltered(){
  const q = $("#q").value.trim().toLowerCase();
  const rank = { paid:0, maybe:1, news:2 };
  return Object.values(S.senders).filter(s => {
    if (q && !(s.name + " " + s.domain + " " + s.email).toLowerCase().includes(q)) return false;
    const st = S.status[s.key], ty = typeOf(s);
    if (["paid","maybe","news"].includes(filter)) return ty === filter;
    if (["cancel","keep","done"].includes(filter)) return st === filter;
    return true;
  }).sort((a,b) => rank[typeOf(a)] - rank[typeOf(b)] || b.count - a.count);
}
function renderSenders(){
  const tb = $("#tbody");
  if (!Object.keys(S.senders).length) { tb.innerHTML = '<tr><td colspan="8" class="empty">' + T("Connecte ta boîte puis lance l'analyse.","חבר את התיבה והתחל סריקה.") + '</td></tr>'; updSel(); return; }
  const rows = rowsFiltered();
  if (!rows.length) { tb.innerHTML = '<tr><td colspan="8" class="empty">' + T("Rien dans ce filtre.","אין תוצאות.") + '</td></tr>'; updSel(); return; }
  tb.innerHTML = rows.slice(0, 1500).map(s => {
    const st = S.status[s.key], ty = typeOf(s), c = catalogFor(s.domain, s.name), mo = senderMonthly(s);
    const link = s.unsubUrls[0];
    const src = Object.keys(s.src||{}).map(x => x === "outlook" ? "Outlook" : "Gmail").join(" + ");
    return '<tr class="' + (st === "done" ? "st-done" : "") + '" data-k="' + esc(s.key) + '">' +
      '<td><input type="checkbox" class="sel" ' + (selected.has(s.key) ? "checked" : "") + '></td>' +
      '<td class="sender"><b>' + esc(s.name) + '</b><small>' + esc(s.email) + ' · ' + src + '</small>' + (s.subjects[0] ? '<br><small>« ' + esc(s.subjects[0].slice(0,70)) + ' »</small>' : '') + '</td>' +
      '<td class="hide-sm">' + s.count + '</td><td class="hide-sm">' + fmtDate(s.last) + '</td>' +
      '<td>' + typePill(ty) + '</td>' +
      '<td>' + (s.amount && mo ? ils2(mo) + (s.amount.yearly ? '<br><small class="muted">' + T("annuel","שנתי") + '</small>' : '<br><small class="muted">' + T("/mois","לחודש") + '</small>') : '<span class="muted">—</span>') + '</td>' +
      '<td>' + statusPill(st) + '</td>' +
      '<td><div class="acts">' +
        (s.oneClick ? '<button class="danger" data-act="unsub">' + T("Désinscrire (1 clic)","הסר (לחיצה)") + '</button>'
          : s.unsubMails[0] ? '<button class="danger" data-act="unsub">' + T("Désinscrire (mail)","הסר (מייל)") + '</button>'
          : link ? (API.browser ? '<button class="danger" data-act="unsub">' + T("Désinscrire (auto)","הסר (אוטומטי)") + '</button>' : '') + '<a class="btn primary" target="_blank" rel="noopener" href="' + esc(link) + '" data-act="opened">' + T("Page ↗","דף ↗") + '</a>'
          : '<button data-act="find">' + T("Trouver le lien","מצא קישור") + '</button>') +
        (c && c.u && !c.promo ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(c.u) + '">' + T("Résilier ↗","ביטול ↗") + '</a>' : '') +
        '<button data-act="mail">' + T("Mail","מייל") + '</button>' +
        '<button data-act="clean">' + T("Nettoyer","ניקוי") + '</button>' +
        (s.src && s.src.gmail ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(gmailSearch("from:" + s.domain)) + '">' + T("Voir","הצג") + '</a>' : '') +
        '<button data-act="cancel" title="' + T("À résilier","לביטול") + '">✕</button><button data-act="keep" title="' + T("À garder","לשמור") + '">✓</button><button data-act="done">' + T("Fait","בוצע") + '</button>' +
      '</div></td></tr>';
  }).join("");
  updSel();
}
function updSel(){ $("#selCount").textContent = selected.size + T(" sélectionné(s)"," נבחרו"); }
$("#tbody").addEventListener("change", e => { if (e.target.classList.contains("sel")) { const k = e.target.closest("tr").dataset.k; e.target.checked ? selected.add(k) : selected.delete(k); updSel(); } });
$("#tbody").addEventListener("click", async e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const k = b.closest("tr").dataset.k, s = S.senders[k], a = b.dataset.act;
  if (a === "opened") { markDone(k); setTimeout(() => { renderSenders(); renderStats(); }, 300); toast(T("Marqué fait — confirme sur la page ouverte","סומן כבוצע — אשר בדף שנפתח")); return; }
  if (a === "unsub") { b.disabled = true; b.textContent = "…"; try { const r = await unsubscribeSender(s); if (r.ok) { markDone(k); toast("✓ " + s.domain + " — " + r.detail); } else { if (r.manual) window.open(r.manual, "_blank", "noopener"); toast(r.detail); setSt(k, "cancel"); } } catch(err){ toast(err.message || String(err)); } renderSenders(); renderStats(); return; }
  if (a === "find") { b.disabled = true; b.textContent = "…"; let ok = false; try { ok = await findLinks(s); } catch(err){ toast(err.message||String(err)); } toast(ok ? T("Lien trouvé","נמצא קישור") : T("Pas de lien : utilise « Mail »","אין קישור — השתמש ב«מייל»")); renderSenders(); return; }
  if (a === "mail") { openMailFor(s.name || s.domain, s.unsubMails[0] ? parseMailto(s.unsubMails[0]).to : s.email, langFor(s.domain), typeOf(s) === "news" ? "unsub" : "cancel"); return; }
  if (a === "clean") { openClean([s]); return; }
  if (a === "done") markDone(k); else setSt(k, a);
  renderSenders(); renderStats();
});
$("#filters").addEventListener("click", e => { const c = e.target.closest(".chip"); if (!c) return; filter = c.dataset.f; $$("#filters .chip").forEach(x => x.classList.toggle("on", x === c)); renderSenders(); });
$("#q").addEventListener("input", renderSenders);
$("#selAll").addEventListener("change", e => { rowsFiltered().forEach(s => e.target.checked ? selected.add(s.key) : selected.delete(s.key)); renderSenders(); });
const selSenders = () => [...selected].map(k => S.senders[k]).filter(Boolean);
$("#bulkCancel").onclick = () => { selected.forEach(k => S.status[k] = "cancel"); save(); renderSenders(); renderStats(); };
$("#bulkKeep").onclick = () => { selected.forEach(k => S.status[k] = "keep"); save(); renderSenders(); renderStats(); };

// désinscription en masse (points 4 & 7)
$("#bulkUnsub").onclick = () => {
  const list = selSenders(); if (!list.length) { toast(T("Sélectionne d'abord des lignes","בחר קודם שורות")); return; }
  openModal('<h3>' + T("Désinscrire ","הסרה של ") + list.length + T(" expéditeur(s)"," שולחים") + '</h3>' +
    '<ol class="steps"><li>' + T("<b>1 clic</b> (standard RFC 8058) : envoyé directement.","<b>לחיצה אחת</b> (RFC 8058): נשלח ישירות.") + '</li><li>' + T("<b>Adresse de désinscription</b> fournie : un mail « unsubscribe » part de ta boîte.","<b>כתובת הסרה</b>: נשלח מייל unsubscribe מהתיבה שלך.") + '</li><li>' +
    (API.browser ? T("<b>Page web</b> : un navigateur Cloudflare l'ouvre et clique pour toi.","<b>דף אינטרנט</b>: דפדפן של Cloudflare פותח ולוחץ בשבילך.") : T("<b>Page web</b> : listée pour que tu l'ouvres (active le Worker pour l'automatiser).","<b>דף אינטרנט</b>: יוצג לפתיחה ידנית.")) + '</li></ol>' +
    '<label class="row tight"><input type="checkbox" id="uaSend" checked> ' + T("Envoyer automatiquement les mails de désinscription","שלח אוטומטית מיילי הסרה") + '</label>' +
    (API.browser ? '<label class="row tight"><input type="checkbox" id="uaBrowser" checked> ' + T("Utiliser le navigateur automatique pour les pages","השתמש בדפדפן אוטומטי לדפים") + '</label>' : '') +
    '<div class="row mt"><button class="danger" id="uaGo">' + T("Lancer","התחל") + '</button><button id="uaClose">' + T("Fermer","סגור") + '</button></div>' +
    '<div class="progress hidden" id="uaProg"><i></i></div><div id="uaOut" class="log mt hidden" style="max-height:260px"></div><div id="uaLinks"></div>');
  $("#uaClose").onclick = () => { closeModal(); renderAll(); };
  $("#uaGo").onclick = async () => {
    $("#uaGo").disabled = true; const out = $("#uaOut"); out.classList.remove("hidden"); $("#uaProg").classList.remove("hidden");
    const manual = []; let ok = 0, i = 0;
    for (const s of list) {
      try {
        const r = await unsubscribeSender(s, { sendMail: $("#uaSend").checked, browser: $("#uaBrowser") ? $("#uaBrowser").checked : false });
        if (r.ok) { markDone(s.key); ok++; out.textContent += "✓ " + s.domain + " — " + r.how + " " + (r.detail||"") + "\n"; }
        else { setSt(s.key, "cancel"); if (r.manual) manual.push([s, r.manual]); out.textContent += (r.manual ? "→ " : "✕ ") + s.domain + " — " + (r.detail||"") + "\n"; }
      } catch(e){ out.textContent += "✕ " + s.domain + " : " + (e.message||e) + "\n"; if (/auth|no_client|login/.test(e.code||"")) break; }
      i++; $("#uaProg").firstElementChild.style.width = Math.round(100*i/list.length) + "%"; out.scrollTop = out.scrollHeight;
    }
    out.textContent += "\n" + ok + T(" désinscription(s) automatiques."," הסרות אוטומטיות.");
    if (manual.length) $("#uaLinks").innerHTML = '<h3 class="mt">' + T("À finir à la main (","להשלים ידנית (") + manual.length + ')</h3>' + manual.map(([s, u]) => '<div class="row" style="padding:4px 0"><span class="grow">' + esc(s.name) + ' <small class="muted">' + esc(s.domain) + '</small></span><a class="btn primary" target="_blank" rel="noopener" href="' + esc(u) + '" onclick="markDone(\'' + esc(s.key) + '\')">' + T("Ouvrir ↗","פתח ↗") + '</a></div>').join("");
    $("#uaGo").disabled = false;
  };
};

// brouillons de résiliation en masse
$("#bulkDrafts").onclick = () => {
  const list = selSenders(); if (!list.length) { toast(T("Sélectionne d'abord des lignes","בחר קודם שורות")); return; }
  openModal('<h3>' + list.length + T(" brouillon(s)"," טיוטות") + '</h3><p class="muted">' + T("Un mail écrit est préparé pour chaque expéditeur et rangé dans tes Brouillons : tu relis et tu envoies.","לכל שולח תוכן מכתב שיישמר בטיוטות — קרא ושלח.") + '</p>' +
    '<label class="f">' + T("Type","סוג") + '<select id="bdType"><option value="cancel">' + T("Résiliation d'abonnement","ביטול מנוי") + '</option><option value="unsub">' + T("Désinscription newsletter","הסרה מדיוור") + '</option><option value="gdpr">' + T("Suppression des données","מחיקת מידע") + '</option></select></label>' +
    '<div class="row mt"><button class="primary" id="bdGo">' + T("Créer les brouillons","צור טיוטות") + '</button><button onclick="closeModal()">' + T("Fermer","סגור") + '</button></div><div id="bdOut" class="log mt hidden"></div>');
  $("#bdGo").onclick = async () => {
    const type = $("#bdType").value, out = $("#bdOut"); out.classList.remove("hidden"); $("#bdGo").disabled = true; let ok = 0;
    for (const s of list) {
      await findLinks(s).catch(() => {});
      let to = s.email, su, body;
      if (type === "unsub" && s.unsubMails[0]) { const m = parseMailto(s.unsubMails[0]); to = m.to; su = m.subject; body = m.body; }
      else { const t = tpl(type, langFor(s.domain), s.name || s.domain); su = t.s; body = t.b; }
      try { await provOf(s).draft(to, su, body); ok++; out.textContent += "✓ " + s.domain + " → " + to + "\n"; if (!S.status[s.key]) S.status[s.key] = "cancel"; }
      catch(e){ out.textContent += "✕ " + s.domain + " : " + (e.message||e) + "\n"; if (/auth|no_client|login/.test(e.code||"")) break; }
    }
    save(); out.textContent += "\n" + ok + T(" brouillon(s) créé(s)."," טיוטות נוצרו."); $("#bdGo").disabled = false; renderSenders();
  };
};

// nettoyage (point 5)
$("#bulkClean").onclick = () => { const l = selSenders(); if (!l.length) { toast(T("Sélectionne d'abord des lignes","בחר קודם שורות")); return; } openClean(l); };
function openClean(list){
  openModal('<h3>' + T("Nettoyer les anciens mails","ניקוי מיילים ישנים") + '</h3><p class="muted">' + list.map(s => esc(s.domain)).join(", ") + '</p><div id="clCount" class="banner b-info">' + T("Comptage…","סופר…") + '</div>' +
    '<div class="row mt"><button id="clArch">' + T("Archiver (sortir de la boîte de réception)","העבר לארכיון") + '</button><button class="danger" id="clTrash">' + T("Mettre à la corbeille","העבר לאשפה") + '</button><button onclick="closeModal()">' + T("Fermer","סגור") + '</button></div>' +
    '<div class="progress hidden" id="clProg"><i></i></div><div class="muted small mt">' + T("La corbeille Gmail/Outlook se vide seule après 30 jours : tu peux encore récupérer.","האשפה מתרוקנת אחרי 30 יום — אפשר עדיין לשחזר.") + '</div>');
  const jobs = [];
  (async () => {
    let total = 0;
    for (const s of list) for (const src of Object.keys(s.src||{gmail:1})) {
      const P = src === "outlook" ? O : G; if (!P.connected) continue;
      try { const ids = await P.countFrom(s.domain); jobs.push([P, ids, s]); total += ids.length; } catch(e){ logl("comptage " + s.domain + " : " + (e.message||e)); }
    }
    $("#clCount").innerHTML = "<b>" + total.toLocaleString() + "</b>" + T(" mails trouvés."," מיילים נמצאו.");
  })();
  const run = async mode => {
    $("#clArch").disabled = $("#clTrash").disabled = true; $("#clProg").classList.remove("hidden"); let n = 0;
    try { for (const [P, ids] of jobs) { n += await P.clean(ids, mode, p => $("#clProg").firstElementChild.style.width = Math.round(p*100) + "%"); } $("#clCount").className = "banner b-ok"; $("#clCount").textContent = n + (mode === "archive" ? T(" mails archivés."," מיילים הועברו לארכיון.") : T(" mails mis à la corbeille."," מיילים הועברו לאשפה.")); }
    catch(e){ $("#clCount").className = "banner b-err"; $("#clCount").textContent = e.message || String(e); }
    $("#clProg").firstElementChild.style.width = "100%";
  };
  $("#clArch").onclick = () => run("archive"); $("#clTrash").onclick = () => run("trash");
}

// ---------- 2. relevé bancaire ----------
function bankStatus(html, cls){ $("#bankStatus").innerHTML = html ? '<div class="banner ' + (cls||"b-info") + '">' + html + '</div>' : ""; }
async function handleBankFiles(files){
  if (!window.XLSX) { bankStatus(T("La bibliothèque Excel n'est pas chargée, recharge la page.","ספריית Excel לא נטענה — רענן."), "b-err"); return; }
  let added = 0, read = 0;
  const key = t => t.d + "|" + t.m + "|" + t.a, have = new Set((S.bank.tx||[]).map(key));
  for (const f of files) {
    try { const tx = await importBankFile(f); read += tx.length; tx.forEach(t => { if (!have.has(key(t))) { have.add(key(t)); S.bank.tx.push(t); added++; } }); S.bank.files.push({ name:f.name, at:Date.now(), n:tx.length }); logl("Relevé " + f.name + " : " + tx.length + " lignes"); }
    catch(e){ bankStatus(esc(f.name) + " : " + esc(e.message||e), "b-err"); }
  }
  const cutoff = Date.now() - 548*DAY; S.bank.tx = S.bank.tx.filter(t => t.d > cutoff);
  save(); refreshRecurring();
  bankStatus(read ? read + T(" opérations lues, "," פעולות נקראו, ") + added + T(" nouvelles. "," חדשות. ") + "<b>" + RECURRING.length + "</b>" + T(" prélèvements récurrents détectés."," חיובים חוזרים זוהו.") : T("Aucune opération reconnue. Vérifie que le fichier contient les colonnes date / commerçant / montant.","לא זוהו פעולות. ודא שיש עמודות תאריך / בית עסק / סכום."), read ? "b-ok" : "b-warn");
  renderBank(); renderStats();
}
$("#bankFile").addEventListener("change", e => { handleBankFiles([...e.target.files]); e.target.value = ""; });
const drop = $("#drop");
["dragenter","dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave","drop"].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove("over")));
$("#bankClear").onclick = () => { S.bank = { tx:[], files:[] }; Object.keys(S.status).filter(k => k.startsWith("bank:")).forEach(k => { delete S.status[k]; delete S.meta[k]; }); save(); refreshRecurring(); renderBank(); renderStats(); };
const FREQ = () => ({ month:T("mensuel","חודשי"), year:T("annuel","שנתי"), week:T("hebdo","שבועי"), unknown:T("1 débit (service connu)","חיוב אחד (שירות מוכר)") });
function renderBank(){
  const tx = S.bank.tx || [];
  $("#bankInfo").textContent = tx.length ? tx.length + T(" opérations du "," פעולות מ-") + fmtDate(Math.min(...tx.map(t=>t.d))) + T(" au "," עד ") + fmtDate(Math.max(...tx.map(t=>t.d))) : T("Aucun relevé importé.","לא יובא דף חיובים.");
  const body = $("#bankBody");
  if (!RECURRING.length) { body.innerHTML = '<tr><td colspan="7" class="empty">' + T("Importe un relevé pour voir tes prélèvements récurrents.","ייבא דף חיובים כדי לראות חיובים חוזרים.") + '</td></tr>'; return; }
  body.innerHTML = RECURRING.map(r => {
    const st = S.status[r.key], c = r.svc && allServices().find(x => x.id === r.svc);
    return '<tr class="' + (st === "done" || st === "ignore" ? "st-done" : "") + '" data-k="' + esc(r.key) + '">' +
      '<td class="sender"><b>' + esc(r.label) + '</b>' + (c ? '<small>' + esc(c.n) + '</small>' : '') + '</td>' +
      '<td>' + FREQ()[r.freq] + '<br><small class="muted">' + r.count + T(" débits"," חיובים") + '</small></td>' +
      '<td>' + ils2(r.avg) + '</td>' +
      '<td><input type="number" step="0.01" class="amt-in" data-mo value="' + (Math.round(monthlyOf(r.key, r.monthly)*100)/100) + '"></td>' +
      '<td class="hide-sm">' + fmtDate(r.last) + '</td>' +
      '<td>' + statusPill(st) + '</td>' +
      '<td><div class="acts">' + (c && c.u ? '<a class="btn primary" target="_blank" rel="noopener" href="' + esc(c.u) + '">' + T("Résilier ↗","ביטול ↗") + '</a>' : '') +
      '<button data-a="mail">' + T("Mail","מייל") + '</button><button data-a="cancel">✕</button><button data-a="done">' + T("Résilié","בוטל") + '</button><button data-a="ignore">' + T("Pas un abo","לא מנוי") + '</button></div></td></tr>';
  }).join("");
}
$("#bankBody").addEventListener("change", e => { if (e.target.dataset.mo !== undefined) { const k = e.target.closest("tr").dataset.k; S.monthly[k] = e.target.value; save(); renderStats(); } });
$("#bankBody").addEventListener("click", e => {
  const b = e.target.closest("[data-a]"); if (!b) return; const k = b.closest("tr").dataset.k, r = RECURRING.find(x => x.key === k);
  if (b.dataset.a === "mail") { const c = r.svc && allServices().find(x => x.id === r.svc); openMailFor(c ? c.n : r.label, (c && c.e) || "", /[֐-׿]/.test(r.label) || (c && c.c === "tv") ? "he" : "en", "cancel"); return; }
  if (b.dataset.a === "done") { if (S.status[k] === "done") setSt(k, "done"); else markDone(k); } else setSt(k, b.dataset.a);
  renderBank(); renderStats();
});

// ---------- 3. catalogue ----------
let cat = "all";
function detectedIds(){ const ids = new Set(); Object.values(S.senders).forEach(s => { const c = catalogFor(s.domain, s.name); if (c && !c.promo) ids.add(c.id); }); RECURRING.forEach(r => r.svc && ids.add(r.svc)); return ids; }
function renderSvc(){
  $("#catChips").innerHTML = ['<span class="chip ' + (cat==="all"?"on":"") + '" data-c="all">' + T("Tous","הכול") + '</span>', '<span class="chip ' + (cat==="have"?"on":"") + '" data-c="have">' + T("Ceux que j'ai","שיש לי") + '</span>'].concat(Object.entries(CATS).map(([k,v]) => '<span class="chip ' + (cat===k?"on":"") + '" data-c="' + k + '">' + T(v[0], v[1]) + '</span>')).join("");
  const q = $("#q2").value.trim().toLowerCase(), det = detectedIds();
  const list = allServices().filter(s => { if (q && !s.n.toLowerCase().includes(q)) return false; if (cat === "have") return S.svcHave[s.id] || det.has(s.id); if (cat !== "all") return s.c === cat; return true; })
    .sort((a,b) => (det.has(b.id) - det.has(a.id)) || ((S.svcHave[b.id]?1:0) - (S.svcHave[a.id]?1:0)));
  $("#svcGrid").innerHTML = list.map(s => {
    const st = S.status["svc:" + s.id] || "", note = Array.isArray(s.note) ? T(s.note[0], s.note[1] || s.note[0]) : (s.note||"");
    return '<div class="svc" data-id="' + esc(s.id) + '"><div class="top"><div><b>' + esc(s.n) + '</b><div class="note">' + esc(CATS[s.c] ? T(CATS[s.c][0], CATS[s.c][1]) : T("Perso","אישי")) + '</div></div>' + (det.has(s.id) ? '<span class="pill p-maybe">' + T("Repéré","זוהה") + '</span>' : '') + '</div>' +
      (note ? '<div class="note">' + esc(note) + '</div>' : '') +
      '<div class="row tight"><label class="row tight"><input type="checkbox" class="have" ' + (S.svcHave[s.id] ? "checked" : "") + '> ' + T("Je l'ai","יש לי") + '</label><span class="grow"></span><input type="number" step="0.01" min="0" class="amt-in price" placeholder="₪/' + T("mois","חודש") + '" value="' + esc(S.svcPrice[s.id] || "") + '"></div>' +
      '<div class="acts">' + (s.u ? '<a class="btn primary" target="_blank" rel="noopener" href="' + esc(s.u) + '">' + T("Résilier ↗","ביטול ↗") + '</a>' : '') + '<button data-a="mail">' + T("Mail de résiliation","מכתב ביטול") + '</button>' + ((s.d && s.d[0]) ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(gmailSearch("from:" + s.d[0])) + '">' + T("Mes mails","המיילים שלי") + '</a>' : '') + '</div>' +
      '<div class="acts"><button data-a="cancel" class="' + (st==="cancel"?"danger":"") + '">' + T("À résilier","לביטול") + '</button><button data-a="done" class="' + (st==="done"?"primary":"") + '">' + T("Résilié ✓","בוטל ✓") + '</button></div></div>';
  }).join("") || '<div class="empty">—</div>';
}
$("#catChips").addEventListener("click", e => { const c = e.target.closest(".chip"); if (!c) return; cat = c.dataset.c; renderSvc(); });
$("#q2").addEventListener("input", renderSvc);
$("#svcGrid").addEventListener("change", e => {
  const id = e.target.closest(".svc").dataset.id;
  if (e.target.classList.contains("have")) S.svcHave[id] = e.target.checked;
  if (e.target.classList.contains("price")) { S.svcPrice[id] = e.target.value; if (e.target.value) S.svcHave[id] = true; }
  save(); renderStats();
});
$("#svcGrid").addEventListener("click", e => {
  const b = e.target.closest("[data-a]"); if (!b) return; const id = b.closest(".svc").dataset.id, s = allServices().find(x => x.id === id);
  if (b.dataset.a === "mail") { openMailFor(s.n, s.e || "", s.c === "tv" || (s.d||[]).some(d => /\.il$/.test(d)) ? "he" : (s.id === "lemonde" ? "fr" : "en"), "cancel"); if (!s.e) toast(T("Ajoute l'email du service client","הוסף מייל של שירות הלקוחות")); return; }
  const k = "svc:" + id; S.svcHave[id] = true;
  if (b.dataset.a === "done") { if (S.status[k] === "done") setSt(k, "done"); else markDone(k); } else setSt(k, b.dataset.a);
  renderSvc(); renderStats();
});
$("#addSvc").addEventListener("submit", e => {
  e.preventDefault(); const n = $("#addName").value.trim(); if (!n) return;
  const id = "c" + Date.now();
  S.custom.unshift({ id, n, c:"other", u: $("#addUrl").value.trim(), e: $("#addEmail").value.trim(), d:[], kw:[n.toLowerCase()], note:[T("Ajouté par toi","נוסף על ידך"),""] });
  S.svcHave[id] = true; if ($("#addPrice").value) S.svcPrice[id] = $("#addPrice").value;
  save(); e.target.reset(); renderSvc(); renderStats(); toast(T("Ajouté","נוסף"));
});

// ---------- 4. échéances ----------
function gcalLink(d){
  const day = new Date(d.date - 2*DAY), ymd = x => x.toISOString().slice(0,10).replace(/-/g,"");
  const title = (d.kind === "trial" ? T("Fin d'essai ","סוף ניסיון ") : T("Renouvellement ","חידוש ")) + d.name + T(" — résilier avant le "," — לבטל לפני ") + fmtDate(d.date);
  return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(title) + "&dates=" + ymd(day) + "/" + ymd(new Date(day.getTime() + DAY)) + "&details=" + encodeURIComponent((d.subject||"") + (d.amount ? "\n" + ils2(d.amount) : "") + "\n" + location.origin);
}
function renderDue(){
  const now = Date.now();
  const list = S.due.filter(d => d.date > now - 14*DAY).sort((a,b) => a.date - b.date);
  $("#dueList").innerHTML = list.length ? list.map(d => {
    const days = Math.ceil((d.date - now) / DAY), c = catalogFor(d.domain, d.name);
    return '<div class="due ' + (d.done ? "past" : days < 0 ? "past" : days <= 7 ? "soon" : "") + '" data-id="' + esc(d.id) + '">' +
      '<div class="days">' + (days < 0 ? "✓" : days) + '<small>' + (days < 0 ? T("passé","עבר") : T("jours","ימים")) + '</small></div>' +
      '<div class="grow"><b>' + esc(d.name) + '</b> <span class="pill ' + (d.kind === "trial" ? "p-cancel" : "p-gold") + '">' + (d.kind === "trial" ? T("Fin d'essai","סוף ניסיון") : T("Renouvellement","חידוש")) + '</span><br><small class="muted">' + fmtDate(d.date) + (d.amount ? " · " + ils2(d.amount) : "") + (d.subject ? " · « " + esc(d.subject.slice(0,80)) + " »" : "") + '</small></div>' +
      '<div class="acts"><a class="btn" target="_blank" rel="noopener" href="' + esc(gcalLink(d)) + '">' + T("+ Google Agenda","+ יומן Google") + '</a>' + (c && c.u ? '<a class="btn primary" target="_blank" rel="noopener" href="' + esc(c.u) + '">' + T("Résilier ↗","ביטול ↗") + '</a>' : '') +
      '<button data-a="done">' + (d.done ? T("Rouvrir","פתח מחדש") : T("Réglé","טופל")) + '</button><button data-a="del">🗑</button></div></div>';
  }).join("") : '<div class="empty">' + T("Aucune échéance détectée. Lance une analyse ou ajoute-en une à la main.","לא זוהו מועדים. הרץ סריקה או הוסף ידנית.") + '</div>';
}
$("#dueList").addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (!b) return; const id = b.closest(".due").dataset.id; const i = S.due.findIndex(d => d.id === id); if (i < 0) return; if (b.dataset.a === "del") S.due.splice(i, 1); else S.due[i].done = !S.due[i].done; save(); renderDue(); renderStats(); });
$("#addDue").addEventListener("submit", e => { e.preventDefault(); const t = new Date($("#dueDate").value + "T12:00").getTime(); const name = $("#dueName").value.trim(); S.due.push({ id:"m" + Date.now(), key:"", name, domain:"", date:t, kind:$("#dueKind").value, subject:"", amount: +$("#dueAmount").value || null }); save(); e.target.reset(); renderDue(); renderStats(); });

// ---------- 5. mails ----------
function loadMe(){ $("#meName").value = S.me.name||""; $("#meEmail").value = S.me.email||""; $("#mePhone").value = S.me.phone||""; $("#meId").value = S.me.id||""; }
function refreshMail(){
  const me = { name:$("#meName").value, email:$("#meEmail").value, phone:$("#mePhone").value, id:$("#meId").value };
  if (JSON.stringify(me) !== JSON.stringify(S.me)) { S.me = me; save(); }
  const t = tpl($("#mType").value, $("#mLang").value, $("#mSvc").value || "[service]");
  $("#mSubj").value = t.s; $("#mBody").value = t.b;
  $("#mBody").dir = $("#mSubj").dir = $("#mLang").value === "he" ? "rtl" : "ltr";
  updGmailLink();
}
function updGmailLink(){ $("#mGmail").href = gmailCompose($("#mTo").value, $("#mSubj").value, $("#mBody").value); }
function renderMailProviders(){ const sel = $("#mProvider"), cur = sel.value; sel.innerHTML = '<option value="gmail">Gmail</option><option value="outlook">Outlook</option>'; sel.value = cur || (O.connected && !G.connected ? "outlook" : "gmail"); }
function openMailFor(svc, to, lang, type){ $("#mSvc").value = svc; $("#mTo").value = to || ""; $("#mLang").value = lang; $("#mType").value = type; location.hash = "mails"; refreshMail(); }
["#meName","#meEmail","#mePhone","#meId","#mSvc","#mLang","#mType"].forEach(s => $(s).addEventListener("input", refreshMail));
["#mTo","#mSubj","#mBody"].forEach(s => $(s).addEventListener("input", updGmailLink));
$("#mCopy").onclick = () => copy($("#mSubj").value + "\n\n" + $("#mBody").value);
$("#mDraft").onclick = async () => {
  const to = $("#mTo").value.trim(), st = $("#mStatus");
  if (!to) { st.innerHTML = '<div class="banner b-warn">' + T("Indique l'email du destinataire.","הזן מייל נמען.") + '</div>'; return; }
  const P = $("#mProvider").value === "outlook" ? O : G;
  $("#mDraft").disabled = true;
  try { await P.draft(to, $("#mSubj").value, $("#mBody").value); st.innerHTML = '<div class="banner b-ok">' + T("Brouillon créé dans ","טיוטה נוצרה ב-") + provName(P) + T(" → Brouillons. Relis et envoie."," ← טיוטות. קרא ושלח.") + '</div>'; }
  catch(e){ st.innerHTML = '<div class="banner b-err">' + esc(e.message||e) + '</div>'; }
  $("#mDraft").disabled = false;
};

// ---------- 6. suivi, économies, vérification ----------
function renderTrack(){
  renderStats();
  const items = totals().items.sort((a,b) => (a.status === "done") - (b.status === "done") || b.monthly - a.monthly);
  $("#trackBody").innerHTML = items.length ? items.map(i => '<tr class="' + (i.status === "done" ? "st-done" : "") + '" data-k="' + esc(i.key) + '">' +
    '<td class="sender"><b>' + esc(i.name) + '</b>' + (S.meta[i.key] ? '<small>' + T("résilié le ","בוטל ב-") + fmtDate(S.meta[i.key].at) + ' · ' + T("économisé ","נחסך ") + ils((S.meta[i.key].monthly||i.monthly) * (Date.now() - S.meta[i.key].at) / (30.44*DAY)) + '</small>' : '') + '</td>' +
    '<td><span class="pill p-off">' + esc(i.src) + '</span></td>' +
    '<td><input type="number" step="0.01" min="0" class="amt-in" data-mo value="' + (Math.round((i.monthly||0)*100)/100) + '"></td>' +
    '<td>' + statusPill(i.status) + '</td>' +
    '<td><div class="acts">' + (i.url ? '<a class="btn primary" target="_blank" rel="noopener" href="' + esc(i.url) + '">' + T("Résilier ↗","ביטול ↗") + '</a>' : '') + '<button data-t="cancel">✕</button><button data-t="done">' + T("Résilié","בוטל") + '</button><button data-t="undo">' + T("Annuler","החזר") + '</button></div></td></tr>').join("")
    : '<tr><td colspan="5" class="empty">' + T("Rien encore : importe un relevé (onglet 2), lance une analyse (onglet 1) ou coche tes services (onglet 3).","עדיין ריק — ייבא דף חיובים, סרוק או סמן שירותים.") + '</td></tr>';
}
$("#trackBody").addEventListener("change", e => { if (e.target.dataset.mo !== undefined) { const k = e.target.closest("tr").dataset.k; S.monthly[k] = e.target.value; if (S.meta[k]) S.meta[k].monthly = +e.target.value; save(); renderStats(); } });
$("#trackBody").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (!b) return; const k = b.closest("tr").dataset.k; if (b.dataset.t === "done") markDone(k); else if (b.dataset.t === "undo") { delete S.status[k]; delete S.meta[k]; save(); } else setSt(k, "cancel"); renderTrack(); });
$("#exportBtn").onclick = () => { const t = totals(); copy(t.items.map(i => (i.status === "done" ? "[x] " : "[ ] ") + i.name + " — " + ils2(i.monthly) + T("/mois","/חודש")).join("\n") + "\n\n" + T("Coût mensuel : ","עלות חודשית: ") + ils(t.monthly) + "\n" + T("Économisé : ","נחסך: ") + ils(t.saved)); };

$("#btnVerify").onclick = async () => {
  const out = $("#verifyOut"), btn = $("#btnVerify");
  const list = Object.values(S.senders).filter(s => S.status[s.key] === "done" && S.meta[s.key]);
  if (!list.length) { out.innerHTML = '<div class="banner b-info">' + T("Aucune désinscription à vérifier pour l'instant.","אין הסרות לבדיקה.") + '</div>'; return; }
  if (!G.connected && !O.connected) { out.innerHTML = '<div class="banner b-warn">' + T("Connecte Gmail ou Outlook (onglet 1).","חבר Gmail או Outlook.") + '</div>'; return; }
  btn.disabled = true; out.innerHTML = '<div class="banner b-info">' + T("Vérification de ","בודק ") + list.length + T(" expéditeurs…"," שולחים…") + '</div>';
  const still = [];
  await pool(list, 4, async s => {
    const grace = S.meta[s.key].at + 2*DAY; // délai légal / technique
    for (const src of Object.keys(s.src||{gmail:1})) {
      const P = src === "outlook" ? O : G; if (!P.connected) continue;
      try { const n = await P.countSince(s.domain, grace); s.verifiedAt = Date.now(); s.stillCount = n; if (n > 0) { still.push([s, n, src]); break; } } catch(e){ logl("vérif " + s.domain + " : " + (e.message||e)); }
    }
  });
  save(); btn.disabled = false;
  const ok = list.length - still.length;
  out.innerHTML = '<div class="banner ' + (still.length ? "b-warn" : "b-ok") + '">' + ok + T(" désinscription(s) confirmée(s) (plus aucun mail). "," הסרות אושרו. ") + (still.length ? "<b>" + still.length + "</b>" + T(" expéditeur(s) t'écrivent encore :"," שולחים עדיין כותבים:") : "") + '</div>' +
    still.map(([s, n, src]) => '<div class="due" data-k="' + esc(s.key) + '" data-src="' + src + '"><div class="days">' + n + '<small>' + T("mails","מיילים") + '</small></div><div class="grow"><b>' + esc(s.name) + '</b><br><small class="muted">' + esc(s.domain) + T(" · désinscrit le "," · הוסר ב-") + fmtDate(S.meta[s.key].at) + '</small></div><div class="acts"><button class="danger" data-v="block">' + T("Bloquer (→ corbeille)","חסום (← אשפה)") + '</button><button data-v="clean">' + T("Nettoyer","ניקוי") + '</button><button data-v="retry">' + T("Réessayer la désinscription","נסה שוב להסיר") + '</button></div></div>').join("");
};
$("#verifyOut").addEventListener("click", async e => {
  const b = e.target.closest("[data-v]"); if (!b) return; const box = b.closest(".due"), s = S.senders[box.dataset.k], P = box.dataset.src === "outlook" ? O : G;
  if (b.dataset.v === "clean") { openClean([s]); return; }
  b.disabled = true;
  try {
    if (b.dataset.v === "block") { const how = await P.block(s.domain); s.blocked = how; save(); b.textContent = how === "trash" ? T("Bloqué ✓ (corbeille)","נחסם ✓") : T("Bloqué ✓ (archivé + libellé)","נחסם ✓ (ארכיון)"); }
    else { const r = await unsubscribeSender(s); b.textContent = r.ok ? "✓ " + r.how : (r.manual ? T("ouvre la page","פתח את הדף") : "✕"); if (r.manual) window.open(r.manual, "_blank", "noopener"); }
  } catch(err){ b.disabled = false; toast(err.message || String(err)); }
});

// ---------- 7. réglages ----------
function renderSettings(){
  $("#gClient").value = S.settings.gClient || ""; $("#oClient").value = S.settings.oClient || "";
  const r = S.settings.rates || {}; $("#rateUSD").value = r.USD; $("#rateEUR").value = r.EUR; $("#rateGBP").value = r.GBP;
  $$(".origin").forEach(x => x.textContent = location.origin); $$(".origin-slash").forEach(x => x.textContent = location.origin + "/");
  renderSyncInfo();
}
function renderSyncInfo(){
  const el = $("#syncInfo"); if (!el) return;
  let h;
  if (API.ok && API.kv) h = '<div class="banner b-ok">' + T("Synchronisation active","סנכרון פעיל") + (API.access ? " — " + esc(API.user) : "") + (API.lastSync ? T(" · dernière synchro "," · סנכרון אחרון ") + new Date(API.lastSync).toLocaleTimeString() : "") + '</div>';
  else if (API.err === "access_required") h = '<div class="banner b-warn">' + T("Le Worker est là mais refuse les requêtes : protège le site avec <b>Cloudflare Access</b> (voir README) pour activer synchro, désinscription serveur et navigateur auto.","ה-Worker פעיל אך חוסם בקשות — הגן על האתר עם <b>Cloudflare Access</b> כדי להפעיל סנכרון ודפדפן אוטומטי.") + '</div>';
  else if (API.ok && !API.kv) h = '<div class="banner b-warn">' + T("Worker actif mais KV non configuré : les données restent dans ce navigateur.","Worker פעיל אך KV לא מוגדר — הנתונים נשמרים בדפדפן זה בלבד.") + '</div>';
  else h = '<div class="banner b-info">' + T("Mode statique : les données restent dans ce navigateur. Déploie le Worker (README) pour synchroniser tes appareils.","מצב סטטי — הנתונים בדפדפן זה בלבד. פרוס את ה-Worker לסנכרון.") + '</div>';
  h += '<div class="muted small">' + T("Navigateur auto (Browser Run) : ","דפדפן אוטומטי: ") + (API.browser ? "✓" : "✕") + ' · ' + T("Désinscription 1 clic côté serveur : ","הסרה בצד שרת: ") + (API.ok ? "✓" : "✕") + '</div>';
  el.innerHTML = h;
}
$("#gClient").addEventListener("change", e => { S.settings.gClient = e.target.value.trim(); save(); toast(T("Enregistré","נשמר")); });
$("#oClient").addEventListener("change", e => { S.settings.oClient = e.target.value.trim(); save(); toast(T("Enregistré","נשמר")); });
["USD","EUR","GBP"].forEach(c => $("#rate" + c).addEventListener("change", e => { S.settings.rates[c] = +e.target.value || S.settings.rates[c]; save(); renderStats(); }));
$("#syncNow").onclick = async () => { if (!API.kv) { toast(T("Synchro indisponible","סנכרון לא זמין")); return; } await pushState(); await pullState(); renderAll(); toast(T("Synchronisé","סונכרן")); };
$("#resetAll").onclick = () => openModal('<h3>' + T("Tout effacer ?","למחוק הכול?") + '</h3><p>' + T("Expéditeurs, relevés, statuts, réglages et inventaire local seront supprimés de ce navigateur" ,"כל הנתונים כולל רשימת הזהות יימחקו מהדפדפן") + (API.kv ? T(" et du cloud."," ומהענן.") : ".") + '</p><div class="row"><button class="danger" id="rsGo">' + T("Effacer","מחק") + '</button><button onclick="closeModal()">' + T("Annuler","ביטול") + '</button></div>');
document.addEventListener("click", e => { if (e.target.id === "rsGo") { if (!resetIdentityLocal()) return; S = DEFAULT_STATE(); save(); if (API.kv) pushState(); closeModal(); renderAll(); } });
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
$("#langSw").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setLang(b.dataset.l); });

// ---------- init ----------
(async function init(){
  applyI18n(); refreshRecurring(); loadMe(); renderMailProviders(); refreshMail();
  show(curView()); renderStats(); renderSecBadge();
  await initApi(); renderSecBadge(); renderSyncInfo();
  if (API.kv) { loadMe(); renderAll(); }
  if (S.settings.oClient) { const a = await O.restore(); if (a) { renderConn(); connStatus("Outlook : <b>" + esc(a) + "</b>", "b-ok"); } }
  if (!S.settings.gClient && !S.settings.oClient) connStatus(T("Première fois ? Va dans <a href=\"#reglages\">Réglages</a> pour coller ton Client ID Google (et/ou Microsoft).","פעם ראשונה? היכנס ל<a href=\"#reglages\">הגדרות</a> והדבק Client ID."), "b-info");
  setInterval(renderStats, 60000);
})();
