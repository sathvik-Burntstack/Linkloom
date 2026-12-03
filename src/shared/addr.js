/* The address bar shows only the site, https://linkloom.burntstack.in: never /app, /brand, /signin, .html or the
   #screen (product decision, 2026-12-03). The app still moves between screens with the hash (#home, #post, …) as it
   always has; this module just puts the bare site address back in the bar right after each move, and keeps what was
   there in the history entry's state ({ llp: the page, llr: the screen }):
   - here() is the screen showing now ("#post"), for code that used to read location.hash;
   - page() is this document's own address ("/brand", "/signin?role=brand"), for code that used location.pathname;
   - Back and Forward land on masked entries: popstate puts the screen back and replays "hashchange" for the router;
   - a reload, or Back into another page, asks the server for "/" (the landing page); index.html reads the entry's
     state there and opens the page and screen it belonged to (see the script at the top of index.html).
   Links into the app (emails, shared links) still work: the page opens on the screen, then the bar is cleaned. */

const doc = location.pathname + location.search;
let cur = location.hash || "";
let started = false,
  t = 0;

/** The screen showing now, like location.hash used to be ("" for none). */
export const here = () => location.hash || cur;
/** This page's own address, as it was opened ("/app", "/signin?role=brand"). */
export const page = () => doc;
/** This page's own path, without the query ("/app", "/brand.html" in dev). */
export const pagePath = () => doc.split("?")[0];
/** This page's own query string, as it was opened ("?role=brand", or ""). */
export const pageSearch = () => (doc.includes("?") ? doc.slice(doc.indexOf("?")) : "");

function mask() {
  t = 0;
  try {
    const keep = history.state && typeof history.state === "object" ? history.state : {};
    history.replaceState({ ...keep, llp: doc, llr: cur }, "", "/");
  } catch {
    /* a sandboxed frame can refuse: the address just stays as it is */
  }
}
const later = () => {
  clearTimeout(t);
  /* after every other hashchange listener has read the real hash */
  t = setTimeout(mask, 0);
};

/** Shows `hash` as the current screen without a new history entry (was history.replaceState(null, "", hash)). */
export function replaceRoute(hash) {
  cur = hash || "";
  if (started) mask();
}

/** Turns the masking on for this page. Call it once, first thing, from the page's entry script. */
export function startMask() {
  if (started || typeof window === "undefined") return;
  started = true;
  mask();
  addEventListener("hashchange", () => {
    if (!location.hash) return; // our own replay (popstate below), the screen is already in `cur`
    cur = location.hash;
    later();
  });
  addEventListener("popstate", () => {
    if (location.hash) return; // a fresh #screen: "hashchange" follows and handles it
    const s = history.state;
    if (!s || typeof s.llr !== "string") return;
    if (s.llp && s.llp !== doc) {
      /* an entry of another page (it shouldn't happen inside one page, but never show the wrong one) */
      location.replace(s.llp + s.llr);
      return;
    }
    if (s.llr === cur) return;
    cur = s.llr;
    dispatchEvent(new HashChangeEvent("hashchange"));
  });
  /* the page was put away and brought back (bfcache): the bar may show the real address again */
  addEventListener("pageshow", e => e.persisted && mask());
}
