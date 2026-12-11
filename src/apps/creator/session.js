/* The creator's way into the dashboard.
   - Signed in (tokens stored): load everything from the API, then open the dashboard. A brand account is sent to the
     brand dashboard; an account that hasn't finished sign-up goes to #setup.
   - Signed out: a read-only guest view of Home and Find Jobs with the public briefs. Any other click asks them to sign in.
   - Signed in, ID check not approved yet: Home (with the steps to approval), profile, setup, #kyc and Help only.
     Collabs, bids, deals, earnings and messages open once a Super admin approves the ID check (core/kyc-gate.js).
   - Session lost (refresh token expired or revoked): to the shared sign-in page with the "session expired" note.
   - The prototype's own #login screen hands over to the shared sign-in page, which has the creator / brand toggle.

   The parity build runs on the prototype's sample data and skips all of this. */
import { clearAuth, isSignedIn, setSessionLostHandler } from "../../shared/api/client";
import { signOut } from "../../shared/api/auth";
import { stopLive } from "../../shared/api/realtime";
import { LLD, setRouteGuard, store } from "./core";
import { setGuestRoutes } from "./core/router";
import { creatorApi, loadCreator, loadGuest } from "./live/creator";
import { wireCreatorOffers } from "./live/creator-offers";
import { showSkeleton, wireBusyButtons } from "../../shared/ux";
import { setAccountMenu } from "../../shared/react/account-menu";
import { promptSignInSheet, showLoadFailed } from "../../shared/react/session-ui";
import { here } from "@/shared/addr";
import { LOCKED_UNTIL_APPROVED, approved, lockedText } from "./core/kyc-gate";
import { CREATOR_KYC } from "./flags";
import { askBasics } from "./screens/profile/basics";

const OPEN_DURING_SETUP = new Set(["setup", "login"]);
const GUEST_ROUTES = new Set(["home", "jobs", "login"]);

const view = () => document.getElementById("view");

/** F4: a page-shaped skeleton at once (never a blank area); a tab clicked meanwhile opens as soon as data lands. */
function loading(on, text = "Loading your dashboard") {
  if (on) showSkeleton(view(), text);
}

/** F5: the avatar opens Profile, Settings, Help and Sign out, so signing out is two clicks from anywhere. */
function avatarMenu() {
  const toSettings = () => {
    LLD.go("#profile");
    setTimeout(
      () => document.querySelector("[data-settings]")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      80,
    );
  };
  setAccountMenu({
    who: () => ({ name: store.s.me.name, sub: store.s.session.email || store.s.me.handle || "" }),
    items: [
      { label: "Profile", icon: "user", run: () => LLD.go("#profile") },
      { label: "Settings", icon: "filter", run: toSettings },
      { label: "Help", icon: "info", run: () => LLD.go("#support") },
      { kind: "sep", label: "" },
      {
        label: "Sign out",
        icon: "logout",
        run: () =>
          store.set(s => {
            s.session.signedIn = false;
          }, "signed-out"),
      },
    ],
  });
}

function failed(retry) {
  showLoadFailed(view(), retry);
}

/* ---------- guest mode: look, don't touch ---------- */

function promptSignIn(why = "Sign in to continue") {
  promptSignInSheet(why, "creator");
}

