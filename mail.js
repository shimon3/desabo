// ---------- routage fournisseur ----------
function provOf(s){ if (s && s.src) { if (s.src.gmail && G.connected) return G; if (s.src.outlook && O.connected) return O; if (s.src.gmail) return G; if (s.src.outlook) return O; } return G.connected ? G : (O.connected ? O : G); }
function provName(p){ return p === O ? "Outlook" : "Gmail"; }

// ---------- liens de désinscription ----------
const UNSUB_LINK_RX = /(unsub|unsubscribe|optout|opt-out|desabon|désabon|desinscri|désinscri|remove|manage.?pref|preferences|email-settings|הסרה|להסרה)/i;
async function findLinks(s){
  if (s.unsubUrls.length || s.unsubMails.length) return true;
  for (const [src, ids] of Object.entries(s.ids || {})) {
    const P = src === "outlook" ? O : G;
    for (const id of (ids||[]).slice(0,2)) {
      try {
        const m = await P.fullMessage(id);
        const lu = m.headers["list-unsubscribe"];
        if (lu) { const p = parseLU(lu); p.urls.forEach(u => s.unsubUrls.includes(u) || s.unsubUrls.push(u)); p.mails.forEach(u => s.unsubMails.includes(u) || s.unsubMails.push(u)); if (/one-click/i.test(m.headers["list-unsubscribe-post"]||"") && p.urls[0]) s.oneClick = p.urls[0]; }
        if (!s.unsubUrls.length) {
          const txt = m.body.replace(/&amp;/g,"&");
          const hrefs = [];
          txt.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, h, label) => { if (UNSUB_LINK_RX.test(label.replace(/<[^>]+>/g,"")) || UNSUB_LINK_RX.test(h)) hrefs.push(h); });
          (txt.match(/https?:\/\/[^\s"'<>)]+/g) || []).forEach(u => { let d = u; try { d = decodeURIComponent(u); } catch(e){} if (UNSUB_LINK_RX.test(d)) hrefs.push(u); });
          [...new Set(hrefs.filter(h => /^https?:/i.test(h)))].slice(0,3).forEach(u => s.unsubUrls.push(u));
        }
        if (s.unsubUrls.length || s.unsubMails.length) { save(); return true; }
      } catch(e){ logl("lecture " + s.domain + " : " + (e.message||e)); if (/auth|no_client|login/.test(e.code||"")) throw e; }
    }
  }
  save(); return !!(s.unsubUrls.length || s.unsubMails.length);
}

// ---------- désinscription ----------
async function doOneClick(url){
  if (API.ok) {
    const r = await fetch("/api/unsub", { method:"POST", headers:{"content-type":"application/json"}, body: JSON.stringify({ url }) });
    const j = await r.json().catch(() => ({}));
    return { ok: !!j.ok, how: "1clic", detail: j.status ? "HTTP " + j.status : (j.error||"") };
  }
  await fetch(url, { method:"POST", mode:"no-cors", headers:{"Content-Type":"application/x-www-form-urlencoded"}, body:"List-Unsubscribe=One-Click" });
  return { ok: true, how: "1clic", detail: T("envoyé (statut inconnu sans le Worker)","נשלח (סטטוס לא ידוע ללא Worker)") };
}
async function doBrowser(url){
  const r = await fetch("/api/browser-unsub", { method:"POST", headers:{"content-type":"application/json"}, body: JSON.stringify({ url, email: S.me.email || "" }) });
  const j = await r.json().catch(() => ({ ok:false, error:"HTTP " + r.status }));
  return { ok: !!j.ok, how: "navigateur", detail: j.result || j.error || "", steps: j.steps || [] };
}
// renvoie {ok, how, detail, manual?}
async function unsubscribeSender(s, opts){
  opts = opts || {};
  await findLinks(s).catch(e => { throw e; });
  if (s.oneClick) { const r = await doOneClick(s.oneClick); if (r.ok) return r; }
  if (s.unsubMails[0] && opts.sendMail !== false) {
    const m = parseMailto(s.unsubMails[0]); const P = provOf(s);
    await P.send(m.to, m.subject, m.body);
    return { ok:true, how:"mail", detail: m.to + " (" + provName(P) + ")" };
  }
  if (s.unsubUrls[0]) {
    if (API.browser && opts.browser !== false) { const r = await doBrowser(s.unsubUrls[0]); if (r.ok) return r; return Object.assign(r, { manual: s.unsubUrls[0] }); }
    return { ok:false, how:"page", manual: s.unsubUrls[0], detail: T("page à ouvrir","יש לפתוח את הדף") };
  }
  return { ok:false, how:"none", detail: T("aucun lien trouvé — utilise « Mail »","לא נמצא קישור — השתמש ב«מייל»") };
}

// ---------- modèles de mails ----------
function tpl(type, lang, svc){
  const me = S.me || {}, n = me.name||"", em = me.email||"", ph = me.phone||"", id = me.id||"";
  const today = new Date().toLocaleDateString(lang==="he"?"he-IL":lang==="fr"?"fr-FR":"en-GB");
  if (lang === "he") {
    if (type === "cancel") return { s:"הודעה על ביטול מנוי – " + svc, b:`שלום רב,

הנני מבקש לבטל באופן מיידי את המנוי / השירות שלי ב-${svc}, בהתאם לסעיף 13ד לחוק הגנת הצרכן, התשמ"א-1981.

פרטים מזהים:
שם: ${n}
דוא"ל המשויך לחשבון: ${em}${ph?"\nטלפון: "+ph:""}${id?"\nמספר לקוח / ת.ז.: "+id:""}

אבקש:
1. להפסיק כל חיוב עתידי החל ממועד זה.
2. לשלוח אליי אישור בכתב על ביטול המנוי, כולל מספר אסמכתא.
3. להשיב כל סכום שייגבה לאחר מועד הביטול.

ידוע לי כי על פי החוק הביטול נכנס לתוקף תוך 3 ימי עסקים מקבלת הודעה זו.

בברכה,
${n}
${today}` };
    if (type === "unsub") return { s:"בקשת הסרה מרשימת תפוצה", b:`שלום,

אבקש להסיר את כתובת הדוא"ל ${em||"שלי"} מכל רשימות התפוצה והדיוור של ${svc}, ולהפסיק לשלוח אליי הודעות פרסומיות, בהתאם לסעיף 30א לחוק התקשורת (בזק ושידורים).

תודה,
${n}` };
    return { s:"בקשה למחיקת מידע אישי – " + svc, b:`שלום,

אבקש למחוק את חשבוני ואת כל המידע האישי שלי השמור אצלכם (${svc}), בהתאם לחוק הגנת הפרטיות, ולאשר לי בכתב את ביצוע המחיקה.

דוא"ל החשבון: ${em}

בברכה,
${n}` };
  }
  if (lang === "fr") {
    if (type === "cancel") return { s:"Résiliation de mon abonnement – " + svc, b:`Bonjour,

Par la présente, je vous informe de ma décision de résilier mon abonnement à ${svc}, avec effet immédiat (ou à la prochaine échéance si le contrat l'impose).

Mes informations :
Nom : ${n}
Email du compte : ${em}${ph?"\nTéléphone : "+ph:""}${id?"\nN° client : "+id:""}

Je vous remercie de :
1. cesser tout prélèvement à compter de ce jour ;
2. m'envoyer une confirmation écrite de la résiliation ;
3. me rembourser toute somme prélevée après cette date.

Cordialement,
${n}
${today}` };
    if (type === "unsub") return { s:"Désinscription de vos listes de diffusion", b:`Bonjour,

Merci de retirer l'adresse ${em||"de cet email"} de toutes vos listes de diffusion et de ne plus m'envoyer de communications commerciales (${svc}).

Cordialement,
${n}` };
    return { s:"Demande de suppression de mes données – " + svc, b:`Bonjour,

En application de l'article 17 du RGPD (droit à l'effacement), je vous demande de supprimer mon compte et l'ensemble de mes données personnelles, et de me confirmer la suppression par écrit dans un délai d'un mois.

Email du compte : ${em}

Cordialement,
${n}` };
  }
  if (type === "cancel") return { s:"Cancellation of my subscription – " + svc, b:`Hello,

I am writing to cancel my ${svc} subscription, effective immediately (or at the end of the current billing period if required by the terms).

Account details:
Name: ${n}
Account email: ${em}${ph?"\nPhone: "+ph:""}${id?"\nCustomer ID: "+id:""}

Please:
1. stop all future charges from today;
2. send me written confirmation of the cancellation;
3. refund any amount charged after this date.

Best regards,
${n}
${today}` };
  if (type === "unsub") return { s:"Unsubscribe request", b:`Hello,

Please remove ${em||"my email address"} from all ${svc} mailing lists and stop sending me marketing emails.

Thank you,
${n}` };
  return { s:"Data deletion request – " + svc, b:`Hello,

I request the deletion of my account and all personal data you hold about me (${svc}), under applicable privacy law (GDPR Art. 17 where relevant). Please confirm in writing once done.

Account email: ${em}

Best regards,
${n}` };
}
const langFor = domain => /\.il$/.test(domain||"") ? "he" : "en";
