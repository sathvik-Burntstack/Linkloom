/* Profile photos that open full screen, the way WhatsApp does it: tap the photo and the whole picture opens over a
   dark backdrop, with the person's name at the top and a Close button. Esc, Close or a tap on the backdrop closes it,
   and focus goes back to the photo that opened it.

   <PhotoFrame className="profile-photo" src={url} name="Ananya" sub="@ananya">{initials}</PhotoFrame>
   draws the avatar. With a photo it is a button that opens the viewer (with a small expand badge); without one, or when
   the image fails to load, it is a plain box showing the initials. openPhoto({ src, name, sub }) opens the viewer
   directly. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "./photo-viewer.css";

let root = null,
  host = null,
  open = false,
  lastFocus = null;

function draw(node) {
  if (!host) {
    host = document.createElement("div");
    host.className = "phv-host";
    document.body.appendChild(host);
    root = createRoot(host);
  }
  flushSync(() => root.render(node));
}

export function closePhoto() {
  if (!root || !open) return;
  open = false;
  draw(null);
  document.documentElement.classList.remove("phv-lock");
  const f = lastFocus;
  lastFocus = null;
  if (f && document.contains(f)) f.focus({ preventScroll: true });
}

export function openPhoto({ src, name = "", sub = "" }) {
  if (!src) return;
  if (!open) lastFocus = document.activeElement;
  open = true;
  document.documentElement.classList.add("phv-lock");
  draw(<Viewer key={Date.now()} src={src} name={name} sub={sub} />);
}

const X = () => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
  </svg>
);
const Expand = () => (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Viewer({ src, name, sub }) {
  const box = useRef(null),
    close = useRef(null);
  const [on, setOn] = useState(false);
  const [bad, setBad] = useState(false);
  useLayoutEffect(() => {
    close.current.focus({ preventScroll: true });
    requestAnimationFrame(() => setOn(true));
  }, []);
  useEffect(() => {
    const key = e => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closePhoto();
      } else if (e.key === "Tab") {
        /* the viewer has one control: keep focus on it */
        e.preventDefault();
        close.current.focus();
      }
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, []);
  return (
    <div
      className={`phv${on ? " on" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={name ? `${name}'s photo` : "Photo"}
      ref={box}
      onClick={e => {
        if (e.target === box.current || e.target.classList.contains("phv-stage")) closePhoto();
      }}
    >
      <div className="phv-bar">
        <div className="phv-who">
          <span className="phv-av" aria-hidden="true">
            <img src={src} alt="" />
          </span>
          <span className="phv-t">
            <b>{name || "Photo"}</b>
            {sub ? <span>{sub}</span> : null}
          </span>
        </div>
        <button type="button" className="phv-close" ref={close} onClick={closePhoto}>
          <X />
          Close
        </button>
      </div>
      <div className="phv-stage">
        {bad ? (
          <p className="phv-bad">This photo couldn't be loaded. Check your connection and try again.</p>
        ) : (
          <img
            className="phv-img"
            src={src}
            alt={name ? `${name}'s profile photo` : "Profile photo"}
            onError={() => setBad(true)}
          />
        )}
      </div>
    </div>
  );
}

/** A profile photo in the app's photo shape (a soft squircle, see photo-viewer.css) that opens the full photo when it
    has one; the initials (children) in the same shape otherwise. `className` sizes it. */
export function PhotoFrame({ src, name = "", sub = "", className = "", children }) {
  const [bad, setBad] = useState("");
  if (!src || bad === src)
    return (
      <div className={`${className} phv-frame`} aria-hidden="true">
        <span className="phv-shape">{children}</span>
      </div>
    );
  return (
    <button
      type="button"
      className={`${className} phv-frame phv-open`}
      aria-label={name ? `View ${name}'s photo` : "View photo"}
      onClick={() => openPhoto({ src, name, sub })}
    >
      <span className="phv-shape">
        <img className="phv-thumb" src={src} alt="" decoding="async" onError={() => setBad(src)} />
      </span>
      <span className="phv-badge" aria-hidden="true">
        <Expand />
      </span>
    </button>
  );
}

/* a route change closes the viewer, so going back never leaves it over another screen */
if (typeof window !== "undefined") window.addEventListener("hashchange", () => open && closePhoto());
