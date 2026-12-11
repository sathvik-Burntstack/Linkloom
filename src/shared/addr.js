/* Real addresses (product decision, 2026-12-03; routing by path since 2026-12-11): the bar shows where you are, like
   linkloom.burntstack.in/home, /jobs, /job/k1, /post, /profile, /signin. No .html, no /app or /brand, no #.

   The dashboards route by path with the History API: opening a screen pushes its real address (/job/k1), Back and
   Forward go through those addresses, and a reload or a link opened in a new tab asks the server for that address,
   which vercel.json (and the dev server in vite.config.js) answers with the right dashboard, picked by the `ll_app`
   cookie this module sets ("creator" or "brand"; no cookie → the creator dashboard), or by `?as=brand` / `?as=creator`
   on a link from another page (dashHref).
   Inside the code a screen is still named the way it always was, "#name-param" ("#job-k1"): go("#job-k1") opens it and
   here() says which one is showing. A link written as href="#job-k1" is shown with its real address (href="/job/k1"),
   so hovering, copying and opening it in a new tab use the address; a click on it opens the screen without a reload.
   - here() is the screen showing now ("#job-k1"), for code that used to read location.hash;
   - navigate("#job-k1") opens a screen (navigate(h, true) without a new history entry); the routers call it;
   - onRouteChange(fn) runs fn whenever the screen changes (a link, navigate, Back, Forward);
   - appName() is "creator", "brand" or "" (landing, sign-in);
   - pathFor("#job-k1") is "/job/k1"; dashHref("brand", "#post") is "/post?as=brand", for links from other pages;
   - linkHash(a) is the screen a link opens ("#job-k1"), whichever way its href is written.
   The landing page and sign-in only drop a stray #section or the ?role=… query from the bar (sign-in keeps the
   query in the history entry, so a reload still opens the same form). */

const doc = location.pathname + location.search;
let app = "";
let cur = "";
let started = false;

/* the dashboards' screens: the same list as vercel.json and vite.config.js ("brand" is a creator's page of a brand,
   /brand/b1; /brand alone is the brand dashboard's own address) */
export const SCREENS = new Set(
  "active bid bids brand campaign campaigns cart chat creator creators earnings forgot home job jobs kyc login messages payments pitches post profile reports reset saved setup signup support work".split(
    " ",
  ),
);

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
/** A link to a dashboard screen from another page (landing, sign-in, the other dashboard): "/post?as=brand". */
export const dashHref = (name, hash) => pathFor(hash) + "?as=" + name;

