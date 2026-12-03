/* Clean, real addresses (product decision, 2026-12-03): the bar shows where you are, like
   linkloom.burntstack.in/home, /jobs, /job/k1, /post, /profile, /signin. No .html, no /app or /brand, no #.

   Inside the dashboards the screens still change with the hash (#home, #job-k1, …), as they always have; this module
   turns each one into its path right away (#job-k1 → /job/k1) with history.replaceState, and back again when a page
   opens on a path. Every path is a real address: reloading /job/k1 asks the server for it, and vercel.json (and the
   dev server in vite.config.js) serves the right dashboard for it, picked by the `ll_app` cookie this module sets
   ("creator" or "brand"; no cookie → the creator dashboard, whose guest view and sign-in redirect handle the rest).
   - here() is the screen showing now ("#job-k1"), for code that used to read location.hash;
   - appName() is "creator", "brand" or "" (landing, sign-in);
   - pathFor("#job-k1") is "/job/k1", for links shared outside the app.
   The landing page and sign-in only drop a stray #section or the ?role=… query from the bar (sign-in keeps the
   query in the history entry, so a reload still opens the same form). */

const doc = location.pathname + location.search;
let app = "";
let cur = "";
let started = false,
  t = 0;

/** "#job-k1" → "/job/k1", "#home" → "/home", "" → "/home". */
export function pathFor(hash) {
  const s = String(hash || "").replace(/^#/, "");
  if (!s) return "/home";
  const i = s.indexOf("-");
  return "/" + (i < 0 ? s : s.slice(0, i) + "/" + s.slice(i + 1));
}
/** "/job/k1" → "#job-k1", "/home" → "#home", "/" → "". */
export function hashFor(path) {
  const segs = String(path || "")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean)
    .map(x => {
      try {
        return decodeURIComponent(x);
      } catch {
        return x;
      }
    });
  if (!segs.length) return "";
  return "#" + segs[0] + (segs.length > 1 ? "-" + segs.slice(1).join("/") : "");
}
/* the dashboards' own file addresses, which are not screens: /app, /app.html, /brand, /brand.html */
const isDocPath = p => /^\/(app|brand)?(\.html)?\/?$/.test(p) || p === "/index.html";

/** The screen showing now, like location.hash used to be ("" for none). */
export const here = () => location.hash || cur;
/** "creator", "brand", or "" on the landing page and sign-in. */
export const appName = () => app;
/** This page's address as it was opened ("/signin?role=brand"). */
export const page = () => doc;
export const pagePath = () => doc.split("?")[0];
/** The query the page was opened with; on sign-in, also after a reload (it is kept in the history entry). */
export const pageSearch = () => {
  const q = doc.includes("?") ? doc.slice(doc.indexOf("?")) : "";
  if (q) return q;
  const s = history.state;
  return s && typeof s.llq === "string" ? s.llq : "";
};

function write() {
  t = 0;
  try {
    const keep = history.state && typeof history.state === "object" ? history.state : {};
    if (app) history.replaceState({ ...keep, llr: cur }, "", pathFor(cur));
    else history.replaceState({ ...keep, llq: pageSearch() }, "", location.pathname);
  } catch {
    /* a sandboxed frame can refuse: the address just stays as it is */
  }
}
const later = () => {
  clearTimeout(t);
  /* after every other hashchange listener has read the real hash */
  t = setTimeout(write, 0);
};

/** Shows `hash` as the current screen without a new history entry (was history.replaceState(null, "", hash)). */
export function replaceRoute(hash) {
  cur = hash || "";
  if (started) write();
}

/** Turns clean addresses on for this page. Call it once, first thing, from the page's entry script.
    `name` is "creator" or "brand" for a dashboard, nothing for the landing page and sign-in. */
export function startAddr(name = "") {
  if (started || typeof window === "undefined") return;
  started = true;
  app = name;
  if (app) {
    try {
      document.cookie = `ll_app=${app}; path=/; max-age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    } catch {
      /* cookies blocked: a reload of a brand screen opens the creator dashboard, which sends brands back here */
    }
    /* the screen to open: an old-style #screen, else the path (/job/k1), else Home */
    cur = location.hash || (isDocPath(location.pathname) ? "" : hashFor(location.pathname));
    later();
  } else if (location.hash || location.search) write();

  addEventListener("hashchange", () => {
    if (!location.hash) return; // our own replay (popstate below): the screen is already in `cur`
    cur = location.hash;
    if (app) later();
    else write();
  });
  addEventListener("popstate", () => {
    if (!app || location.hash) return; // a fresh #screen: "hashchange" follows and handles it
    const s = history.state;
    const next = s && typeof s.llr === "string" ? s.llr : hashFor(location.pathname);
    if (next === cur) return;
    cur = next;
    dispatchEvent(new HashChangeEvent("hashchange"));
  });
  /* the page was put away and brought back (bfcache) */
  addEventListener("pageshow", e => e.persisted && app && write());
}

/* kept for the entries written before clean paths: same as startAddr() */
export const startMask = startAddr;
