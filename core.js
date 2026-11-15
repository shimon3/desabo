// ---------- helpers ----------
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const DAY = 86400000;
function toast(m){ const t=$("#toast"); t.textContent=m; t.classList.add("on"); clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove("on"),2800); }
function logl(m){ const l=$("#log"); if(!l) return; l.textContent += m + "\n"; l.scrollTop = l.scrollHeight; }
function openModal(html){ $("#modalBox").innerHTML = html; $("#modal").classList.add("on"); applyI18n(); }
function closeModal(){ $("#modal").classList.remove("on"); }
async function copy(text){ try{ await navigator.clipboard.writeText(text); toast(T("Copié","הועתק")); } catch(e){ openModal('<textarea style="min-height:300px">'+esc(text)+'</textarea><div class="row mt"><button onclick="closeModal()">OK</button></div>'); } }
async function pool(items, n, fn){ let i=0; const run = async()=>{ while(i<items.length){ const k=i++; await fn(items[k],k); } }; await Promise.all(Array.from({length:Math.min(n,items.length)}, run)); }
const fmtDate = t => t ? new Date(t).toLocaleDateString(LANG==="he"?"he-IL":"fr-FR") : "—";
const ils = v => "₪" + Math.round(v||0).toLocaleString(LANG==="he"?"he-IL":"fr-FR");
const ils2 = v => "₪" + (Math.round((v||0)*100)/100).toLocaleString(LANG==="he"?"he-IL":"fr-FR",{minimumFractionDigits:0,maximumFractionDigits:2});
const gmailSearch = q => "https://mail.google.com/mail/u/0/#search/" + encodeURIComponent(q);
const gmailCompose = (to,su,body) => "https://mail.google.com/mail/?view=cm&fs=1&to="+encodeURIComponent(to||"")+"&su="+encodeURIComponent(su||"")+"&body="+encodeURIComponent(body||"");

// ---------- state (local + sync Cloudflare KV, point 6) ----------
const DEFAULT_STATE = () => ({
  _u: 0, senders:{}, status:{}, meta:{}, svcHave:{}, svcPrice:{}, custom:[], me:{name:"",email:"",phone:"",id:""},
  bank:{tx:[], files:[]}, due:[], monthly:{},
  settings:{ gClient:"", oClient:"", rates:{USD:3.7, EUR:4.0, GBP:4.7} }
});
let S = (function(){ try { const v = JSON.parse(localStorage.getItem("desabo:state")||"null"); return v ? Object.assign(DEFAULT_STATE(), v) : DEFAULT_STATE(); } catch(e){ return DEFAULT_STATE(); } })();
// migration depuis la v1
(function(){ try{ const old = k => JSON.parse(localStorage.getItem("desabo:"+k)||"null");
  if (!S._u && old("senders")) { S.senders = old("senders")||{}; S.status = old("status")||{}; S.svcHave = old("svcHave")||{}; S.custom = old("custom")||[]; S.me = old("me")||S.me; S.settings.gClient = old("clientId")||""; }
}catch(e){} })();