function guardClicks() {
  document.addEventListener(
    "click",
    e => {
      if (!store.s.session.guest || store.s.session.signedIn) return;
      const t = e.target;
      if (t.closest(".sheet, [role=dialog], [data-guest-ok]")) return;
      const nav = t.closest("a[data-nav], a[href^='#']");
      if (nav) {
        const name = (nav.getAttribute("href") || "").replace(/^#/, "").split("-")[0];
        if (GUEST_ROUTES.has(name) && !(nav.getAttribute("href") || "").includes("-")) return;
      }
      /* searching, filtering and sorting the briefs is looking, not doing */
      if (
        t.closest(
          "#view .jobs-filters, #view .jobs-search, #view .jobs-sort, #view .jobs-bar, .ui-select, [role=listbox]",
        )
      )
        return;
      const hit = t.closest(
        "a, button, input, select, textarea, label, summary, [data-go], [role=button], [tabindex]",
      );
      if (!hit || hit.id === "view") return;
      e.preventDefault();
      e.stopPropagation();
      promptSignIn();
    },
    true,
  );
}

/* ---------- signed in ---------- */

async function enterSignedIn() {
  loading(true);
  try {
    const user = await loadCreator(store);
    if (user.role === "brand") {
      location.replace("/brand" + (here() || "#home")); // the same screen on the brand side, if it has one
      return false;
    }
    document.documentElement.classList.remove("is-guest");
    store.set(s => {
      s.session.guest = false;
      s.session.expired = false;
      s.session.firstLogin = !!user.needsOnboarding || !user.role;
    }, "signed-in");
    return true;
  } catch (e) {
    const status = e.status;
    if (status === 401) {
      clearAuth();
      return enterGuest();
    }
    return new Promise(resolve => failed(() => resolve(enterSignedIn())));
  }
}

async function enterGuest() {
  loading(true, "Loading Linkloom");
  await loadGuest(store);
  document.documentElement.classList.add("is-guest");
  store.set(s => {
    s.session.signedIn = false;
    s.session.guest = true;
    s.me.name = "Guest";
    s.me.handle = "Not signed in";
  }, "guest");
  return true;
}

/** The prototype marks demo-only bits ("Sample" tags, the brand-side demo buttons, KYC demo outcomes). The real app hides them. */
function hideDemoBits() {
  const st = document.createElement("style");
  /* a guest has no profile to match against, so match scores are hidden until they sign in */
  st.textContent =
    ".sample,.kyc-sample,.work-demo,.login-sample{display:none!important}" +
    "html.is-guest .jobs-pct,html.is-guest .jobs-match,html.is-guest #jobFitH{display:none!important}";
  document.head.appendChild(st);
}

/** Returns false (or resolves to false) when the page is leaving, so the dashboard should not boot. */
export function initSession() {
  if (import.meta.env.VITE_TEST_HOOKS) return true;
  hideDemoBits();

  const live = LLD;
  live.live = Object.assign(Object.create(null), creatorApi, {
    guest: !isSignedIn(),
    promptSignIn,
    async reload() {
      await loadCreator(store);
    },
    afterSignIn(user) {
      if (user.role === "brand") {
        location.href = "/brand" + (here() || "#home");
        return;
      }
      loading(true);
      void loadCreator(store)
        .then(u => {
          const isNew = !!u.needsOnboarding || !u.role;
          store.set(s => {
            s.session.signedIn = true;
            s.session.guest = false;
            s.session.expired = false;
            s.session.firstLogin = isNew;
          }, "signed-in");
          LLD.toast(isNew ? "Signed in. Let's set up your profile." : "Signed in", "check");
          LLD.go(isNew ? "#setup" : "#home");
        })
        .catch(() => failed(() => location.reload()));
    },
  });

  setSessionLostHandler(() => {
    stopLive();
    location.href = "/signin?role=creator&expired=1";
  });

  setGuestRoutes(GUEST_ROUTES);
  wireBusyButtons();
  avatarMenu();
  wireCreatorOffers();
  guardClicks();

  setRouteGuard(name => {
    const { signedIn, firstLogin } = store.s.session;
    /* The dashboard's own sign-in screen is the prototype's. Real sign-in and sign-up happen on the shared page,
       which has the creator / brand toggle. */
    if (name === "login") {
      if (signedIn) return firstLogin ? "#setup" : "#home";
      location.replace(`/signin?role=creator${/expired/.test(here()) ? "&expired=1" : ""}`);
      return null;
    }
    if (signedIn && firstLogin && !OPEN_DURING_SETUP.has(name)) return "#setup";
    /* the ID check is switched off for now (flags.js): an old link or notification to it opens Home */
    if (name === "kyc" && !CREATOR_KYC) return "#home";
    /* collabs, bids, deals, earnings and messages wait for a Super admin to approve the ID check (core/kyc-gate.js) */
    if (signedIn && LOCKED_UNTIL_APPROVED.has(name) && !approved()) {
      setTimeout(() => LLD.toast(lockedText(), "shield"), 0);
      return "#home";
    }
    /* date of birth and gender are required (2026-12-09): a creator missing either is asked on whatever screen opens */
    setTimeout(askBasics, 0);
    return null;
  });

  store.on(why => {
    if (why === "chat-live" && here() === "#messages") LLD.route();
    /* approved (or not) while Home is open: draw it again, so the steps give way to the collabs and the welcome */
    if (why === "kyc-live" && here() === "#home") LLD.route();
  });

  /* Signing out anywhere (profile, setup) ends the server session too, then hands over to the shared page. */
  let was = isSignedIn();
  store.on(why => {
    const now = store.s.session.signedIn;
    if (was && !now && why === "signed-out") {
      stopLive();
      void signOut().finally(() => (location.href = "/signin?role=creator&out=1"));
    }
    was = now;
  });

  return isSignedIn() ? enterSignedIn() : enterGuest();
}
