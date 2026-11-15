// Désabo — Worker Cloudflare
// Sert le site (public/) + 4 routes API :
//   GET  /api/whoami          → qui est connecté (Cloudflare Access) + fonctions dispo
//   GET  /api/state           → état synchronisé (KV)
//   PUT  /api/state           → sauvegarde de l'état (KV)
//   POST /api/unsub           → désinscription 1 clic (RFC 8058) côté serveur, avec vrai statut HTTP
//   POST /api/browser-unsub   → ouvre la page de désinscription dans un navigateur (Browser Run) et clique
import puppeteer from "@cloudflare/puppeteer";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// --- sécurité ---------------------------------------------------------------
function userOf(request, env) {
  // Cloudflare Access ajoute cet en-tête quand le site est protégé.
  const email = request.headers.get("cf-access-authenticated-user-email");
  if (email) return email.toLowerCase();
  if (env.REQUIRE_ACCESS === "true") return null; // protégé mais en-tête absent → refus
  return "local";
}
function sameOrigin(request) {
  const o = request.headers.get("origin");
  return !o || o === new URL(request.url).origin;
}
// Bloque les URL internes (anti-SSRF) : uniquement https vers un nom de domaine public.
function safeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":")) return null; // pas d'IP brute
  return u;
}

// --- état synchronisé (KV) --------------------------------------------------
async function getState(env, user) {
  if (!env.KV) return json({ error: "kv_missing" }, 501);
  const v = await env.KV.get("state:" + user);
  return json(v ? JSON.parse(v) : { updatedAt: 0, data: {} });
}
async function putState(request, env, user) {
  if (!env.KV) return json({ error: "kv_missing" }, 501);
  const body = await request.text();
  if (body.length > 20_000_000) return json({ error: "too_large" }, 413);
  let parsed;
  try { parsed = JSON.parse(body); } catch { return json({ error: "bad_json" }, 400); }
  if (!parsed || typeof parsed.data !== "object") return json({ error: "bad_shape" }, 400);
  parsed.updatedAt = Date.now();
  await env.KV.put("state:" + user, JSON.stringify(parsed));
  return json({ ok: true, updatedAt: parsed.updatedAt });
}

// --- désinscription 1 clic --------------------------------------------------
async function oneClick(request) {
  const { url } = await request.json().catch(() => ({}));
  const u = safeUrl(url);
  if (!u) return json({ ok: false, error: "url_refusee" }, 400);
  try {
    const r = await fetch(u.toString(), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "Mozilla/5.0 (Desabo unsubscribe)" },
      body: "List-Unsubscribe=One-Click",
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
    return json({ ok: r.status < 400, status: r.status });
  } catch (e) {
    return json({ ok: false, error: String(e && e.message || e) }, 502);
  }
}

// --- désinscription via navigateur (Browser Run) ----------------------------
const CLICK_RX = /(unsubscribe|unsub|opt.?out|désabonner|desabonner|désinscri|desinscri|se désabonner|confirm|confirmer|yes|oui|remove|supprimer|הסר|הסרה|לבטל|אישור|ביטול)/i;
const DONE_RX = /(unsubscribed|you have been removed|successfully|no longer receive|désinscrit|désabonné|desabonne|a bien été|ne recevrez plus|הוסרת|הסרתך|בוצעה בהצלחה|הוסר)/i;

async function browserUnsub(request, env) {
  if (!env.BROWSER) return json({ ok: false, error: "browser_missing" }, 501);
  const { url, email } = await request.json().catch(() => ({}));
  const u = safeUrl(url);
  if (!u) return json({ ok: false, error: "url_refusee" }, 400);
  let browser;
  const steps = [];
  try {
    browser = await puppeteer.launch(env.BROWSER);
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 900 });
    await page.goto(u.toString(), { waitUntil: "networkidle2", timeout: 25000 });
    steps.push("page ouverte");
    for (let round = 0; round < 3; round++) {
      let text = await page.evaluate(() => document.body ? document.body.innerText.slice(0, 4000) : "");
      if (DONE_RX.test(text)) return json({ ok: true, steps, result: "confirmé par la page", excerpt: text.slice(0, 300) });
      // champ email éventuel
      if (email) {
        const filled = await page.evaluate((em) => {
          const i = [...document.querySelectorAll('input[type=email], input[name*=mail i]')].find((x) => !x.value && x.offsetParent);
          if (i) { i.value = em; i.dispatchEvent(new Event("input", { bubbles: true })); return true; }
          return false;
        }, email);
        if (filled) steps.push("email rempli");
      }
      // cocher « tout désinscrire » si présent
      await page.evaluate((src) => {
        const rx = new RegExp(src, "i");
        document.querySelectorAll("label").forEach((l) => {
          if (/(all|tous|toutes|הכל|כל ה)/i.test(l.innerText) && rx.test(l.innerText)) {
            const c = l.querySelector("input[type=checkbox],input[type=radio]") || document.getElementById(l.htmlFor);
            if (c && !c.checked) c.click();
          }
        });
      }, CLICK_RX.source);
      const clicked = await page.evaluate((src) => {
        const rx = new RegExp(src, "i");
        const els = [...document.querySelectorAll('button, input[type=submit], input[type=button], a, [role=button]')]
          .filter((e) => e.offsetParent && rx.test((e.innerText || e.value || e.getAttribute("aria-label") || "").trim()))
          .sort((a, b) => (a.tagName === "A") - (b.tagName === "A"));
        if (!els.length) return null;
        const label = (els[0].innerText || els[0].value || "").trim().slice(0, 60);
        els[0].click();
        return label;
      }, CLICK_RX.source);
      if (!clicked) break;
      steps.push("clic : " + clicked);
      await Promise.race([page.waitForNavigation({ timeout: 8000 }).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    }
    const text = await page.evaluate(() => document.body ? document.body.innerText.slice(0, 4000) : "");
    const ok = DONE_RX.test(text);
    return json({ ok, steps, result: ok ? "confirmé par la page" : "pas de confirmation visible — à vérifier à la main", excerpt: text.slice(0, 300) });
  } catch (e) {
    return json({ ok: false, steps, error: String(e && e.message || e) }, 502);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    const user = userOf(request, env);
    if (!user) return json({ error: "access_required" }, 401);
    if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "bad_origin" }, 403);

    switch (url.pathname) {
      case "/api/whoami":
        return json({ user, access: user !== "local", kv: !!env.KV, browser: !!env.BROWSER });
      case "/api/state":
        if (request.method === "GET") return getState(env, user);
        if (request.method === "PUT") return putState(request, env, user);
        break;
      case "/api/unsub":
        if (request.method === "POST") return oneClick(request);
        break;
      case "/api/browser-unsub":
        if (request.method === "POST") return browserUnsub(request, env);
        break;
    }
    return json({ error: "not_found" }, 404);
  },
};
