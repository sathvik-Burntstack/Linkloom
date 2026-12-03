/* "Delete account", on both profile pages. There is no delete endpoint yet and everything runs by hand for now, so
   the sheet sends a request to our team: an "Account" support ticket (POST /v1/support/tickets/). The team checks that
   no deal is still running or holding money in escrow, emails the person to confirm, then deletes the account.
   TODO(backend): DELETE /v1/auth/me/ (see the backend changes doc); then this sheet can delete straight away.
   Without the support API (SUPPORT_OFF) it falls back to an email; the sample build only shows the request as sent.

   openDeleteAccount({ role, email, live }) opens the sheet; deletionAsked() is the request already sent from this
   device ({ id, at } or null), so the page can show "Deletion requested" instead of the button. */
import { useRef, useState } from "react";
import { Icon, Lq, openReactSheet } from "./view";
import "./delete-account.css";

const KEY = "ll-delete-asked";
export function deletionAsked() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    return v && v.at ? v : null;
  } catch {
    return null;
  }
}
const remember = id => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ id: id || "", at: new Date().toISOString() }));
  } catch {
    /* storage blocked: the request is still sent */
  }
};
export const requestHref = id => (id && id !== "mail" && id !== "sample" ? `#support-${id}` : "#support");

const WHAT = {
  creator: "your profile, media kit, bids and messages",
  brand: "your brand profile, collabs, saved lists and messages",
};

function DeleteSheet({ role, email, live, close, done }) {
  const [why, setWhy] = useState("");
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState("");
  const box = useRef(null);
  const who = email || "your sign-in email";
  const body =
    `Please delete my Linkloom ${role} account${email ? ` (${email})` : ""}.` +
    (why.trim() ? `\n\nWhy I'm leaving: ${why.trim()}` : "");
  const mail = `mailto:support@linkloom.in?subject=${encodeURIComponent("Delete my account")}&body=${encodeURIComponent(body)}`;

  const send = async () => {
    if (!ok) {
      setErr("Tick the box to confirm you want your account deleted.");
      box.current && box.current.focus();
      return;
    }
    if (live && !navigator.onLine) return setErr("You are offline. Try again when you are back online.");
    setErr("");
    setBusy(true);
    try {
      if (!live) {
        remember("sample");
        setSent("sample");
      } else {
        const { support, SUPPORT_OFF, supportError } = await import("../support/api");
        try {
          const t = await support.create({
            topic: "account",
            subject: "Delete my account",
            message: body,
            files: [],
          });
          remember(t.id);
          setSent(t.id || "sent");
        } catch (e) {
          if (e && e.code === SUPPORT_OFF) {
            remember("mail");
            setSent("mail");
          } else setErr(supportError(e, x => (x && x.message) || "That didn't go through. Try again."));
        }
      }
    } finally {
      setBusy(false);
    }
  };

  if (sent)
    return (
      <div className="dacc">
        <span className="pill pill-warn dacc-pill">
          <Icon n="clock" />
          Deletion requested
        </span>
        <p className="dacc-ok">
          <Icon n="check" />
          <span>
            {sent === "mail"
              ? `Email us to finish the request. Our team replies to ${who} before deleting anything.`
              : `We've got your request. Our team will email ${who} to confirm before your account is deleted, usually within a working day.`}{" "}
            Until then you can keep using Linkloom as usual.
          </span>
        </p>
        <div className="row wrap">
          {sent === "mail" ? (
            <Lq as="a" className="lq-p" href={mail}>
              Email support
            </Lq>
          ) : sent !== "sample" ? (
            <Lq as="a" className="lq-p" href={requestHref(sent)} onClick={() => close(true)}>
              Open the request
            </Lq>
          ) : null}
          <Lq
            className="lq-s"
            data-no=""
            onClick={() => {
              close();
              done && done();
            }}
          >
            Done
          </Lq>
        </div>
      </div>
    );

  return (
    <div className="dacc">
      <p>
        This deletes {WHAT[role] || WHAT.creator} from Linkloom. <b>It can't be undone.</b>
      </p>
      <ul className="dacc-list">
        <li>
          Deals that are still running, or money held in escrow, are settled first. Our team checks this.
        </li>
        <li>
          We email <b>{who}</b> to confirm before anything is deleted.
        </li>
        <li>Payment records and invoices are kept where the law requires it.</li>
      </ul>
      <div className="field">
        <label htmlFor="dacc-why">
          Why are you leaving? <span className="muted">(optional)</span>
        </label>
        <textarea
          id="dacc-why"
          rows={3}
          maxLength={500}
          value={why}
          onChange={e => setWhy(e.target.value)}
          placeholder="It helps us make Linkloom better."
        />
      </div>
      <label className="dacc-check">
        <input
          type="checkbox"
          ref={box}
          checked={ok}
          aria-describedby="dacc-err"
          onChange={e => {
            setOk(e.target.checked);
            if (e.target.checked) setErr("");
          }}
        />
        <span>I understand my account will be deleted and this can't be undone.</span>
      </label>
      <p className="err" id="dacc-err" role="alert">
        {err}
      </p>
      <div className="row wrap">
        <Lq
          className="lq-p lq-danger"
          data-delete=""
          disabled={busy}
          aria-busy={busy ? "true" : undefined}
          onClick={send}
        >
          {busy ? (
            "Sending…"
          ) : (
            <>
              <Icon n="trash" />
              Delete my account
            </>
          )}
        </Lq>
        <Lq className="lq-s" data-no="" onClick={() => close()}>
          Keep my account
        </Lq>
      </div>
    </div>
  );
}

/** Opens the "Delete your account?" sheet. `done` runs when it closes after a request was sent. */
export function openDeleteAccount({ role, email, live, done }) {
  openReactSheet({
    title: "Delete your account?",
    render: close => <DeleteSheet role={role} email={email} live={live} close={close} done={done} />,
  });
}
