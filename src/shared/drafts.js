/* Drafts that survive leaving the app (2026-12-04).
   Phones throw away a page that sits in the background (switching to WhatsApp to copy a UPI ID, taking a call), and
   closing the tab drops sessionStorage, so anything typed only into memory was gone when the person came back.
   These keep a form's typed values in localStorage on this device:
   - per account (the signed-in user's id, "guest" before sign-in), so a shared phone never shows one person's draft
     to another;
   - for 14 days, then dropped;
   - never passwords: callers pass only the fields worth keeping.
   saveDraft(name, data) / loadDraft(name) / clearDraft(name); onLeave(fn) runs fn when the page is hidden or left
   (the moment phones may discard it) and returns a function that stops it. */
import { storedUser } from "./api/client";

const PRE = "ll-draft:";
const MAX_AGE = 14 * 24 * 60 * 60 * 1000;

const who = () => {
  try {
    const u = storedUser();
    return (u && u.id && String(u.id)) || "guest";
  } catch {
    return "guest";
  }
};
const keyOf = name => `${PRE}${who()}:${name}`;

/** The saved draft, or null (none, too old, or unreadable). */
export function loadDraft(name) {
  try {
    const raw = localStorage.getItem(keyOf(name));
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Date.now() - (v.at || 0) > MAX_AGE) {
      localStorage.removeItem(keyOf(name));
      return null;
    }
    return v.data ?? null;
  } catch {
    return null;
  }
}

/** Keeps `data` (plain JSON) as the draft. Returns false if the device refused (storage full or off). */
export function saveDraft(name, data) {
  try {
    localStorage.setItem(keyOf(name), JSON.stringify({ at: Date.now(), data }));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(name) {
  try {
    localStorage.removeItem(keyOf(name));
  } catch {
    /* storage off: nothing was kept */
  }
}

/** Runs `fn` when the page is hidden (app switch, lock screen, tab change) or left. Returns a stop function. */
export function onLeave(fn) {
  const vis = () => document.visibilityState === "hidden" && fn();
  addEventListener("pagehide", fn);
  document.addEventListener("visibilitychange", vis);
  return () => {
    removeEventListener("pagehide", fn);
    document.removeEventListener("visibilitychange", vis);
  };
}

/* drafts older than MAX_AGE, from any account, are cleared once per page load */
try {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(PRE)) continue;
    try {
      const v = JSON.parse(localStorage.getItem(k) || "null");
      if (!v || Date.now() - (v.at || 0) > MAX_AGE) localStorage.removeItem(k);
    } catch {
      localStorage.removeItem(k);
    }
  }
} catch {
  /* storage off */
}
