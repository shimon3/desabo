// Point 11 — interface FR / עברית
let LANG = (function(){ try { return localStorage.getItem("desabo:lang") || "fr"; } catch(e){ return "fr"; } })();
function T(fr, he){ return LANG === "he" && he ? he : fr; }
function applyI18n(){
  document.documentElement.lang = LANG;
  document.documentElement.dir = LANG === "he" ? "rtl" : "ltr";
  document.querySelectorAll("[data-he]").forEach(el => {
    if (el.dataset.fr === undefined) el.dataset.fr = el.innerHTML;
    el.innerHTML = LANG === "he" ? el.dataset.he : el.dataset.fr;
  });
  document.querySelectorAll("[data-he-ph]").forEach(el => {
    if (el.dataset.frPh === undefined) el.dataset.frPh = el.placeholder;
    el.placeholder = LANG === "he" ? el.dataset.hePh : el.dataset.frPh;
  });
  document.querySelectorAll("#langSw button").forEach(b => b.classList.toggle("on", b.dataset.l === LANG));
}
function setLang(l){ LANG = l; try { localStorage.setItem("desabo:lang", l); } catch(e){} applyI18n(); if (window.renderAll) renderAll(); }
