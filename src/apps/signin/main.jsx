/* Shared sign-in page: pick a side, then sign in with a password, or sign up. Everything is email-only: there is no
   mobile-number sign-in or SMS code anywhere in the app.
   - Sign in: email, password.
   - Sign up: name (and brand name for brands), email, password and confirm password, in one step. No emailed code:
     the email service is down, so codes are off since 2026-12-03 (registerAccount, POST /v1/auth/register/).
   - Google: a new Google account adds its name (and brand name) and a password here (/signup/complete/).
   - Forgot password: no code either. Our team resets it by hand: the page says to email support, or use Google.
   The chosen colour carries the person into that dashboard.
   React: signin.html keeps the page frame (rings, logo); the card and the lede are drawn here, into the same elements. */
/* first: on phones Google sends the tab back here with the token after the #, which addr-start would clear */
import { OUTSIDE_LABEL, takeGoogleReturn } from "../../shared/api/google";
import "../../shared/addr-start"; // clean address in the bar (shared/addr.js)
import "./signin.css";
import "../../shared/analytics";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { useLayoutEffect, useRef, useState } from "react";
import { gsap } from "../../shared/vendor-gsap";
import { attachGoogle, preloadGoogle } from "../../shared/api/google";
import {
  authMessage,
  completeSignup,
  emailDestination,
  fetchMe,
  googleSignIn,
  isEmailTaken,
  passwordSignIn,
  registerAccount,
} from "../../shared/api/auth";
import { ApiError, clearAuth, isSignedIn } from "../../shared/api/client";
import { pageSearch } from "../../shared/addr";
import { clearDraft, loadDraft, onLeave, saveDraft } from "../../shared/drafts";

const G = matchMedia("(prefers-reduced-motion: reduce)").matches ? null : gsap;
const q = new URLSearchParams(pageSearch());
const COPY = {
  creator: {
    eyebrow: "For creators",
    sub: "Bid on brand collabs, do the work, and get paid from escrow the day they approve.",
    btn: "Sign in as a creator",
    create: "Create creator account",
    dash: "/home?as=creator",
    setup: "/setup?as=creator",
    hello: "Opening your creator dashboard",
  },
  brand: {
    eyebrow: "For brands",
    sub: "Find creators, post a collab, and pay into escrow. Money moves only when you approve the work.",
    btn: "Sign in as a brand",
    create: "Create brand account",
    dash: "/home?as=brand",
    setup: "/setup?as=brand",
    hello: "Opening your brand dashboard",
  },
};
/* Only an account with no side yet (a fresh Google sign-in) adds its name and password here (/signup/complete/).
   An email account already has its role; "needsOnboarding" stays true until its profile is filled in, and sending it
   back to this form made it call /signup/complete/ again, which the server refuses: email sign-in looked broken for
   everyone who hadn't finished setup (2026-12-04). Those accounts go to their dashboard's setup instead (open). */
const isNew = u => !u.role;
const badEmail = v =>
  !v.trim() ? "Enter your email." : "That email looks incomplete, for example you@brand.in.";
/* the sign-up's mobile number (the server requires one): 10 digits starting 6-9, with or without +91 or a leading 0 */
const mobileOf = v => {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
};
/* the server's field names, for a refusal the form has no box for */
const FIELD_NAMES = { role: "Account type", phone: "Mobile number", non_field_errors: "", detail: "" };
const RULES = [
  ["len", "at least 8 characters", p => p.length >= 8, "8+ characters"],
  ["letter", "a letter", p => /[a-z]/i.test(p), "A letter"],
  ["num", "a number", p => /\d/.test(p), "A number"],
  ["sym", "a symbol", p => /[^a-z0-9]/i.test(p), "A symbol"],
];
const missing = p => RULES.filter(([, , ok]) => !ok(p)).map(([, t]) => t);
const listText = a => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const Arrow = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
const EyeIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

/* the butter thread: a running stitch that draws across the rings and pulls through */
const thread = document.getElementById("thread");
const len = thread.getTotalLength();
const stitch = () => {
  if (!G) return;
  G.killTweensOf(thread);
  G.set(thread, { opacity: 1, strokeDasharray: `${len}`, strokeDashoffset: len });
  G.timeline()
    .to(thread, { strokeDashoffset: 0, duration: 0.9, ease: "power2.inOut" })
    .set(thread, { strokeDasharray: "4 7" })
    .to(thread, { strokeDashoffset: -44, opacity: 0, duration: 0.7, ease: "power2.in" });
};

