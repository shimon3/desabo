// Désabo — routes API partagées (Worker et Cloudflare Pages Functions)
// Sert le site (public/) + 4 routes API :
//   GET  /api/whoami          → qui est connecté (Cloudflare Access) + fonctions dispo
//   GET  /api/state           → état synchronisé (KV)
//   PUT  /api/state           → sauvegarde de l'état (KV)
//   POST /api/unsub           → désinscription 1 clic (RFC 8058) côté serveur, avec vrai statut HTTP
//   POST /api/browser-unsub   → ouvre la page de désinscription dans un navigateur (Browser Run) et clique

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// --- sécurité ---------------------------------------------------------------
function userOf(request, env) {
  // Cloudflare Access ajoute cet en-tête quand le site est protégé.
  const email = request.headers.get("cf-access-authenticated-user-email");
  if (email) return email.toLowerCase();
  // Par défaut on refuse tout sans Cloudflare Access (mettre REQUIRE_ACCESS="false" seulement en local).
  if (env.REQUIRE_ACCESS === "false") return "local";
  return null;
}
function sameOrigin(request) {
  const o = request.headers.get("origin");
  return !o || o === new URL(request.url).origin;
}
// Bloque les URL internes (anti-SSRF) : uniquement https vers un nom de domaine public.
export function safeUrl(raw) {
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

export async function handleApi(request, env, opts = {}) {
    const url = new URL(request.url);

    const user = userOf(request, env);
    if (!user) return json({ error: "access_required" }, 401);
    if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "bad_origin" }, 403);

    switch (url.pathname) {
      case "/api/whoami":
        return json({ user, access: user !== "local", kv: !!env.KV, browser: !!(env.BROWSER && opts.browserUnsub) });
      case "/api/state":
        if (request.method === "GET") return getState(env, user);
        if (request.method === "PUT") return putState(request, env, user);
        break;
      case "/api/unsub":
        if (request.method === "POST") return oneClick(request);
        break;
      case "/api/browser-unsub":
        if (request.method === "POST") return opts.browserUnsub ? opts.browserUnsub(request, env) : json({ ok: false, error: "browser_missing" }, 501);
        break;
    }
    return json({ error: "not_found" }, 404);
}