const API = { ok:false, user:null, kv:false, browser:false, access:false, err:"" };
let syncTimer = null, syncing = false;
function save(){
  S._u = Date.now();
  try { localStorage.setItem("desabo:state", JSON.stringify(S)); } catch(e){ logl("localStorage plein : " + e.message); }
  if (API.kv) { clearTimeout(syncTimer); syncTimer = setTimeout(pushState, 1500); }
}
async function pushState(){
  if (!API.kv || syncing) return;
  syncing = true;
  try {
    const r = await fetch("/api/state", { method:"PUT", headers:{"content-type":"application/json"}, body: JSON.stringify({ data:S }) });
    const j = await r.json();
    if (j.ok) { API.lastSync = Date.now(); renderSyncInfo(); }
  } catch(e){ logl("sync PUT : " + e.message); }
  syncing = false;
}
async function pullState(){
  try {
    const r = await fetch("/api/state"); if (!r.ok) return false;
    const j = await r.json();
    if (j.data && j.data._u && j.data._u > (S._u||0)) {
      S = Object.assign(DEFAULT_STATE(), j.data);
      try { localStorage.setItem("desabo:state", JSON.stringify(S)); } catch(e){}
      API.lastSync = Date.now(); return true;
    }
    if ((S._u||0) > ((j.data && j.data._u) || 0)) pushState();
    API.lastSync = Date.now();
  } catch(e){ logl("sync GET : " + e.message); }
  return false;
}
async function initApi(){
  try {
    const r = await fetch("/api/whoami", { cache:"no-store" });
    if (r.status === 401) { API.err = "access_required"; return; }
    if (!r.ok) { API.err = "no_api"; return; }
    const j = await r.json();
    Object.assign(API, { ok:true, user:j.user, kv:j.kv, browser:j.browser, access:j.access });
    if (API.kv) { const changed = await pullState(); if (changed && window.renderAll) renderAll(); }
  } catch(e){ API.err = "no_api"; }
}

