/* Identity inventory: metadata-only, local to this browser. No external mutations. */
(function (root) {
  "use strict";
  const STORAGE_KEY = "desabo:identity:v1";
  const actions = ["review", "keep", "secure", "migrate", "reviewClosure", "reviewBilling", "cancelSubscription", "delete", "ignore"];
  const stages = ["candidate", "confirmed", "planned", "requested", "complete", "dismissed"];
  const signals = ["registration", "verification", "security", "billing", "manual"];
  const authMethods = ["unknown","password","google","microsoft","apple","other"];
  const mfaStates = ["unknown","enabled","disabled","na"];
  const accessStates = ["unknown","review","retained","revoked","na"];
  const checks = ["recovery","data","billing","permissions","newLogin"];
  const bounded = (v, n = 160) => String(v ?? "").trim().slice(0, n);
  const normalizeMailbox = (v) => {
    const s = bounded(v, 254).toLowerCase();
    return /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(s) ? s : "";
  };
  const normalizeDomain = (v) => {
    const s = bounded(v, 253).toLowerCase().replace(/\.$/, "");
    return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s) ? s : "";
  };
  const domainFrom = (email) => normalizeDomain(normalizeMailbox(email).split("@")[1]);
  const fresh = () => ({ version: 1, records: {}, lastScan: null });
  const validDate = (v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v || "")) return "";
    const d = new Date(v + "T00:00:00Z");
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v ? v : "";
  };
  const stamp = (v) => Number.isFinite(+v) && +v > 0 && +v <= 8640000000000000 ? +v : 0;
  const today = (d = new Date()) => {
    const x = new Date(d);
    return [x.getFullYear(), String(x.getMonth()+1).padStart(2,"0"), String(x.getDate()).padStart(2,"0")].join("-");
  };
  function classify(subject) {
    const s = bounded(subject, 600).normalize("NFKC").toLowerCase();
    if (!s || /unsubscribe|newsletter|désabonn|désinscri|הסרה מרשימ|soldes|sale ends|offre promotionnelle/.test(s)) return null;
    if (/password reset|reset your password|password (?:was |has been )?changed|security alert|new sign.in|new login|unusual sign.in|connexion inhabituelle|nouvelle connexion|alerte de sécurité|réinitialis(?:er|ation) (?:de )?(?:votre |ton )?mot de passe|mot de passe (?:modifié|changé)|איפוס סיסמה|שינוי סיסמה|התראת אבטחה|כניסה חדשה/.test(s)) return "security";
    if (/verif(?:y|ication of) (?:your )?(?:e[- ]?mail|account)|confirm (?:your )?(?:e[- ]?mail|account|registration)|(?:email|account) verification|verification code|code de vérification|vérifi(?:ez|er|cation de) (?:votre |ton )?(?:adresse e[- ]?mail|e[- ]?mail|compte)|confirm(?:ez|er|ation de) (?:votre |ton )?(?:adresse|e[- ]?mail|compte|inscription)|אימות (?:החשבון|חשבון|כתובת|דוא)|אישור הרשמה|קוד אימות/.test(s)) return "verification";
    if (/account (?:created|activated|registration)|your new account|welcome to .{2,}|registration confirm|thank you for (?:registering|signing up)|compte (?:créé|activé)|bienvenue (?:chez|sur|dans)|merci de (?:vous être inscrit|votre inscription)|החשבון שלך (?:נוצר|הופעל)|ברוך הבא|ברוכים הבאים|תודה על הרשמתך/.test(s)) return "registration";
    if (/\b(receipt|invoice|payment confirmation|facture|reçu|confirmation de paiement)\b|חשבונית|קבלה|אישור תשלום/.test(s)) return "billing";
    return null;
  }
  function validRecommendation(r) {
    const map={secure:"secure",keep:"keep",migrate:"migrate",billing:"review",group:"review",closure:"review",review:"review"};
    return !!r && Object.hasOwn(map,r.category) && map[r.category]===r.action && ["normal","high","critical"].includes(r.priority);
  }
  function idFor(mailbox, domain) { return mailbox + "|" + domain; }
  function load(storage) {
    try {
      const raw = JSON.parse(storage.getItem(STORAGE_KEY) || "null");
      if (!raw || raw.version !== 1 || !raw.records || typeof raw.records !== "object") return fresh();
      const out = fresh();
      for (const item of Object.values(raw.records)) {
        if (!item || typeof item !== "object") continue;
        const mailbox = normalizeMailbox(item.mailbox), domain = normalizeDomain(item.domain);
        if (!mailbox || !domain) continue;
        const id = idFor(mailbox, domain);
        out.records[id] = {
          id, mailbox, domain, name: bounded(item.name) || domain,
          evidence: Array.isArray(item.evidence) ? [...new Set(item.evidence.filter(s => signals.includes(s)))] : [],
          providers: Array.isArray(item.providers) ? [...new Set(item.providers.filter(p => ["gmail","outlook","manual"].includes(p)))] : [],
          lastSeen: stamp(item.lastSeen), updatedAt: stamp(item.updatedAt), completedAt: stamp(item.completedAt),
          action: actions.includes(item.action) ? item.action : "review",
          stage: stages.includes(item.stage) ? item.stage : "candidate",
          priority: ["normal","high","critical"].includes(item.priority) ? item.priority : "normal",
          target: normalizeMailbox(item.target), due: validDate(item.due),
          authMethod: authMethods.includes(item.authMethod) ? item.authMethod : "unknown",
          mfa: mfaStates.includes(item.mfa) ? item.mfa : "unknown",
          access: accessStates.includes(item.access) ? item.access : "unknown",
          checks: Array.isArray(item.checks) ? [...new Set(item.checks.filter(c=>checks.includes(c)))] : [],
          ...(validRecommendation(item.recommendation)?{recommendation:{category:item.recommendation.category,action:item.recommendation.action,priority:item.recommendation.priority}}:{})
        };
      }
      out.lastScan = raw.lastScan && typeof raw.lastScan === "object" ? {
        at: stamp(raw.lastScan.at), read: Math.max(0, Math.floor(+raw.lastScan.read || 0)),
        failed: Math.max(0, Math.floor(+raw.lastScan.failed || 0)),
        partial: !!raw.lastScan.partial
      } : null;
      return out;
    } catch { return fresh(); }
  }
  function save(storage, state) { storage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  function putEvidence(state, {mailbox, domain, from, subject, provider, date}) {
    mailbox = normalizeMailbox(mailbox); domain = normalizeDomain(domain) || domainFrom(from);
    const signal = classify(subject);
    if (!mailbox || !domain || !signal || !["gmail","outlook"].includes(provider)) return null;
    const id = idFor(mailbox, domain), old = state.records[id];
    const r = old || { id, mailbox, domain, name: domain, evidence: [], providers: [], lastSeen: 0,
      updatedAt: 0, completedAt: 0, action: "review", stage: "candidate", priority: "normal", target: "", due: "", authMethod:"unknown", mfa:"unknown", access:"unknown", checks:[] };
    if (!r.evidence.includes(signal)) r.evidence.push(signal);
    if (!r.providers.includes(provider)) r.providers.push(provider);
    r.lastSeen = Math.max(r.lastSeen, stamp(date));
    if (signal === "security" && r.priority === "normal" && r.stage === "candidate") r.priority = "high";
    state.records[id] = r; return r;
  }
  function addManual(state, {mailbox, domain, name}) {
    mailbox = normalizeMailbox(mailbox); domain = normalizeDomain(domain);
    if (!mailbox || !domain) throw new Error("invalid");
    const id = idFor(mailbox, domain), existing = state.records[id];
    const r = existing || { id, mailbox, domain, name: domain, evidence: [], providers: [], lastSeen: 0, updatedAt: 0,
      completedAt: 0, action: "review", stage: "confirmed", priority: "normal", target: "", due: "", authMethod:"unknown", mfa:"unknown", access:"unknown", checks:[] };
    if (!r.evidence.includes("manual")) r.evidence.push("manual");
    if (!r.providers.includes("manual")) r.providers.push("manual");
    if (bounded(name)) r.name = bounded(name);
    if (r.stage === "candidate") r.stage = "confirmed";
    r.updatedAt = Date.now(); state.records[id] = r; return r;
  }
  function plan(state, id, values, now = Date.now()) {
    const r = state.records[id]; if (!r) throw new Error("missing");
    const action = values.action, stage = values.stage, target = normalizeMailbox(values.target);
    const priority = values.priority;
    const authMethod = values.authMethod ?? r.authMethod ?? "unknown", mfa = values.mfa ?? r.mfa ?? "unknown", access = values.access ?? r.access ?? "unknown";
    const verifiedChecks = values.checks ?? r.checks ?? [];
    if(!authMethods.includes(authMethod)||!mfaStates.includes(mfa)||!accessStates.includes(access)||!Array.isArray(verifiedChecks)||verifiedChecks.some(c=>!checks.includes(c))) throw new Error("invalid");
    if (!actions.includes(action) || !stages.includes(stage) || !["normal","high","critical"].includes(priority)) throw new Error("invalid");
    if (action === "migrate" && (!target || target === r.mailbox)) throw new Error("target");
    if (stage === "complete" && (!values.confirmed || !["keep","secure","migrate","cancelSubscription","delete"].includes(action))) throw new Error("confirmation");
    if (action === "cancelSubscription" && stage === "complete" && !verifiedChecks.includes("billing")) throw new Error("billing");
    if (stage === "requested" && !["delete","migrate","cancelSubscription"].includes(action)) throw new Error("invalid");
    if (stage === "requested" && !values.confirmed) throw new Error("confirmation");
    if (stage === "planned" && ["review","ignore"].includes(action)) throw new Error("invalid");
    if ((stage === "dismissed") !== (action === "ignore")) throw new Error("invalid");
    const due = validDate(values.due);
    if (values.due && !due) throw new Error("date");
    Object.assign(r, {name: bounded(values.name) || r.domain, action, stage, priority,
      target: action === "migrate" ? target : "", due, updatedAt: now, authMethod, mfa, access, checks:[...new Set(verifiedChecks)],
      completedAt: stage === "complete" ? (r.stage === "complete" && r.action === action && r.target === target ? r.completedAt : now) : 0});
    return r;
  }
  const pending = (r) => !["complete","dismissed"].includes(r.stage);
  const dueRecords = (state, day = today()) => Object.values(state.records).filter(r => pending(r) && r.due && r.due <= day);
  function select(state, {query="", mailbox="", stage="", action="", priority=""} = {}) {
    const q = bounded(query, 254).toLowerCase(), rank = {critical:0, high:1, normal:2};
    return Object.values(state.records).filter(r => (!q || [r.name,r.domain,r.mailbox,r.target].some(s => s.toLowerCase().includes(q))) &&
      (!mailbox || r.mailbox === mailbox) && (!stage || r.stage === stage) && (!action || r.action === action) &&
      (!priority || r.priority === priority)).sort((a,b) => Number(pending(b))-Number(pending(a)) ||
      rank[a.priority]-rank[b.priority] || (a.due || "9999").localeCompare(b.due || "9999") ||
      b.lastSeen-a.lastSeen || a.name.localeCompare(b.name));
  }
  const csvCell = (v) => {
    let s = String(v ?? "");
    if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  function csv(records) {
    const cols = ["name","domain","mailbox","providers","evidence","lastSeen","action","stage","priority","target","due","authMethod","mfa","access","checks","completedAt"];
    return "\uFEFF" + [cols.map(csvCell).join(","), ...records.map(r => cols.map(k => csvCell(Array.isArray(r[k]) ? r[k].join(";") : ["lastSeen","completedAt"].includes(k) ? r[k] ? new Date(r[k]).toISOString() : "" : r[k])).join(","))].join("\r\n");
  }
  const icsText = s => String(s).replace(/\\/g,"\\\\").replace(/\r?\n/g,"\\n").replace(/,/g,"\\,").replace(/;/g,"\\;");
  function reminders(records, now = new Date()) {
    const rows = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Desabo//Identity reminders//EN","CALSCALE:GREGORIAN"];
    const timestamp = now.toISOString().replace(/[-:]|\.\d{3}/g,"");
    for (const r of records.filter(x => pending(x) && validDate(x.due))) {
      let digest=0xcbf29ce484222325n; for(const c of r.id) digest=BigInt.asUintN(64,(digest ^ BigInt(c.codePointAt(0))) * 0x100000001b3n);
      const uid=digest.toString(16);
      rows.push("BEGIN:VEVENT","UID:" + uid + "@desabo.local","DTSTAMP:" + timestamp,
        "DTSTART;VALUE=DATE:" + r.due.replace(/-/g,""),
        "SUMMARY:" + icsText("Désabo: " + r.name), "END:VEVENT");
    }
    return rows.concat("END:VCALENDAR").join("\r\n") + "\r\n";
  }
  root.DesaboIdentity = Object.freeze({STORAGE_KEY, actions, stages, signals, authMethods, mfaStates, accessStates, checks, fresh, load, save, classify,
    normalizeMailbox, normalizeDomain, domainFrom, putEvidence, addManual, plan, pending, dueRecords, select, csv, reminders, today});
})(globalThis);
