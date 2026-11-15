// Désabo — Worker Cloudflare (site + API + navigateur Browser Run)
import puppeteer from "@cloudflare/puppeteer";
import { handleApi, json, safeUrl } from "./api.js";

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
    return handleApi(request, env, { browserUnsub });
  },
};