// ---------- catalogue ----------
const CATS = { stream:["Streaming","סטרימינג"], music:["Musique","מוזיקה"], tv:["TV / Télécom IL","טלוויזיה / תקשורת"], cloud:["Cloud / Apps","ענן / אפליקציות"], ai:["IA / Dev","AI / פיתוח"], shop:["Shopping / Livraison","קניות / משלוחים"], news:["Presse","עיתונות"], other:["Autres","אחר"] };
// paid:false = surtout des mails promo (pas un abonnement payant)
const CATALOG = [
 {id:"netflix",n:"Netflix",c:"stream",u:"https://www.netflix.com/cancelplan",d:["netflix.com"],kw:["netflix","נטפליקס"],note:["Annulation en 1 clic depuis le compte.","ביטול בלחיצה מהחשבון."]},
 {id:"disney",n:"Disney+",c:"stream",u:"https://www.disneyplus.com/account",d:["disneyplus.com"],kw:["disney"],note:["Compte → Abonnement → Annuler.","חשבון ← מנוי ← ביטול."]},
 {id:"prime",n:"Amazon Prime / Prime Video",c:"stream",u:"https://www.amazon.com/mc",d:["amazon.com","primevideo.com"],kw:["amazon prime","prime video","amzn"],note:["« Gérer l'abonnement Prime » → Mettre fin.",""]},
 {id:"apple",n:"Apple (iCloud+, TV+, Music, apps iPhone)",c:"cloud",u:"https://apps.apple.com/account/subscriptions",d:["apple.com","itunes.com"],kw:["apple.com/bill","apple.com","itunes","icloud"],note:["Tous les abonnements pris via l'App Store sont ici.","כל המנויים מה-App Store נמצאים כאן."]},
 {id:"gone",n:"Google One (stockage)",c:"cloud",u:"https://one.google.com/settings",d:[],kw:["google one","google storage"],note:["",""]},
 {id:"gplay",n:"Google Play (apps Android)",c:"cloud",u:"https://play.google.com/store/account/subscriptions",d:[],kw:["google play","google *","googleplay"],note:["Les apps payées via Android se résilient ici, pas dans l'app.","אפליקציות שמשולמות דרך אנדרואיד מבטלים כאן."]},
 {id:"yt",n:"YouTube Premium / Music",c:"music",u:"https://www.youtube.com/paid_memberships",d:["youtube.com"],kw:["youtube"],note:["",""]},
 {id:"spotify",n:"Spotify",c:"music",u:"https://www.spotify.com/account/subscription/",d:["spotify.com"],kw:["spotify","ספוטיפיי"],note:["Compte → Gérer l'abonnement → Annuler.",""]},
 {id:"deezer",n:"Deezer",c:"music",u:"https://www.deezer.com/account/subscription",d:["deezer.com"],kw:["deezer"],note:["",""]},
 {id:"ms365",n:"Microsoft 365 / Xbox / OneDrive",c:"cloud",u:"https://account.microsoft.com/services",d:["microsoft.com"],kw:["microsoft","msft","xbox"],note:["Services et abonnements → Gérer → Annuler.",""]},
 {id:"adobe",n:"Adobe",c:"cloud",u:"https://account.adobe.com/plans",d:["adobe.com"],kw:["adobe"],note:["Attention aux frais de résiliation anticipée des plans annuels.","שים לב לדמי ביטול בתוכניות שנתיות."]},
 {id:"canva",n:"Canva Pro",c:"cloud",u:"https://www.canva.com/settings/billing-and-teams",d:["canva.com"],kw:["canva"],note:["",""]},
 {id:"dropbox",n:"Dropbox",c:"cloud",u:"https://www.dropbox.com/account/plan",d:["dropbox.com"],kw:["dropbox"],note:["",""]},
 {id:"chatgpt",n:"ChatGPT Plus / Pro",c:"ai",u:"https://chatgpt.com/#settings/Subscription",d:["openai.com"],kw:["openai","chatgpt"],note:["Paramètres → Abonnement → Annuler.",""]},
 {id:"claude",n:"Claude Pro / Max",c:"ai",u:"https://claude.ai/settings/billing",d:["anthropic.com"],kw:["anthropic","claude.ai"],note:["",""]},
 {id:"copilot",n:"GitHub Copilot / Pro",c:"ai",u:"https://github.com/settings/billing",d:["github.com"],kw:["github"],note:["",""]},
 {id:"cursor",n:"Cursor",c:"ai",u:"https://cursor.com/settings",d:["cursor.com","cursor.sh"],kw:["cursor"],note:["",""]},
 {id:"cloudflare",n:"Cloudflare",c:"ai",u:"https://dash.cloudflare.com/?to=/:account/billing/subscriptions",d:["cloudflare.com"],kw:["cloudflare"],note:["Vérifie les renouvellements de domaines.",""]},
 {id:"godaddy",n:"GoDaddy / Namecheap / Hostinger",c:"ai",u:"https://account.godaddy.com/products",d:["godaddy.com","namecheap.com","hostinger.com"],kw:["godaddy","namecheap","hostinger"],note:["Désactive le renouvellement auto des domaines inutiles.",""]},
 {id:"linkedin",n:"LinkedIn Premium",c:"other",u:"https://www.linkedin.com/premium/manage/",d:["linkedin.com"],kw:["linkedin"],note:["",""],promo:true},
 {id:"hot",n:"HOT",c:"tv",u:"https://www.hot.net.il/",d:["hot.net.il"],kw:["הוט","hot telecom","hot mobile","הוט מובייל"],note:["Ligne de résiliation : *2. Demande un numéro d'אסמכתא.","מוקד ביטולים: ‎*2. בקש מספר אסמכתא."]},
 {id:"yes",n:"yes",c:"tv",u:"https://www.yes.co.il/",d:["yes.co.il"],kw:["יס ","yes dbs","די.בי.אס"],note:["Résiliation par téléphone, en ligne ou par écrit.",""]},
 {id:"partner",n:"Partner",c:"tv",u:"https://www.partner.co.il/",d:["partner.co.il"],kw:["פרטנר","partner"],note:["Zone client → ביטול שירות, ou par écrit.",""]},
 {id:"cellcom",n:"Cellcom",c:"tv",u:"https://www.cellcom.co.il/",d:["cellcom.co.il"],kw:["סלקום","cellcom"],note:["",""]},
 {id:"bezeq",n:"Bezeq / Bezeq International",c:"tv",u:"https://www.bezeq.co.il/",d:["bezeq.co.il","bezeqint.net"],kw:["בזק","bezeq"],note:["Vérifie les services annexes facturés à part.","בדוק שירותים נלווים שמחויבים בנפרד."]},
 {id:"pelephone",n:"Pelephone",c:"tv",u:"https://www.pelephone.co.il/",d:["pelephone.co.il"],kw:["פלאפון","pelephone"],note:["",""]},
 {id:"golan",n:"Golan / 019 / 012",c:"tv",u:"https://www.golantelecom.co.il/",d:["golantelecom.co.il","019mobile.co.il","012.net"],kw:["גולן","019","012 "],note:["",""]},
 {id:"wolt",n:"Wolt+",c:"shop",u:"https://wolt.com/",d:["wolt.com"],kw:["wolt","וולט"],note:["Dans l'app : Profil → Wolt+ → Gérer.",""]},
 {id:"tenbis",n:"10bis / Cibus",c:"shop",u:"https://www.10bis.co.il/",d:["10bis.co.il","cibus.co.il"],kw:["תן ביס","10bis"],note:["",""],promo:true},
 {id:"aliexpress",n:"AliExpress / Temu / Shein",c:"shop",u:"https://www.aliexpress.com/",d:["aliexpress.com","temu.com","shein.com"],kw:["aliexpress","temu","shein"],note:["Surtout des mails promo → désinscription onglet 1.","בעיקר פרסומות → הסרה בלשונית 1."],promo:true},
 {id:"haaretz",n:"Haaretz / TheMarker",c:"news",u:"https://www.haaretz.co.il/",d:["haaretz.co.il","themarker.com"],kw:["הארץ","haaretz","דה מרקר"],note:["Résiliation par écrit acceptée.",""]},
 {id:"ynet",n:"Ynet+ / Yedioth",c:"news",u:"https://www.ynet.co.il/",d:["ynet.co.il","yedioth.co.il"],kw:["ynet","ידיעות"],note:["",""]},
 {id:"globes",n:"Globes / Calcalist",c:"news",u:"https://www.globes.co.il/",d:["globes.co.il","calcalist.co.il"],kw:["גלובס","כלכליסט"],note:["",""]},
 {id:"lemonde",n:"Le Monde / Le Figaro / presse FR",c:"news",u:"https://www.lemonde.fr/",d:["lemonde.fr","lefigaro.fr","liberation.fr"],kw:["le monde","figaro"],note:["Espace abonné → Mon abonnement.",""]},
 {id:"gym",n:"Salle de sport / club",c:"other",u:"",d:[],kw:["holmes","הולמס","גו אקטיב","go active","כושר","fitness","gym"],note:["Envoie un mail écrit : la loi l'impose comme moyen valable.","שלח מייל — החוק מחייב לקבל ביטול בכתב."]},
 {id:"insurance",n:"Assurance / garantie étendue",c:"other",u:"",d:[],kw:["ביטוח","אחריות מורחבת"],note:["Vérifie les garanties ajoutées à un achat.",""]},
];
function allServices(){ return [...S.custom, ...CATALOG]; }
function catalogFor(domain, name){
  domain = (domain||"").toLowerCase(); name = (name||"").toLowerCase();
  const byDomain = domain && allServices().find(s => (s.d||[]).some(d => domain===d || domain.endsWith("."+d)));
  if (byDomain) return byDomain;
  let best = null, len = 0;   // mot-clé le plus long gagne (Google One > Google Play)
  allServices().forEach(s => (s.kw||[]).forEach(k => { k = (k||"").toLowerCase(); if (k && k.length > len && name.includes(k)) { best = s; len = k.length; } }));
  return best;
}

