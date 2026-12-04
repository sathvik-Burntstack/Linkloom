/* Google Identity Services. Google only issues an ID token from its own button (or One Tap), so the designed
   "Continue with Google" button gets Google's real button laid over it, invisible, at the same size.
   The page keeps its look; the click lands on Google's button.
   Until Google's button is really there, a click on the designed one would do nothing, so the page is told the state
   ("loading", "ready", "failed") and shows it on the button; after a failure a click on the button tries again. */
const CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  "294352840322-vkb46ta3fhu2i3atlvjb06htm6ured2p.apps.googleusercontent.com";
const SRC = "https://accounts.google.com/gsi/client";
const LOAD_MS = 15000; // a hung request (no load, no error) counts as failed after this
const BUTTON_MS = 10000; // Google's script loaded but drew no button

export const GOOGLE_BLOCKED =
  "Google sign-in couldn't load. A weak connection, or an ad or tracker blocker, can stop it. Try again, or use your email.";
const NO_BUTTON = "Google sign-in didn't start. Try again, or use your email.";

/* ---------- phones: the whole page goes to Google and comes back (2026-12-03) ----------
   On phones (iOS Safari, Chrome on iPhone, Android) Google's invisible button opened no window when tapped, so
   nobody could sign in with Google there. Phones use Google's own sign-in page instead: the tab goes to
   accounts.google.com and returns to /signin#id_token=…, which the sign-in page reads (takeGoogleReturn) and sends
   to /v1/auth/google/ like the button's token. Nothing runs in a popup or a cross-site frame, so Safari's blocking
   of those doesn't matter.
   Needs, in Google Cloud > Credentials > this OAuth client > Authorized redirect URIs:
   https://linkloom.burntstack.in/signin (and every other origin that serves the app, plus /signin). */
const UA = typeof navigator === "undefined" ? "" : navigator.userAgent || "";
const IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && (navigator.maxTouchPoints || 0) > 1);
/* 2026-12-03, later: Safari on the Mac didn't open Google's window from the invisible button either, so every browser
   now goes to Google's page and back. The popup-button code below stays, unused, in case it's wanted again. */
export const PHONE_GOOGLE = typeof window !== "undefined";
/* Apps' own browsers (Instagram, Facebook, LinkedIn, Snapchat, TikTok, X, Android web views): Google refuses to
   sign anyone in inside them ("disallowed_useragent"), so the person has to open the page in Safari or Chrome. */
const IN_APP =
  /Instagram|FBAN|FBAV|FB_IAB|FBIOS|LinkedInApp|Snapchat|musical_ly|TikTok|Twitter|Line\/|; wv\)/i.test(UA);
const IN_APP_MSG = IOS
  ? "Google doesn't allow sign-in inside this app's browser. Tap the button to open Linkloom in Safari, or use your email."
  : "Google doesn't allow sign-in inside this app's browser. Tap the button to open Linkloom in Chrome, or use your email.";
/** In an app's own browser, the Google button's label: it opens the real browser instead. "" elsewhere. */
export const OUTSIDE_LABEL = IN_APP ? (IOS ? "Open in Safari for Google" : "Open in Chrome for Google") : "";
const RETURN_KEY = "ll_google_return";
const returnUri = () => location.origin + "/signin";
const rand = () => {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, "0")).join("");
};

/** Opens this page in the phone's real browser, out of an app's own browser. */
function openOutside() {
  const url = location.href;
  if (IOS) location.href = "x-safari-" + url;
  else
    location.href =
      "intent://" + url.replace(/^https?:\/\//, "") + "#Intent;scheme=https;package=com.android.chrome;end";
}

/** Sends the tab to Google's sign-in. `extra` (role, remember…) comes back with the token. */
function goToGoogle(extra) {
  const state = rand(),
    nonce = rand();
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ state, extra: extra || {}, at: Date.now() }));
  } catch {
    /* private mode with storage off: the return is still accepted below, without the state check */
  }
  const p = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: returnUri(),
    response_type: "id_token",
    scope: "openid email profile",
    nonce,
    state,
    prompt: "select_account",
  });
  location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + p);
}

/* Read once, when this module loads: the sign-in page imports it before shared/addr-start, which clears the #… from
   the bar. */
const RETURNED = (() => {
  if (typeof location === "undefined" || !/[#&](id_token|error)=/.test(location.hash)) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) || "null");
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* no storage: no saved state to compare */
  }
  try {
    history.replaceState(history.state, "", location.pathname + location.search);
  } catch {
    /* the token just stays in the bar until the next screen */
  }
  if (saved && saved.state && h.get("state") !== saved.state)
    return { error: "Google sign-in didn't finish. Please try again.", extra: saved.extra || {} };
  const err = h.get("error");
  if (err)
    return {
      error:
        err === "access_denied" ? "" : "Google sign-in didn't finish. Please try again, or use your email.",
      extra: (saved && saved.extra) || {},
    };
  return { token: h.get("id_token") || "", extra: (saved && saved.extra) || {} };
})();

/** After Google sent the tab back: { token, extra } or { error, extra } (error "" = the person cancelled); else null.
    Returns it once. */
export function takeGoogleReturn() {
  const r = RETURNED;
  return r && !r.taken ? ((r.taken = true), r) : null;
}

let loading = null;
let handler = null;

function load() {
  const w = window;
  if (w.google?.accounts?.id) return Promise.resolve(init(w.google));
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.defer = true;
    const fail = () => {
      clearTimeout(t);
      loading = null; // the next attempt adds a fresh script
      reject(new Error(GOOGLE_BLOCKED));
    };
    const t = setTimeout(fail, LOAD_MS);
    s.onload = () => {
      clearTimeout(t);
      const g = window.google;
      if (!g?.accounts?.id) return fail();
      resolve(init(g));
    };
    s.onerror = fail;
    document.head.appendChild(s);
  });
  return loading;
}

