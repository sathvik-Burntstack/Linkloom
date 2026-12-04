/* useFormDraft(root, key): what's typed in a form stays on this device as a draft (shared/drafts.js) until the form
   is sent, also when the person leaves the app (2026-12-04).
   It works on the form's fields themselves, by id: text boxes, text areas, selects and checkboxes inside `root`
   (a ref), and which option is picked in a radio group (by name); never passwords, files or hidden fields. It saves shortly after each change and when the app is hidden;
   on opening, the saved values are put back the way typing would (so React's own state sees them too).
   Returns { done }: call done() once the form is sent, so the draft is dropped and not saved again.
   `key` null or "" = no draft. `onRestore()` runs if a draft was put back. */
import { useEffect, useRef } from "react";
import { clearDraft, loadDraft, onLeave, saveDraft } from "../drafts";

const SKIP = /^(password|file|hidden|submit|button|reset|image|radio)$/i;

function fields(root) {
  return [...root.querySelectorAll("input[id], textarea[id], select[id]")].filter(
    e => !(e.tagName === "INPUT" && SKIP.test(e.type)) && !e.disabled,
  );
}
/* radio groups (star ratings, report reasons) by name: "@name" -> the picked value */
const radios = root => [...root.querySelectorAll("input[type=radio][name]")].filter(e => !e.disabled);
function snapshot(root) {
  const o = {};
  for (const e of fields(root)) o[e.id] = e.type === "checkbox" ? !!e.checked : e.value;
  for (const r of radios(root)) if (r.checked) o["@" + r.name] = r.value;
  return o;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* sets a value the way typing does, so a React-controlled field's onChange/onInput runs */
function put(e, v) {
  if (e.type === "checkbox") {
    if (!!e.checked !== !!v) e.click();
    return;
  }
  if (typeof v !== "string" || e.value === v) return;
  const proto =
    e.tagName === "TEXTAREA"
      ? HTMLTextAreaElement.prototype
      : e.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const set = Object.getOwnPropertyDescriptor(proto, "value").set;
  set.call(e, v);
  e.dispatchEvent(new Event("input", { bubbles: true }));
  e.dispatchEvent(new Event("change", { bubbles: true }));
}

export function useFormDraft(root, key, onRestore) {
  const st = useRef({ off: false, key });
  st.current.key = key;
  useEffect(() => {
    const el = root.current;
    if (!key || !el) return;
    st.current.off = false;
    let base = null,
      last = null,
      t = 0;
    /* `last` is read on every change: when a sheet closes its fields are already gone by the time we're told */
    const persist = () => {
      if (st.current.off || !last) return;
      if (base && same(last, base)) clearDraft(key);
      else saveDraft(key, last);
    };
    const keep = () => {
      if (el.isConnected) last = snapshot(el);
      persist();
    };
    const soon = () => {
      st.current.off = false; // typing again after a send (a second reply) starts a new draft
      if (el.isConnected) last = snapshot(el);
      clearTimeout(t);
      t = setTimeout(persist, 300);
    };
    /* after the form has drawn: note what it opened with, then put the draft back */
    const start = setTimeout(() => {
      if (!el.isConnected) return;
      base = snapshot(el);
      const d = loadDraft(key);
      if (d && typeof d === "object" && !same(d, base)) {
        const byId = new Map(fields(el).map(e => [e.id, e]));
        Object.entries(d).forEach(([id, v]) => {
          if (id.startsWith("@")) {
            const r = radios(el).find(x => x.name === id.slice(1) && x.value === v);
            if (r && !r.checked) r.click();
          } else if (byId.has(id)) put(byId.get(id), v);
        });
        onRestore && onRestore();
      }
    }, 0);
    el.addEventListener("input", soon, true);
    el.addEventListener("change", soon, true);
    const stopLeave = onLeave(keep);
    return () => {
      clearTimeout(start);
      clearTimeout(t);
      el.removeEventListener("input", soon, true);
      el.removeEventListener("change", soon, true);
      stopLeave();
      persist();
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    done() {
      st.current.off = true;
      if (st.current.key) clearDraft(st.current.key);
    },
  };
}