// ---------- montants & devises (point 2) ----------
const CUR = { "₪":"ILS","ils":"ILS","nis":"ILS",'ש"ח':"ILS","ש״ח":"ILS","שח":"ILS","$":"USD","usd":"USD","€":"EUR","eur":"EUR","£":"GBP","gbp":"GBP" };
function toILS(v, cur){ if (!v) return 0; if (cur==="ILS"||!cur) return v; return v * ((S.settings.rates||{})[cur] || 1); }
function parseAmounts(text){
  const out = []; if (!text) return out;
  const num = "(\\d{1,3}(?:[ ,.]\\d{3})*(?:[.,]\\d{1,2})|\\d+(?:[.,]\\d{1,2})?)";
  const cur = '(₪|ILS|NIS|ש"ח|ש״ח|\\$|USD|€|EUR|£|GBP)';
  const rx1 = new RegExp(cur + "\\s?" + num, "gi"), rx2 = new RegExp(num + "\\s?" + cur, "gi");
  const clean = n => { n = n.replace(/\s/g,""); const d = n.match(/[.,](\d{1,2})$/); if (d) return parseFloat(n.slice(0, n.length - d[0].length).replace(/[.,]/g,"") + "." + d[1]); return parseFloat(n.replace(/[.,]/g,"")); };
  let m;
  while ((m = rx1.exec(text))) out.push({ v: clean(m[2]), cur: CUR[m[1].toLowerCase()] || CUR[m[1]] });
  while ((m = rx2.exec(text))) out.push({ v: clean(m[1]), cur: CUR[m[2].toLowerCase()] || CUR[m[2]] });
  return out.filter(a => a.v > 0 && a.v < 20000);
}
const YEARLY_RX = /(annual|yearly|per year|\/year|\/yr|annuel|par an|\/an\b|שנתי|לשנה)/i;