let ready = false;
function init(g) {
  if (ready) return g;
  ready = true;
  g.accounts.id.initialize({
    client_id: CLIENT_ID,
    callback: r => r.credential && handler?.(r.credential),
    ux_mode: "popup",
    auto_select: false,
    cancel_on_tap_outside: true,
    itp_support: true,
  });
  return g;
}

/** Starts fetching Google's script before the page needs it (not on phones: they go to Google's page instead). */
export function preloadGoogle() {
  if (PHONE_GOOGLE) return;
  load().catch(() => {});
}

/* the phone version of attachGoogle: the designed button itself sends the tab to Google */
function attachPhone(button, onState, extra) {
  let paused = false;
  const click = e => {
    if (paused) return;
    e.preventDefault();
    e.stopPropagation();
    if (IN_APP) return openOutside();
    onState?.("busy-redirect");
    goToGoogle(extra?.());
  };
  button.addEventListener("click", click, true);
  /* after the caller's own render: attachGoogle is called while the page draws, where a redraw is refused */
  queueMicrotask(() => {
    if (IN_APP) onState?.("failed", IN_APP_MSG);
    else onState?.("ready");
  });
  return {
    retry() {},
    pause(on) {
      paused = !!on;
    },
    stop() {
      button.removeEventListener("click", click, true);
    },
  };
}

/** Lays Google's button over `button`. `onToken` gets the ID token after the person picks an account; `onState`
    gets "loading", "ready" or "failed" (with a message). Returns { retry, pause, stop }: retry() after a failure,
    pause(true) while signing in (clicks stop reaching Google's button), stop() removes the overlay.
    On phones the button sends the tab to Google instead (see PHONE_GOOGLE); `extra()` gives what the page needs back
    with the token (takeGoogleReturn), and onState may get "busy-redirect" while the tab leaves. */
export function attachGoogle(button, onToken, onState, extra) {
  handler = onToken;
  if (PHONE_GOOGLE) return attachPhone(button, onState, extra);
  const host = document.createElement("div");
  host.className = "gsi-overlay";
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    position: "absolute",
    inset: "0",
    opacity: "0.001",
    overflow: "hidden",
    zIndex: "2",
    cursor: "pointer",
  });
  const parentStyle = getComputedStyle(button);
  if (parentStyle.position === "static") button.style.position = "relative";
  button.appendChild(host);
  let gone = false;
  let attempt = 0;
  let stopObs = () => {};

  const start = () => {
    const mine = ++attempt;
    stopObs();
    host.replaceChildren();
    host.style.display = "none"; // no invisible layer over the button until Google's button is in it
    onState?.("loading");
    load()
      .then(g => {
        if (gone || mine !== attempt) return;
        const width = Math.max(200, Math.min(400, Math.round(button.getBoundingClientRect().width || 320)));
        host.style.display = "";
        g.accounts.id.renderButton(host, {
          type: "standard",
          size: "large",
          width,
          text: "continue_with",
          shape: "pill",
        });
        let shown = false;
        /* Centre Google's iframe on the designed button and scale it once, just enough that Google's clickable
           button covers all of it. (Scaling every nested layer compounded and pushed the real button below the
           designed one, leaving a few pixels at the bottom edge as the only spot that worked.) The iframe is the
           button plus Google's padding: 10 px each side, 2 px top and bottom. */
        const fit = () => {
          const ifr = host.querySelector("iframe");
          if (!ifr) return;
          host.querySelectorAll("div").forEach(n => {
            n.style.position = "static";
            n.style.transform = "none";
          });
          const w = ifr.offsetWidth || width + 20;
          const h = ifr.offsetHeight || 44;
          const s =
            Math.max(host.clientWidth / Math.max(1, w - 20), host.clientHeight / Math.max(1, h - 4)) * 1.04;
          Object.assign(ifr.style, {
            position: "absolute",
            left: "50%",
            top: "50%",
            margin: "0",
            transformOrigin: "center",
            transform: `translate(-50%, -50%) scale(${s.toFixed(3)})`,
          });
          if (!shown) {
            shown = true;
            clearTimeout(noButton);
            /* the iframe is in the page; give Google a moment to draw inside it before saying it's ready */
            const done = () => !gone && mine === attempt && onState?.("ready");
            if (ifr.contentDocument === null) ifr.addEventListener("load", done, { once: true });
            setTimeout(done, 1200);
          }
        };
        const noButton = setTimeout(() => {
          if (!shown && !gone && mine === attempt) {
            host.style.display = "none";
            onState?.("failed", NO_BUTTON);
          }
        }, BUTTON_MS);
        /* Google adds the iframe a moment after renderButton, and the designed button can change size */
        const mo = new MutationObserver(fit);
        mo.observe(host, { childList: true, subtree: true });
        const ro = new ResizeObserver(fit);
        ro.observe(host);
        stopObs = () => {
          clearTimeout(noButton);
          mo.disconnect();
          ro.disconnect();
        };
        fit();
      })
      .catch(e => {
        if (gone || mine !== attempt) return;
        host.style.display = "none";
        onState?.("failed", e.message);
      });
  };
  start();
  return {
    retry: start,
    pause(on) {
      host.style.pointerEvents = on ? "none" : "";
    },
    stop() {
      gone = true;
      stopObs();
      host.remove();
    },
  };
}