/* fetch Google's script now, while the page draws, so its button is ready sooner */
preloadGoogle();

function SignIn() {
  /* the page's state, kept as one object as the plain-DOM version kept module variables; `draw` paints it */
  const S = useRef(null);
  if (!S.current)
    S.current = {
      role: q.get("role") === "brand" ? "brand" : "creator",
      mode: q.get("join") ? "signup" : q.get("forgot") ? "reset" : "signin",
      /* a new account that Google (or a session already on this device) signed in, still adding its details */
      verifiedUser: null,
      /* "other": Google or an existing session */
      verifiedBy: null,
      /* the account is new and still needs its name (and brand name) */
      needsProfile: false,
      busy: false,
      errs: {},
      inv: {},
      goBusy: null,
      suGoBusy: null,
      eyes: {},
      pw: "",
      sub: "",
      locked: false,
      /* Google's button: "loading" until Google's own button is laid over ours, then "ready"; "busy" while signing
         in with the picked account; "failed" (with gMsg) if Google couldn't load, when a click tries again */
      gState: "loading",
      gMsg: "",
      gHint: "",
    };
  const s = S.current;
  const [, tick] = useState(0);
  /* paint now; during the first draw (the layout effect below) React refuses a forced paint, so queue one there */
  const draw = () => (s.mounting ? tick(n => n + 1) : flushSync(() => tick(n => n + 1)));
  const R = {
    email: useRef(null),
    pw: useRef(null),
    remember: useRef(null),
    suName: useRef(null),
    suBrand: useRef(null),
    suEmail: useRef(null),
    suPhone: useRef(null),
    reset: useRef(null),
    suPw: useRef(null),
    suPw2: useRef(null),
    go: useRef(null),
    google: useRef(null),
    sub: useRef(null),
  };
  const gCtl = useRef(null);
  const showNames = () => (s.verifiedUser ? s.needsProfile : s.mode === "signup");
  const setErr = (input, errId, msg) => {
    s.errs[errId] = msg;
    if (input) s.inv[input] = String(!!msg);
  };
  const shake = () => {
    if (G)
      G.fromTo(".card form:not([hidden])", { x: -6 }, { x: 0, duration: 0.45, ease: "elastic.out(1,.35)" });
  };
  const remember = () => R.remember.current.checked;

  /* what was typed (never a password) stays on this device if the person leaves the app before finishing, and is
     put back when they return (shared/drafts.js); cleared once they're signed in */
  const FORM = "sign-in-form";
  const keepForm = () => {
    if (s.mounting || s.verifiedUser) return;
    const v = r => (R[r].current ? R[r].current.value : "");
    saveDraft(FORM, {
      role: s.role,
      mode: s.mode === "signup" ? "signup" : "signin",
      email: v("email"),
      name: v("suName"),
      brand: v("suBrand"),
      suEmail: v("suEmail"),
      phone: v("suPhone"),
    });
  };

  /* role: copy, colours, links; the chosen ring steps forward and the butter thread re-stitches */
  function setRole(r, animate) {
    s.role = r;
    document.body.dataset.role = r;
    const c = COPY[r];
    const sub = R.sub.current;
    if (G && animate && sub) {
      G.to(sub, {
        opacity: 0,
        y: 6,
        duration: 0.18,
        ease: "power2.in",
        onComplete: () => {
          s.sub = c.sub;
          draw();
          G.to(sub, { opacity: 1, y: 0, duration: 0.36, ease: "power3.out" });
        },
      });
      paint();
      const fwd = r === "creator" ? ["#gC", "#gCw"] : ["#gB"];
      const back = r === "creator" ? ["#gB"] : ["#gC", "#gCw"];
      G.fromTo(
        fwd,
        { scale: 0.97 },
        { scale: 1.03, duration: 0.5, ease: "back.out(2.2)", yoyo: true, repeat: 1, repeatDelay: 0.05 },
      );
      G.to(back, { scale: 0.99, duration: 0.4, ease: "power2.out", yoyo: true, repeat: 1 });
      stitch();
    } else {
      s.sub = c.sub;
      paint();
    }
  }

  function resetVerification() {
    if (s.verifiedUser) clearAuth();
    s.verifiedUser = null;
    s.verifiedBy = null;
    s.needsProfile = false;
  }
  function setMode(m, focus = true) {
    if (m === "signin" || (m === "reset" && s.verifiedUser)) resetVerification();
    s.mode = m;
    keepForm();
    Object.keys(s.inv).forEach(k => s.inv[k] === "true" && (s.inv[k] = "false"));
    Object.keys(s.errs).forEach(k => (s.errs[k] = ""));
    paint();
    if (focus)
      (m === "signin"
        ? R.email
        : m === "reset"
          ? R.reset
          : s.verifiedUser
            ? R.suPw
            : showNames()
              ? R.suName
              : R.suEmail
      ).current.focus();
  }
  const setBusy = (k, on, text) => {
    s.busy = on;
    s[k] = { on, text };
  };
  /* a repaint (role, mode, verified) puts the buttons' idle words back, as the plain-DOM paint() did */
  const paint = () => {
    if (s.goBusy) s.goBusy.text = null;
    if (!s.busy && s.suGoBusy) s.suGoBusy.text = null;
    draw();
  };

  /* ---------- sign in: email, password ---------- */
  async function signIn(e) {
    e.preventDefault();
    if (s.busy) return;
    const d = emailDestination(R.email.current.value);
    let bad = null;
    const flag = (input, id, msg) => {
      setErr(input, id, msg);
      if (msg && !bad) bad = R[input].current;
    };
    flag("email", "emailErr", d ? "" : badEmail(R.email.current.value));
    flag("pw", "pwErr", R.pw.current.value ? "" : "Enter your password.");
    if (bad) {
      draw();
      bad.focus();
      shake();
      return;
    }
    setBusy("goBusy", true, "Signing in…");
    draw();
    try {
      const user = await passwordSignIn(d, R.pw.current.value, remember());
      await afterSignIn(user);
    } catch (err) {
      s.errs.formErr =
        err instanceof ApiError && err.status === 401 && !err.code
          ? authMessage(new ApiError(401, "", "INVALID_CREDENTIALS"))
          : authMessage(err);
      R.pw.current.select();
      shake();
      setBusy("goBusy", false, COPY[s.role].btn);
      draw();
    }
  }

  /** The email typed to sign up already has an account: point them to sign-in. */
  function alreadyRegistered(email) {
    s.inv.suEmail = "true";
    s.errs.suEmailErr = (
      <>
        This email already has a Linkloom account.{" "}
        <button
          className="link"
          type="button"
          data-to-signin=""
          onClick={() => {
            setMode("signin");
            R.email.current.value = email.trim();
            R.pw.current.focus();
          }}
        >
          Sign in with your password
        </button>
        .
      </>
    );
  }
  /** Google (or a session already on this device) signed in a new account: it adds its details and a password. */
  function verified(user, by) {
    s.verifiedUser = user;
    s.verifiedBy = by;
    s.needsProfile = isNew(user);
    setErr("suEmail", "suEmailErr", "");
    if (s.mode !== "signup") s.mode = "signup";
    if (!R.suName.current.value && user.fullName) R.suName.current.value = String(user.fullName);
    paint();
    (!R.suName.current.value ? R.suName : R.suPw).current.focus();
  }

  /* ---------- sign up: name (+ brand name), email, password; or a Google account adding its details ---------- */
  async function signUp(e) {
    e.preventDefault();
    if (s.busy) return;
    s.errs.suErr = "";
    const brand = s.role === "brand";
    const viaGoogle = !!s.verifiedUser;
    const n = R.suName.current.value.trim(),
      b = R.suBrand.current.value.trim(),
      pw = R.suPw.current.value,
      pw2 = R.suPw2.current.value;
    const d = viaGoogle ? null : emailDestination(R.suEmail.current.value);
    let bad = null;
    const flag = (input, id, msg) => {
      setErr(input, id, msg);
      if (msg && !bad) bad = R[input].current;
    };
    flag("suName", "suNameErr", n.length < 2 ? "Enter your name." : "");
    if (brand) flag("suBrand", "suBrandErr", b.length < 2 ? "Enter your brand name." : "");
    if (!viaGoogle) flag("suEmail", "suEmailErr", d ? "" : badEmail(R.suEmail.current.value));
    const phoneTyped = viaGoogle ? "" : R.suPhone.current.value;
    const phone = mobileOf(phoneTyped);
    if (!viaGoogle)
      flag(
        "suPhone",
        "suPhoneErr",
        !phoneTyped.trim()
          ? "Enter your mobile number."
          : phone
            ? ""
            : "Enter a 10-digit mobile number, like 98765 43210.",
      );
    const miss = missing(pw);
    flag(
      "suPw",
      "suPwErr",
      !pw ? "Choose a password." : miss.length ? `Your password needs ${listText(miss)}.` : "",
    );
    flag(
      "suPw2",
      "suPw2Err",
      !pw2 ? "Type the password again to confirm it." : pw2 !== pw ? "The two passwords don't match." : "",
    );
    if (bad) {
      draw();
      bad.focus();
      shake();
      return;
    }
    setBusy("suGoBusy", true, "Creating your account…");
    draw();
    const details = {
      role: s.role,
      fullName: n,
      ...(brand ? { brandName: b } : { displayName: n }),
      password: pw,
    };
    try {
      /* Google: the account exists, so add its details and password. Email: create it in one call, no code. */
      const u = viaGoogle
        ? await completeSignup(details)
        : await registerAccount({ ...details, email: d.destination, phone }, remember());
      const r = (u && u.role) || s.role;
      if (r !== s.role) setRole(r, false);
      /* new creators fill in their profile next; new brands finish their brand profile */
      handoff(COPY[r].setup);
    } catch (err) {
      /* a field the server refused goes under that field */
      const x = err instanceof ApiError ? err : null;
      const pwMsg = x?.field("password") || x?.field("confirmPassword");
      const nameMsg = x?.field("fullName") || x?.field("displayName");
      const brandMsg = x?.field("brandName");
      const taken = !viaGoogle && isEmailTaken(err);
      const emailMsg = !viaGoogle && !taken ? x?.field("email") : null;
      const phoneMsg = !viaGoogle ? x?.field("phone") : null;
      if (taken) alreadyRegistered(d.destination);
      if (emailMsg) setErr("suEmail", "suEmailErr", emailMsg);
      if (phoneMsg) setErr("suPhone", "suPhoneErr", phoneMsg);
      if (pwMsg) setErr("suPw", "suPwErr", pwMsg);
      if (nameMsg) setErr("suName", "suNameErr", nameMsg);
      if (brandMsg) setErr("suBrand", "suBrandErr", brandMsg);
      if (!taken && !emailMsg && !phoneMsg && !pwMsg && !nameMsg && !brandMsg) {
        /* a field the form has no box for: name it, instead of the server's bare "Invalid input." */
        const d0 =
          x && x.details && typeof x.details === "object" && !Array.isArray(x.details) ? x.details : null;
        const k = d0 && Object.keys(d0).find(f => x.field(f));
        s.errs.suErr = k
          ? (FIELD_NAMES[k] ?? k)
            ? `${FIELD_NAMES[k] ?? k}: ${x.field(k)}`
            : x.field(k)
          : authMessage(err);
      }
      shake();
      setBusy("suGoBusy", false, COPY[s.role].create);
      draw();
    }
  }

  /* ---------- after sign-in: finish sign-up if needed, then open the right dashboard ---------- */
  async function afterSignIn(user) {
    if (isNew(user)) {
      s.mode = "signup";
      verified(user, "other");
      return;
    }
    open(user.role, user);
  }
  function open(r, user) {
    /* An account keeps the side it signed up on, whichever tab is selected here. */
    if (r !== s.role) setRole(r, false);
    /* signed up but the profile isn't filled in yet: straight to setup */
    handoff(user && user.needsOnboarding ? COPY[r].setup : COPY[r].dash);
  }
  /* hand-off: the rings slide together and lock, the chosen colour weaves up, then the dashboard opens */
  const handoff = href => {
    clearDraft(FORM);
    document.getElementById("curtainT").textContent = COPY[s.role].hello + "…";
    if (!G) {
      location.href = href;
      return;
    }
    R.go.current.setAttribute("aria-busy", "true");
    G.killTweensOf(["#gC", "#gCw", "#gB"]);
    G.timeline({ onComplete: () => (location.href = href) })
      .to(["#gC", "#gCw"], { x: 26, duration: 0.45, ease: "power3.inOut" }, 0)
      .to("#gB", { x: -26, duration: 0.45, ease: "power3.inOut" }, 0)
      .to(["#gC", "#gCw", "#gB"], { opacity: 1, duration: 0.2 }, 0)
      .to("#curtain", { clipPath: "inset(0% 0 0 0)", duration: 0.6, ease: "power3.inOut" }, 0.32)
      .to("#curtainT", { opacity: 1, y: 0, duration: 0.3, ease: "power2.out" }, 0.7)
      .to({}, { duration: 0.25 });
  };

  /* ---------- once: the first paint, the motion, Google, and a session that's already here ---------- */
  useLayoutEffect(() => {
    s.mounting = true;
    queueMicrotask(() => (s.mounting = false));
    setRole(s.role, false);
    /* back after leaving the app: the form as it was left */
    const kept = !q.get("out") && !q.get("forgot") ? loadDraft(FORM) : null;
    if (kept && typeof kept === "object") {
      const put = (r, v) => {
        if (v && R[r].current && !R[r].current.value) R[r].current.value = String(v);
      };
      if (!q.get("role") && (kept.role === "brand" || kept.role === "creator") && kept.role !== s.role)
        setRole(kept.role, false);
      put("email", kept.email);
      put("suName", kept.name);
      put("suBrand", kept.brand);
      put("suEmail", kept.suEmail);
      put("suPhone", kept.phone);
      if (kept.mode === "signup" && s.mode === "signin") s.mode = "signup";
      draw();
    }
    onLeave(keepForm);
    /* idle: the rings breathe a little, never more than a few pixels */
    if (G) {
      G.from("#rings", { opacity: 0, scale: 0.94, duration: 1.1, ease: "power3.out" });
      G.from(["#gC", "#gCw"], { x: -60, duration: 1.3, ease: "power3.out" });
      G.from("#gB", { x: 60, duration: 1.3, ease: "power3.out" });
      G.from([".eyebrow", ".h1", ".sub"], {
        y: 18,
        opacity: 0,
        duration: 0.8,
        stagger: 0.08,
        ease: "power3.out",
        delay: 0.2,
      });
      G.from(".card > *", {
        y: 12,
        opacity: 0,
        duration: 0.6,
        stagger: 0.04,
        ease: "power3.out",
        delay: 0.25,
      });
      G.to(["#gC", "#gCw"], { x: -5, duration: 3.6, ease: "sine.inOut", yoyo: true, repeat: -1, delay: 1.4 });
      G.to("#gB", { x: 5, duration: 3.6, ease: "sine.inOut", yoyo: true, repeat: -1, delay: 1.4 });
      setTimeout(stitch, 900);
    }
    /* Google: Google's own button sits invisibly over the designed one */
    const onGoogleToken = async token => {
      if (s.gState === "busy") return;
      s.errs.googleErr = "";
      s.gState = "busy";
      gCtl.current?.pause(true);
      draw();
      try {
        const user = await googleSignIn(token, s.role, remember());
        /* an existing account goes straight to its dashboard: the button stays busy until the page changes */
        if (isNew(user)) {
          s.gState = "ready";
          gCtl.current?.pause(false);
        }
        await afterSignIn(user);
        draw();
      } catch (err) {
        s.gState = "ready";
        gCtl.current?.pause(false);
        s.errs.googleErr = authMessage(err);
        draw();
      }
    };
    gCtl.current = attachGoogle(
      R.google.current,
      onGoogleToken,
      (state, msg) => {
        /* phones: the tab is leaving for Google's sign-in page; Back from there shows the page as it was left */
        if (state === "busy-redirect") {
          s.gState = "busy";
          draw();
          addEventListener("pageshow", () => ((s.gState = "ready"), draw()), { once: true });
          return;
        }
        if (s.gState === "busy") return;
        s.gState = state;
        s.gMsg = state === "failed" ? msg || "" : "";
        if (s.gHint && s.errs.googleErr === s.gHint) s.errs.googleErr = "";
        s.gHint = "";
        draw();
      },
      () => ({ role: s.role, remember: remember() }),
    );
    /* phones: back from Google's sign-in page with the token (or why not) */
    const back = takeGoogleReturn();
    if (back) {
      if (back.extra.role === "brand" || back.extra.role === "creator") s.role = back.extra.role;
      if (typeof back.extra.remember === "boolean" && R.remember.current)
        R.remember.current.checked = back.extra.remember;
      if (back.token) {
        onGoogleToken(back.token);
        return;
      }
      if (back.error) {
        s.errs.googleErr = back.error;
        draw();
      }
    }
    /* Already signed in on this device: go straight to the dashboard, or finish signing up. */
    /* (Not when they came to change their password: that starts with a fresh code.) */
    if (isSignedIn() && !q.get("out") && !q.get("forgot")) {
      fetchMe()
        .then(u => (isNew(u) ? ((s.mode = "signup"), verified(u, "other")) : open(u.role, u)))
        .catch(() => clearAuth());
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* typing clears that field's error, and the form's */
  const typed = (input, errId) => () => {
    if (errId) setErr(input, errId, "");
    s.errs.formErr = "";
    s.errs.suErr = "";
    keepForm();
  };
  const eye = k => (
    <button
      className="eye"
      type="button"
      data-eye=""
      aria-label={s.eyes[k] ? "Hide password" : "Show password"}
      aria-pressed={String(!!s.eyes[k])}
      onClick={() => {
        s.eyes[k] = !s.eyes[k];
        draw();
      }}
    >
      <EyeIcon />
    </button>
  );
  const err = id => s.errs[id] || "";
  const signin = s.mode === "signin";
  const names = showNames();
  const brand = s.role === "brand";
  const reset = s.mode === "reset";
  const locked = !!s.verifiedUser && !s.needsProfile;
  const flash = q.get("out")
    ? "You are signed out. Sign in again whenever you are ready."
    : q.get("suspended")
      ? "Your account is suspended, so you can't sign in or use Linkloom right now. If you think this is a mistake, write to support@linkloom.in."
      : q.get("expired")
        ? "Your session expired, so we signed you out to keep your account safe. Sign in again to continue."
        : "";
  const lede = document.querySelector(".lede");

  return (
    <>
      {lede
        ? createPortal(
            <>
              <p className="eyebrow" id="eyebrow">
                {COPY[s.role].eyebrow}
              </p>
              <h1 className="h1" id="h1">
                Two threads. <em>One loom.</em>
              </h1>
              <p className="sub" id="sub" aria-live="polite" ref={R.sub}>
                {s.sub}
              </p>
            </>,
            lede,
          )
        : null}
      <a className="back" href="/">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19 12H5M11 6l-6 6 6 6" />
        </svg>
        Back to linkloom
      </a>
      <h2 className="t-h2" id="formH">
        {signin
          ? "Sign in"
          : reset
            ? "Forgot your password?"
            : names
              ? brand
                ? "Create your brand account"
                : "Create your creator account"
              : "Create your account"}
      </h2>
      <p className="help" id="formHelp">
        {signin
          ? "Welcome back. Use the email and password you signed up with."
          : reset
            ? "Our team resets passwords by hand for now. Email us from the address you signed up with and we'll help you get back in."
            : s.verifiedBy === "other"
              ? "Almost there. Add your details and choose a password."
              : "Add your details and choose a password. You'll sign in with your email and password from now on."}
      </p>
      <p className="flash" id="flash" role="status" hidden={!flash}>
        {flash}
      </p>

      <div
        className="seg"
        role="radiogroup"
        aria-label={signin ? "I am signing in as" : "I am signing up as"}
      >
        <span className="seg-glide" aria-hidden="true"></span>
        {[
          ["creator", "I'm a creator"],
          ["brand", "I'm a brand"],
        ].map(([r, t]) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={String(s.role === r)}
            data-role={r}
            disabled={locked}
            onClick={e => !e.currentTarget.disabled && setRole(r, true)}
            onKeyDown={e => {
              if (
                e.currentTarget.disabled ||
                !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
              )
                return;
              e.preventDefault();
              const n = s.role === "creator" ? "brand" : "creator";
              setRole(n, true);
              document.querySelector(`.seg button[data-role="${n}"]`).focus();
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {/* sign in: email, password */}
      <form id="form" noValidate hidden={!signin} onSubmit={signIn}>
        <div className="field">
          <label htmlFor="email">Email</label>
          <div className="in">
            <input
              id="email"
              name="username"
              type="email"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              spellCheck="false"
              placeholder="you@example.com"
              aria-describedby="emailErr"
              aria-invalid={s.inv.email}
              ref={R.email}
              onInput={() => (typed("email", "emailErr")(), draw())}
            />
          </div>
          <p className="err" id="emailErr">
            {err("emailErr")}
          </p>
        </div>
        <div className="field">
          <label htmlFor="pw">Password</label>
          <div className="in">
            <input
              className="has-eye"
              id="pw"
              name="password"
              type={s.eyes.pw ? "text" : "password"}
              autoComplete="current-password"
              aria-describedby="pwErr"
              aria-invalid={s.inv.pw}
              ref={R.pw}
              onInput={() => (typed("pw", "pwErr")(), draw())}
            />
            {eye("pw")}
          </div>
          <p className="err" id="pwErr">
            {err("pwErr")}
          </p>
        </div>
        <div className="row">
          <label className="check">
            <input
              type="checkbox"
              id="remember"
              defaultChecked
              ref={R.remember}
              onInput={() => (typed()(), draw())}
            />{" "}
            Keep me signed in on this device
          </label>
          <button className="link" type="button" id="forgot" onClick={() => setMode("reset")}>
            Forgot password?
          </button>
        </div>
        <p className="err form-err" id="formErr" aria-live="assertive">
          {err("formErr")}
        </p>
        <button
          className="lq"
          type="submit"
          id="go"
          ref={R.go}
          disabled={!!(s.goBusy && s.goBusy.on)}
          aria-busy={s.goBusy ? String(s.goBusy.on) : undefined}
        >
          <span id="goL">{(s.goBusy && s.goBusy.text) || COPY[s.role].btn}</span>
          <Arrow />
        </button>
      </form>

      {/* forgot password: no emailed code (the email service is down), so our team resets it by hand */}
      <div className="reset" id="resetBox" hidden={!reset}>
        <a
          className="lq"
          ref={R.reset}
          href={`mailto:support@linkloom.in?subject=${encodeURIComponent("Reset my password")}&body=${encodeURIComponent(
            `Please reset the password of my Linkloom ${s.role} account.

Sign-in email: `,
          )}`}
        >
          <span>Email support@linkloom.in</span>
          <Arrow />
        </a>
        <p className="help">
          If your Google account uses the same email, Continue with Google signs you in straight away.
        </p>
      </div>

      {/* sign up: name (+ brand name), email, password, confirm; a new Google account adds its name and password */}
      <form id="signupForm" noValidate hidden={signin || reset} onSubmit={signUp}>
        <div className="field" data-names="" hidden={!names}>
          <label htmlFor="suName">Your name</label>
          <div className="in">
            <input
              id="suName"
              name="name"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              aria-describedby="suNameErr"
              aria-invalid={s.inv.suName}
              ref={R.suName}
              onInput={() => (typed("suName", "suNameErr")(), draw())}
            />
          </div>
          <p className="err" id="suNameErr">
            {err("suNameErr")}
          </p>
        </div>
        <div className="field" data-names="" data-brand-only="" hidden={!names || !brand}>
          <label htmlFor="suBrand">Brand name</label>
          <div className="in">
            <input
              id="suBrand"
              name="organization"
              type="text"
              autoComplete="organization"
              placeholder="Your brand"
              aria-describedby="suBrandErr"
              aria-invalid={s.inv.suBrand}
              ref={R.suBrand}
              onInput={() => (typed("suBrand", "suBrandErr")(), draw())}
            />
          </div>
          <p className="err" id="suBrandErr">
            {err("suBrandErr")}
          </p>
        </div>
        <div className="field" id="suEmailField" hidden={s.verifiedBy === "other"}>
          <label htmlFor="suEmail">Email</label>
          <div className="in">
            <input
              id="suEmail"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck="false"
              placeholder="you@example.com"
              aria-describedby="suEmailErr"
              aria-invalid={s.inv.suEmail}
              ref={R.suEmail}
              onInput={() => (typed("suEmail", "suEmailErr")(), draw())}
            />
          </div>
          <p className="err" id="suEmailErr">
            {err("suEmailErr")}
          </p>
        </div>
        <div className="field" id="suPhoneField" hidden={s.verifiedBy === "other"}>
          <label htmlFor="suPhone">Mobile number</label>
          <div className="in">
            <input
              id="suPhone"
              name="tel"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={16}
              placeholder="10-digit mobile number"
              aria-describedby="suPhoneErr"
              aria-invalid={s.inv.suPhone}
              ref={R.suPhone}
              onInput={() => (typed("suPhone", "suPhoneErr")(), draw())}
            />
          </div>
          <p className="err" id="suPhoneErr">
            {err("suPhoneErr")}
          </p>
        </div>
        <div className="field" data-new-only="">
          <label htmlFor="suPw">Password</label>
          <div className="in">
            <input
              className="has-eye"
              id="suPw"
              name="new-password"
              type={s.eyes.suPw ? "text" : "password"}
              autoComplete="new-password"
              aria-describedby="suPwErr suRules"
              aria-invalid={s.inv.suPw}
              ref={R.suPw}
              onInput={e => {
                typed("suPw", "suPwErr")();
                s.pw = e.currentTarget.value;
                draw();
              }}
            />
            {eye("suPw")}
          </div>
          <p className="err" id="suPwErr">
            {err("suPwErr")}
          </p>
          <ul className="rules" id="suRules" aria-label="Your password needs">
            {RULES.map(([k, , ok, label]) => (
              <li key={k} data-rule={k} className={ok(s.pw) ? "is-met" : undefined}>
                {label}
              </li>
            ))}
          </ul>
        </div>
        <div className="field" data-new-only="">
          <label htmlFor="suPw2">Confirm password</label>
          <div className="in">
            <input
              className="has-eye"
              id="suPw2"
              name="confirm-password"
              type={s.eyes.suPw2 ? "text" : "password"}
              autoComplete="new-password"
              aria-describedby="suPw2Err"
              aria-invalid={s.inv.suPw2}
              ref={R.suPw2}
              onInput={() => (typed("suPw2", "suPw2Err")(), draw())}
            />
            {eye("suPw2")}
          </div>
          <p className="err" id="suPw2Err" aria-live="polite">
            {err("suPw2Err")}
          </p>
        </div>
        <p className="err form-err" id="suErr" aria-live="assertive">
          {err("suErr")}
        </p>
        <button
          className="lq"
          type="submit"
          id="suGo"
          data-new-only=""
          disabled={!!(s.suGoBusy && s.suGoBusy.on)}
          aria-busy={s.suGoBusy ? String(s.suGoBusy.on) : undefined}
        >
          <span id="suGoL">{(s.suGoBusy && s.suGoBusy.text) || COPY[s.role].create}</span>
          <Arrow />
        </button>
      </form>
      <div id="google" hidden={!!s.verifiedUser}>
        <p className="or">or</p>
        <button
          className={"alt g-btn" + (s.gState === "ready" ? "" : " is-" + s.gState)}
          type="button"
          id="googleBtn"
          ref={R.google}
          aria-busy={s.gState === "loading" || s.gState === "busy" ? "true" : undefined}
          aria-describedby="googleErr"
          onClick={() => {
            /* Google's own button takes the click once it's there; this runs only before that, or after a failure */
            if (s.gState === "failed") gCtl.current?.retry();
            else if (s.gState === "loading") {
              s.gHint = "Google is still loading. It'll be ready in a moment.";
              s.errs.googleErr = s.gHint;
              draw();
            }
          }}
        >
          <span
            className="g-spin"
            aria-hidden="true"
            hidden={s.gState !== "loading" && s.gState !== "busy"}
          ></span>
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            display={s.gState === "loading" || s.gState === "busy" ? "none" : undefined}
          >
            <path
              fill="#4285F4"
              d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"
            />
            <path
              fill="#34A853"
              d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"
            />
            <path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2z" />
            <path
              fill="#EA4335"
              d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8A10 10 0 0 0 3.1 7.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z"
            />
          </svg>
          <span className="g-l">
            {s.gState === "busy"
              ? "Signing you in…"
              : s.gState === "loading"
                ? "Loading Google…"
                : s.gState === "failed"
                  ? OUTSIDE_LABEL || "Try Google again"
                  : "Continue with Google"}
          </span>
        </button>
        <p className="err" id="googleErr" aria-live="assertive">
          {err("googleErr") || (s.gState === "failed" ? s.gMsg : "")}
        </p>
      </div>
      <div className="join" id="join" hidden={!signin}>
        <p>New to Linkloom?</p>
        <button className="alt" type="button" id="toSignup" onClick={() => setMode("signup")}>
          Sign up
        </button>
      </div>
      <p className="join" id="haveAcc" hidden={signin}>
        {reset ? "Remembered it?" : "Already have an account?"}{" "}
        <button className="link" type="button" id="toSignin" onClick={() => setMode("signin")}>
          Sign in
        </button>
      </p>
      <p className="fine">
        Sign in with your email and password, or with Google.
        <br />
        <span className="pill">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" />
          </svg>
          Money stays in escrow until work is approved
        </span>
      </p>
    </>
  );
}

const card = document.querySelector(".card");
flushSync(() => createRoot(card).render(<SignIn />));