// ---------- dates d'échéance (point 3) ----------
const MONTHS = {
  jan:0,january:0,janv:0,janvier:0,"ינואר":0, feb:1,february:1,févr:1,fevr:1,février:1,fevrier:1,"פברואר":1, mar:2,march:2,mars:2,"מרץ":2,"מרס":2,
  apr:3,april:3,avr:3,avril:3,"אפריל":3, may:4,mai:4,"מאי":4, jun:5,june:5,juin:5,"יוני":5, jul:6,july:6,juil:6,juillet:6,"יולי":6,
  aug:7,august:7,août:7,aout:7,"אוגוסט":7, sep:8,sept:8,september:8,septembre:8,"ספטמבר":8, oct:9,october:9,octobre:9,"אוקטובר":9,
  nov:10,november:10,novembre:10,"נובמבר":10, dec:11,december:11,déc:11,decembre:11,décembre:11,"דצמבר":11
};
function parseDueDate(text, ref){
  ref = ref || Date.now(); const found = [];
  const add = (y,mo,d) => { if (y < 100) y += 2000; const t = new Date(y,mo,d,12).getTime(); if (!isNaN(t) && t > ref - 2*DAY && t < ref + 400*DAY) found.push(t); };
  const noYear = (mo,d) => { const y = new Date(ref).getFullYear(); let t = new Date(y,mo,d,12).getTime(); if (t < ref - 2*DAY) t = new Date(y+1,mo,d,12).getTime(); if (t < ref + 400*DAY) found.push(t); };
  let m; const s = String(text||"");
  const r1 = /\b(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})\b/g; while ((m=r1.exec(s))) add(+m[3], +m[2]-1, +m[1]);
  const r2 = /\b(\d{4})-(\d{2})-(\d{2})\b/g; while ((m=r2.exec(s))) add(+m[1], +m[2]-1, +m[3]);
  const mn = Object.keys(MONTHS).sort((a,b)=>b.length-a.length).join("|");
  const r3 = new RegExp("\\b("+mn+")\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?","gi"); while ((m=r3.exec(s))) { const mo = MONTHS[m[1].toLowerCase()]; m[3] ? add(+m[3],mo,+m[2]) : noYear(mo,+m[2]); }
  const r4 = new RegExp("\\b(\\d{1,2})(?:er)?\\s+(?:ב|de\\s+|of\\s+)?("+mn+")\\.?(?:\\s+(\\d{4}))?","gi"); while ((m=r4.exec(s))) { const mo = MONTHS[m[2].toLowerCase()]; m[3] ? add(+m[3],mo,+m[1]) : noYear(mo,+m[1]); }
  const r5 = /(?:in|dans|בעוד)\s+(\d{1,2})\s+(?:days?|jours?|ימים)/gi; while ((m=r5.exec(s))) found.push(ref + (+m[1])*DAY);
  if (/\b(tomorrow|demain|מחר)\b/i.test(s)) found.push(ref + DAY);
  return found.length ? Math.min(...found) : null;
}
const TRIAL_RX = /(trial|essai|ניסיון|ניסיון חינם)/i;