/* the dashboards' file addresses, which are not screens: /app, /app.html, /brand, /brand.html */
const isDocPath = p => /^\/(app|brand)?(\.html)?\/?$/.test(p) || p === "/index.html";
/* "#job-k1" when it names a dashboard screen, else null ("#main", "#how", a sign-in token) */
const screenHash = h => {
  const s = String(h || "");
  const name = s.replace(/^#/, "").split("-")[0];
  return s.startsWith("#") && SCREENS.has(name) ? s : null;
};
/* the screen a same-site path opens ("/job/k1" → "#job-k1"), or null */
const screenOfPath = p => (isDocPath(p) ? null : screenHash(hashFor(p)));

/** The screen a link opens ("#job-k1"), from href="#job-k1" or href="/job/k1"; "" when it isn't a screen link. */
export function linkHash(a) {
  const raw = (a && a.getAttribute && a.getAttribute("href")) || "";
  if (raw.startsWith("#")) return screenHash(raw) || "";
  try {
    const u = new URL(raw, location.href);
    return u.origin === location.origin ? screenOfPath(u.pathname) || "" : "";
  } catch {
    return "";
  }
}

/** The screen showing now, like location.hash used to be ("" for none). */
export const here = () => cur || screenHash(location.hash) || "";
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

const subs = new Set();
/** Runs `fn` whenever the screen changes: a link, navigate(), Back or Forward. */
export const onRouteChange = fn => void subs.add(fn);
const notify = () =>
  subs.forEach(fn => {
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
  });

function write(push = false) {
  try {
    const keep = !push && history.state && typeof history.state === "object" ? history.state : {};
    if (app) history[push ? "pushState" : "replaceState"]({ ...keep, llr: cur }, "", pathFor(cur));
    else history.replaceState({ ...keep, llq: pageSearch() }, "", location.pathname);
  } catch {
    /* a sandboxed frame can refuse: the address just stays as it is */
  }
}

/** Opens the screen `hash` ("#job-k1") at its address; `replace` swaps the current history entry instead of adding
    one (a redirect). Used by the routers' go(). */
export function navigate(hash, replace = false) {
  cur = hash || "";
  if (started) write(!replace);
  notify();
}

/** Shows `hash` as the current screen's address without opening it or adding a history entry (a screen that changes
    its own view, like the profile's brand preview). */
export function replaceRoute(hash) {
  cur = hash || "";
  if (started) write();
}

/* a link to `href="#job-k1"` gets its real address, `href="/job/k1"` */
function realHrefs(root) {
  const fix = a => {
    const h = screenHash(a.getAttribute("href"));
    if (h) a.setAttribute("href", pathFor(h));
  };
  if (root.matches && root.matches("a[href^='#']")) fix(root);
  root.querySelectorAll && root.querySelectorAll("a[href^='#']").forEach(fix);
}

/** Turns real addresses on for this page. Call it once, first thing, from the page's entry script.
    `name` is "creator" or "brand" for a dashboard, nothing for the landing page and sign-in. */
export function startAddr(name = "") {
  if (started || typeof window === "undefined") return;
  started = true;
  app = name;
  if (!app) {
    if (location.hash || location.search) write();
    addEventListener("hashchange", () => location.hash && write());
    return;
  }

  try {
    document.cookie = `ll_app=${app}; path=/; max-age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {
    /* cookies blocked: a reload of a brand screen opens the creator dashboard, which sends brands back here */
  }
  /* the screen to open: the path (/job/k1), else an old-style link's #screen (/app#jobs), else Home; the address is
     then written the one way (/jobs), without ?as= or #, in place of the one it was opened with */
  cur = screenHash(location.hash) || (isDocPath(location.pathname) ? "" : hashFor(location.pathname));
  write();

  /* Back and Forward */
  addEventListener("popstate", () => {
    const s = history.state;
    const next = s && typeof s.llr === "string" ? s.llr : screenOfPath(location.pathname);
    if (next == null || next === cur) return; // an in-page #anchor, or the same screen
    cur = next;
    notify();
  });
  /* code that still sets location.hash = "#jobs" (or a typed #jobs): open the screen at its address */
  addEventListener("hashchange", () => {
    const h = screenHash(location.hash);
    if (!h) return;
    cur = h;
    write();
    notify();
  });
  /* a click on a screen link opens it here, without loading the page again; a new tab, a modified click or a link
     to the other dashboard (?as=…) is left to the browser */
  document.addEventListener("click", e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const as = new URL(a.href, location.href).searchParams.get("as");
    if (as && as !== app) return;
    const h = linkHash(a);
    if (!h) return;
    e.preventDefault();
    if (h !== cur) navigate(h);
  });
  /* links get their real address as soon as they are drawn */
  const watch = () => {
    realHrefs(document.body);
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === "attributes") realHrefs(m.target);
        else m.addedNodes.forEach(n => n.nodeType === 1 && realHrefs(n));
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["href"],
    });
  };
  if (document.body) watch();
  else addEventListener("DOMContentLoaded", watch, { once: true });
  /* the page was put away and brought back (bfcache) */
  addEventListener("pageshow", e => e.persisted && write());
}

/* kept for the entries written before clean paths: same as startAddr() */
export const startMask = startAddr;
