/* Photos of creators and brands (avatars, logos, the full-screen viewer, chat pictures, work thumbnails) can't be
   saved or opened in a new tab the usual ways (product decision, 2026-12-03): no right-click / long-press menu on an
   image, no dragging it out, no iOS "Save image" sheet. A deterrent, not protection: screenshots and the browser's
   developer tools still work, and the image links themselves are public until the backend serves them signed.
   Imported by both dashboards. Text boxes keep their normal menu (copy, paste). */
import "./protect-images.css";

const isImage = t =>
  !!t &&
  t instanceof Element &&
  (t.tagName === "IMG" ||
    t.tagName === "PICTURE" ||
    (t.tagName === "image" && t.closest("svg")) ||
    /* an element showing a photo as its background (a cover, a thumbnail) */
    (t.closest && t.closest("[data-photo], .av-ph, .phv, .phv-frame")));

if (typeof document !== "undefined") {
  document.addEventListener(
    "contextmenu",
    e => {
      if (isImage(e.target)) e.preventDefault();
    },
    true,
  );
  document.addEventListener(
    "dragstart",
    e => {
      if (isImage(e.target)) e.preventDefault();
    },
    true,
  );
}