// ---------- classification (point 8) ----------
const PAID_STRICT = /(receipt|invoice|facture|reçu|recu\b|payment (received|confirmation)|paiement (reçu|confirmé)|your subscription|votre abonnement|subscription (renew|confirm)|renewal|renouvellement|order total|billing statement|קבלה|חשבונית|אישור תשלום|חיוב חודשי|המנוי שלך|חידוש מנוי)/i;
const PROMO_RX = /(sale|% off|\d+%|promo|soldes|coupon|deal|offre|réduction|black friday|new arrivals|nouveaut|limited time|last chance|dernière chance|מבצע|הנחה|קופון|סייל|רק היום|חדש באתר)/i;
const SUB_RX = /(subscription|abonnement|membership|adhésion|your plan|votre (forfait|offre)|monthly|mensuel|renew|renouvel|premium|\bpro\b|\bplus\b|trial|essai|מנוי|חודשי|חידוש|מסלול)/i;
function typeOf(s){
  const c = catalogFor(s.domain, s.name);
  if (c && c.promo) return "news";                       // boutiques : reçus de commande ≠ abonnement
  const paid = s.paidHits||0, sub = s.subHits||0, promo = s.promoHits||0;
  if (promo > (paid + sub) * 2 + 1) return "news";
  if (paid >= 1 && (sub >= 1 || (c && !c.promo))) return "paid";
  if ((c && !c.promo) || paid >= 2 || sub >= 2) return "maybe";
  return "news";
}
function monthlyOf(key, fallback){ const o = S.monthly[key]; return (o != null && o !== "") ? +o : (fallback||0); }
function senderMonthly(s){
  if (!s.amount || typeOf(s) === "news") return 0;
  const v = toILS(s.amount.v, s.amount.cur);
  return s.amount.yearly ? v/12 : v;
}

// ---------- relevé bancaire (point 1) ----------
const H_MERCH = /(בית.?עסק|שם בית העסק|תיאור|תאור|פירוט|הפעולה|description|merchant|libellé|libelle|bénéficiaire|payee|details)/i;
const H_AMT_CHARGE = /(סכום.?חיוב|סכום החיוב|charge amount|חובה|debit|débit)/i;
const H_AMT = /(סכום|amount|montant)/i;
const H_DATE = /(תאריך.?(עסקה|רכישה|ערך)?|date)/i;
function decodeFile(buf){
  const u8 = new Uint8Array(buf);
  if (u8[0]===0x50 && u8[1]===0x4b) return { type:"array", data:u8 };               // xlsx (zip)
  if (u8[0]===0xd0 && u8[1]===0xcf) return { type:"array", data:u8 };               // xls
  let txt = new TextDecoder("utf-8").decode(u8);
  if ((txt.match(/�/g)||[]).length > 3) txt = new TextDecoder("windows-1255").decode(u8);
  return { type:"string", data:txt };
}
function cellDate(v){
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number" && v > 20000 && v < 80000) return Math.round((v - 25569) * DAY);
  const m = String(v||"").match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[2]-1, +m[1], 12).getTime(); }
  const m2 = String(v||"").match(/(\d{4})-(\d{2})-(\d{2})/); if (m2) return new Date(+m2[1], +m2[2]-1, +m2[3], 12).getTime();
  return null;
}
function cellNum(v){ if (typeof v === "number") return v; const s = String(v||"").replace(/[₪$€£\s]|ש"ח|ש״ח/g,"").replace(/,(?=\d{3}\b)/g,""); const n = parseFloat(s.replace(",", ".")); return isNaN(n) ? null : n; }
function parseBankRows(rows){
  const tx = []; let H = null;
  for (const row of rows) {
    const cells = row.map(c => c == null ? "" : c);
    const txt = cells.map(String);
    const mi = txt.findIndex(c => H_MERCH.test(c) && c.length < 40);
    const ai = txt.findIndex(c => (H_AMT_CHARGE.test(c) || H_AMT.test(c)) && c.length < 40);
    if (mi >= 0 && ai >= 0 && txt.filter(c => c.trim()).length >= 2 && !txt.some(c => /^\s*-?\d+([.,]\d+)?\s*$/.test(c))) {
      let amt = txt.findIndex(c => H_AMT_CHARGE.test(c) && c.length < 40); if (amt < 0) amt = ai;
      let di = txt.findIndex(c => /תאריך.?(עסקה|רכישה)|transaction date/i.test(c)); if (di < 0) di = txt.findIndex(c => H_DATE.test(c) && c.length < 30);
      H = { m: mi, a: amt, d: di };
      continue;
    }
    if (!H) continue;
    const d = cellDate(cells[H.d]), a = cellNum(cells[H.a]), m = String(cells[H.m]||"").trim();
    if (d && a && a > 0 && m) tx.push({ d, m, a: Math.round(a*100)/100 });
  }
  return tx;
}
async function importBankFile(file){
  const buf = await file.arrayBuffer();
  const dec = decodeFile(buf);
  const wb = XLSX.read(dec.data, { type: dec.type, cellDates: true, raw: false });
  let tx = [];
  wb.SheetNames.forEach(n => { const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header:1, raw:true, defval:"" }); tx = tx.concat(parseBankRows(rows)); });
  return tx;
}
function normMerchant(m){
  return String(m).toLowerCase()
    .replace(/https?:\/\//g,"").replace(/www\./g,"")
    .replace(/[*#'"`״׳.,:;()\[\]\/\\|_-]+/g," ")
    .replace(/\d+/g," ")
    .replace(/\b(ltd|inc|llc|gmbh|sarl|com|co|il|bv|limited|בע\s?מ|בעמ)\b/g," ")
    .replace(/\s+/g," ").trim().split(" ").slice(0,3).join(" ");
}
function detectRecurring(tx){
  const g = {};
  tx.forEach(t => { const k = normMerchant(t.m); if (!k) return; (g[k] = g[k] || { key:"bank:"+k, label:t.m, items:[] }).items.push(t); });
  const out = [];
  Object.values(g).forEach(G => {
    const it = G.items.sort((a,b)=>a.d-b.d);
    const c = catalogFor("", G.label);
    const amts = it.map(x=>x.a), avg = amts.reduce((s,x)=>s+x,0)/amts.length;
    const months = new Set(it.map(x => new Date(x.d).getFullYear()*12 + new Date(x.d).getMonth())).size;
    const gaps = it.slice(1).map((x,i)=> (x.d - it[i].d)/DAY).filter(x=>x>3);
    const med = gaps.length ? gaps.sort((a,b)=>a-b)[Math.floor(gaps.length/2)] : null;
    const ratio = Math.max(...amts) / Math.max(0.01, Math.min(...amts));
    const stable = ratio <= (c && !c.promo ? 1.5 : 1.1);
    let freq = null;
    if (med && med >= 24 && med <= 37 && months >= 2 && stable) freq = "month";
    else if (med && med >= 330 && med <= 400 && stable) freq = "year";
    else if (med && med >= 6 && med <= 8 && it.length >= 3 && stable) freq = "week";
    else if (months >= 3 && stable && it.length <= months + 1) freq = "month";
    if (!freq && c && !c.promo) freq = it.length >= 2 ? "month" : "unknown";
    if (!freq) return;
    const last = it[it.length-1];
    // 1 seul débit d'un service connu, il y a plus de 45 jours → probablement annuel
    if (freq === "unknown" && Date.now() - last.d > 45*DAY) freq = "year";
    const monthly = freq === "year" ? last.a/12 : freq === "week" ? last.a*4.33 : last.a;
    out.push({ key:G.key, label:G.label, freq, avg, last:last.d, lastAmt:last.a, count:it.length, monthly, svc: c ? c.id : null });
  });
  return out.sort((a,b)=>b.monthly-a.monthly);
}
let RECURRING = [];
function refreshRecurring(){ RECURRING = detectRecurring(S.bank.tx||[]); }
