/* Brand side · LLD.payEscrow(campaignId), the pay-into-escrow sheet, and previewDelivery(delivery). Builder C.
   Other screens open the pay sheet (the brief page after a hire, Home, a deal). Sample mode pays with a saved method after a
   short wait; live mode is manual for now (no payment gateway): the brand asks to pay, our team collects the money by
   bank transfer or UPI and marks the deal In escrow.
   React sheets (see src/shared/react/view.jsx). */
import { useEffect, useRef, useState } from "react";
import { Icon, Lq, openReactSheet } from "@/shared/react/view";
import { clearDraft, loadDraft, saveDraft } from "@/shared/drafts";
import { CrChip } from "./kit";
import { here } from "@/shared/addr";
import { PAY_BY_QR, PAY_QR, utrError } from "@/shared/payments/manual";

const L = window.LLD;
const S = () => window.LLD_DATA;
const K = () => L.bk;
const HELD = ["funded", "in_progress", "submitted", "revision", "approved"];
const paidAlready = c => c.stage === "released" || c.stage === "refunded" || HELD.includes(c.stage);
const thread = c =>
  S().threads.find(t => t.id === c.thread) || S().threads.find(t => t.campaign === c.id) || null;
const MIC = { upi: "send", nb: "home", card: "wallet" };

const Rules = ({ f }) => (
  <ul className="jl-conseq pe-rules">
    <li>Linkloom holds the money. {f} sees it is paid and starts.</li>
    <li>{f} is paid only after you approve the work and our team confirms you're happy with it.</li>
    <li>Refunded in full if {f} cannot deliver.</li>
  </ul>
);

/* ---------- the sample pay sheet: pick a saved method, pay, then the receipt ---------- */
function PaySheet({ cid, close }) {
  const c = S().campaigns.find(x => x.id === cid);
  const k = K().cr(c.creator),
    f = K().first(k),
    u = K().ui("pay"),
    methods = S().payMethods || [];
  const [sel, setSel] = useState(methods.some(m => m.id === u.method) ? u.method : (methods[0] || {}).id);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const box = useRef(null);
  useEffect(() => {
    if (!done) return;
    const first = box.current.querySelector("[data-go-close],[data-done]");
    first && first.focus({ preventScroll: true });
    K().mo("lock", box.current.querySelector("[data-amt]"));
  }, [done]);
  const pay = () => {
    const m = methods.find(x => x.id === sel);
    if (!m) return setErr("Choose how you want to pay.");
    if (!navigator.onLine)
      return setErr("You are offline. Nothing was charged. Try again when you are back online.");
    const cur = S().campaigns.find(x => x.id === cid);
    if (!cur || cur.stage !== "accepted") return setErr("This deal changed. Close this and check it again.");
    setErr("");
    setBusy(true);
    setTimeout(
      () => {
        const at = K().nowISO(),
          inv = K().nextInvoice(),
          tid = "t" + Date.now().toString(36),
          pid = "p" + Date.now().toString(36);
        const method =
          m.id === "upi"
            ? `UPI ${m.detail}`
            : m.id === "card"
              ? `Card ${m.detail.replace(/\s+/g, "")}`
              : `${m.label} · ${m.detail}`;
        L.store.set(st => {
          const x = st.campaigns.find(y => y.id === cid);
          st.payments.unshift({
            id: pid,
            date: K().todayISO(),
            kind: "escrow",
            campaign: x.id,
            creator: x.creator,
            amount: x.price,
            status: "held",
            method,
            invoice: inv,
          });
          x.stage = "funded";
          x.funded = at;
          (x.log = x.log || []).push([at, "funded"]);
          if (!x.thread) {
            st.threads.unshift({
              id: tid,
              campaign: x.id,
              creator: x.creator,
              unread: 0,
              messages: [
                {
                  from: "system",
                  kind: "escrow",
                  text: `You paid ${L.inr(x.price)} into escrow. Chat is open.`,
                  at,
                },
              ],
            });
            x.thread = tid;
          }
        }, "escrow-paid");
        K().notify(
          "payment",
          `${L.inr(c.price)} paid into escrow for ${c.title}. Chat with ${k.name} is open.`,
          "#campaign-" + c.id,
        );
        setDone({
          method,
          inv,
          at,
          here: here() === "#campaign-" + c.id,
          t: thread(S().campaigns.find(y => y.id === cid)),
        });
      },
      L.RM ? 0 : 650,
    );
  };
  if (done)
    return (
      <div className="pe pe-done" ref={box}>
        <div className="pe-slip">
          <span className="pill pill-escrow">
            <Icon n="lock" />
            In escrow
          </span>
          <p className="pe-lab">Held by Linkloom</p>
          <p className="t-money pe-amt" data-amt="">
            {L.inr(c.price)}
          </p>
          <p className="pe-line">No platform fee. Taxes as per confirmed rules.</p>
          <dl className="pe-kv">
            <div className="kv">
              <dt>Paid with</dt>
              <dd>{done.method}</dd>
            </div>
            <div className="kv">
              <dt>Invoice</dt>
              <dd>{done.inv}</dd>
            </div>
            <div className="kv">
              <dt>Date</dt>
              <dd>{L.fmtDate(done.at, { year: true })}</dd>
            </div>
          </dl>
        </div>
        <p className="pe-ok">
          <Icon n="chat" />
          <span>
            Chat with {f} is open. {f} has been told to start.
          </span>
        </p>
        <div className="row wrap pe-acts">
          {done.t ? (
            <Lq
              as="a"
              className="lq-p"
              href={`#chat-${done.t.id}`}
              data-go-close=""
              onClick={() => close(true)}
            >
              Open chat
            </Lq>
          ) : null}
          {done.here ? null : (
            <Lq
              as="a"
              className="lq-s"
              href={`#campaign-${c.id}`}
              data-go-close=""
              onClick={() => close(true)}
            >
              Open deal
            </Lq>
          )}
          <Lq className="lq-s" data-done="" onClick={() => close()}>
            Done
          </Lq>
        </div>
      </div>
    );
  return (
    <div className="pe" ref={box}>
      <div className="pe-slip">
        <div className="pe-who">
          <CrChip c={k} />
        </div>
        <p className="t-small muted">{c.title}</p>
        <p className="pe-lab">Agreed price</p>
        <p className="t-money pe-amt" data-amt="">
          {L.inr(c.price)}
        </p>
        <p className="pe-line">No platform fee. Taxes as per confirmed rules.</p>
      </div>
      <fieldset className="pe-methods">
        <legend className="t-label">Pay with</legend>
        {methods.map(m => (
          <label key={m.id} className="pe-m">
            <input
              type="radio"
              name="pm"
              value={m.id}
              checked={m.id === sel}
              onChange={() => {
                u.method = m.id;
                setSel(m.id);
              }}
            />
            <span className="pe-m-ic" aria-hidden="true">
              <Icon n={MIC[m.id] || "coin"} />
            </span>
            <span className="pe-m-t">
              <b>{m.label}</b>
              <span>{m.detail}</span>
            </span>
            <span className="pe-m-k" aria-hidden="true">
              <Icon n="check" />
            </span>
          </label>
        ))}
      </fieldset>
      <Rules f={f} />
      <p className="err" id="peErr" role="alert">
        {err}
      </p>
      <div className="row wrap pe-acts">
        <Lq
          className="lq-p"
          data-paynow=""
          disabled={busy}
          aria-busy={busy ? "true" : undefined}
          onClick={pay}
        >
          {busy ? (
            "Paying…"
          ) : (
            <>
              <Icon n="lock" />
              Pay {L.inr(c.price)}
            </>
          )}
        </Lq>
        <Lq className="lq-s" data-no="" onClick={() => close()}>
          Not now
        </Lq>
      </div>
      <p className="ll-trust">
        <Icon n="lock" />
        Held safely until you approve.
      </p>
    </div>
  );
}

/* ---------- live escrow, manual for now: no payment gateway. The brand asks to pay; that opens a "Payments & escrow"
   support ticket for the deal, our team sends Linkloom's bank / UPI details there (and by email), and marks the deal
   In escrow once the money lands. Razorpay comes back once this flow is settled. ---------- */
const ASKED = "ll-pay-asked"; // order id -> ticket id, so a second tap opens the same request instead of a new one
const asked = () => {
  try {
    return JSON.parse(localStorage.getItem(ASKED) || "{}");
  } catch {
    return {};
  }
};
const remember = (orderId, ticketId) => {
  try {
    localStorage.setItem(ASKED, JSON.stringify({ ...asked(), [orderId]: ticketId || "sent" }));
  } catch {
    /* storage blocked: the request is still sent */
  }
};
const STEPS = f => [
  ["Ask to pay", "We open a payment request for this deal in Help & support."],
  ["Pay Linkloom", "Our team replies there and by email with Linkloom's bank and UPI details."],
  ["We confirm", `Once the money lands, the deal moves to In escrow and ${f} starts.`],
];

/* ---------- the QR to scan: Linkloom's own UPI QR in a scanner frame (the only way to pay, 2026-12-03) ----------
   It rises in, the code wipes into view, the corner brackets breathe and a scan line sweeps it, while a small phone
   bobs beside "Scan with any UPI app". Still with reduced motion. On a phone (which can't scan its own screen) it
   says to screenshot the QR and pick it from the gallery in the UPI app's scanner. */
function ScanCard({ price, phone }) {
  const [ok, setOk] = useState(true);
  if (!ok)
    return (
      <p className="err" role="alert">
        The QR code didn't load. Refresh the page, or write to support@linkloom.in for the payment details.
      </p>
    );
  return (
    <figure className={`pe-scan${phone ? " is-phone" : ""}`}>
      <div className="pe-scan-frame">
        <img
          className="pe-scan-qr"
          src={PAY_QR}
          alt="Linkloom's UPI QR code"
          draggable="false"
          onError={() => setOk(false)}
        />
        <span className="pe-scan-c is-tl" aria-hidden="true"></span>
        <span className="pe-scan-c is-tr" aria-hidden="true"></span>
        <span className="pe-scan-c is-bl" aria-hidden="true"></span>
        <span className="pe-scan-c is-br" aria-hidden="true"></span>
        <span className="pe-scan-laser" aria-hidden="true"></span>
      </div>
      <figcaption className="pe-scan-t">
        <span className="pe-scan-ph" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
            <path d="M10.5 18.5h3" strokeLinecap="round" />
            <path d="M9 7.5h2v2H9zM13 7.5h2v2h-2zM9 11.5h2v2H9z" fill="currentColor" stroke="none" />
          </svg>
        </span>
        <span>
          <b>Scan with any UPI app</b>
          <span>
            {phone
              ? "On this phone: take a screenshot, then in your UPI app tap Scan and pick it from your gallery. "
              : "GPay, PhonePe, Paytm or your bank's app. "}
            Pay exactly <b className="pe-scan-amt">{price}</b>.
          </span>
        </span>
      </figcaption>
    </figure>
  );
}

/* ---------- live escrow by UPI: the brand pays Linkloom's UPI ID, then gives the transaction ID (UTR) ----------
   Our team matches the UTR with the money received and marks the deal In escrow (a "payments" support ticket carries
   it until the backend has a payment-claim endpoint). See shared/payments/manual.js. */
const UPI_STEPS = f => [
  ["Scan and pay", "Scan Linkloom's QR above with any UPI app and pay the agreed price."],
  ["Enter the transaction ID", "The 12-digit UTR from your payment receipt, so we can match it."],
  ["We confirm", `Our team checks the payment, the deal moves to In escrow and ${f} starts.`],
];
function UpiPaySheet({ c, close }) {
  const k = K().cr(c.creator),
    f = K().first(k);
  /* the UTR is typed after paying in the UPI app, the moment a phone may have dropped this page: keep it */
  const [utr, setUtr] = useState(() => loadDraft("utr:" + c.id) || "");
  useEffect(() => {
    if (utr) saveDraft("utr:" + c.id, utr);
    else clearDraft("utr:" + c.id);
  }, [utr, c.id]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(() => (c.paySubmitted ? "claim" : asked()[c.id] || ""));
  const email = S().me.email || "your registered email";
  const phone = matchMedia("(pointer: coarse)").matches;
  const submit = async () => {
    const e = utrError(utr);
    if (e) return setErr(e);
    if (!navigator.onLine) return setErr("You are offline. Try again when you are back online.");
    setErr("");
    setBusy(true);
    const ref = utr.replace(/\s/g, "");
    const message =
      `Paid ${L.inr(c.price)} by scanning Linkloom's UPI QR for this deal.\n\n` +
      `UPI transaction ID (UTR): ${ref}\nDeal: ${c.title}\nCreator: ${k ? k.name : "creator"}\n` +
      `Agreed price: ${L.inr(c.price)}`;
    try {
      /* the payment claim: Linkloom matches the UTR with the money received and marks the deal In escrow */
      await L.live.claimPayment(c.id, ref, c.price);
      clearDraft("utr:" + c.id);
      remember(c.id, "claim");
      setSent("claim");
    } catch (x) {
      const code = (x && x.code) || "";
      if (code === "UTR_ALREADY_USED")
        setErr("That transaction ID was already used for another payment. Check the UTR on your receipt.");
      else if (x && (x.status === 404 || x.status === 405)) {
        /* an older backend without the claim endpoint: send it to our team as a payments ticket instead */
        try {
          const { support } = await import("@/shared/support/api");
          const t = await support.create({
            topic: "payments",
            orderId: c.id,
            subject: `Escrow payment ${ref}: ${c.title}`,
            message,
            files: [],
          });
          clearDraft("utr:" + c.id);
          remember(c.id, t.id);
          setSent(t.id || "sent");
        } catch (y) {
          setErr(L.live.errorText(y));
        }
      } else setErr(L.live.errorText(x));
    } finally {
      setBusy(false);
    }
  };
  const ticketHref = t => (t && t !== "sent" && t !== "mail" && t !== "claim" ? `#support-${t}` : "#support");
  if (sent)
    return (
      <div className="stack pe">
        <div className="pe-slip">
          <span className="pill pill-escrow">
            <Icon n="clock" />
            Payment being checked
          </span>
          <p className="pe-lab">Paid to Linkloom</p>
          <p className="t-money pe-amt">{L.inr(c.price)}</p>
          <p className="pe-line">{c.title}</p>
        </div>
        <p className="pe-ok">
          <Icon n="check" />
          <span>
            Thanks. Our team matches your transaction with the money received and moves the deal to In escrow.
            Then chat with {f} opens and {f} starts. We'll write to {email} if anything doesn't match.
          </span>
        </p>
        <div className="row wrap pe-acts">
          {sent === "mail" || sent === "claim" ? null : (
            <Lq as="a" className="lq-p" href={ticketHref(sent)} onClick={() => close(true)}>
              See the payment
            </Lq>
          )}
          <Lq className="lq-s" data-no="" onClick={() => close()}>
            Done
          </Lq>
        </div>
      </div>
    );
  return (
    <div className="pe">
      <div className="pe-slip">
        <div className="pe-who">
          <CrChip c={k} />
        </div>
        <p className="t-small muted">{c.title}</p>
        <p className="pe-lab">Pay Linkloom</p>
        <p className="t-money pe-amt">{L.inr(c.price)}</p>
        <ScanCard price={L.inr(c.price)} phone={phone} />
      </div>
      <ol className="jl-conseq pe-rules pe-steps">
        {UPI_STEPS(f).map(([t, d]) => (
          <li key={t}>
            <span>
              <b>{t}.</b> {d}
            </span>
          </li>
        ))}
      </ol>
      <div className={`field${err ? " is-err" : ""}`}>
        <label htmlFor="peUtr">UPI transaction ID (UTR)</label>
        <input
          id="peUtr"
          className="input num"
          inputMode="numeric"
          autoComplete="off"
          maxLength={14}
          placeholder="12 digits, like 431209876543"
          value={utr}
          aria-describedby="peErr"
          aria-invalid={err ? "true" : undefined}
          onChange={e => {
            setUtr(e.target.value.replace(/[^\d\s]/g, ""));
            if (err) setErr("");
          }}
        />
        <p className="help">Find it on your UPI app's payment receipt. It's how we match your payment.</p>
      </div>
      <p className="err" id="peErr" role="alert">
        {err}
      </p>
      <div className="row wrap pe-acts">
        <Lq
          className="lq-p"
          data-paid=""
          disabled={busy}
          aria-busy={busy ? "true" : undefined}
          onClick={submit}
        >
          {busy ? (
            "Sending…"
          ) : (
            <>
              <Icon n="check" />
              I've paid {L.inr(c.price)}
            </>
          )}
        </Lq>
        <Lq className="lq-s" data-no="" onClick={() => close()}>
          Not now
        </Lq>
      </div>
      <p className="ll-trust">
        <Icon n="lock" />
        Linkloom holds it until you approve the work and confirm you're happy.
      </p>
    </div>
  );
}

function LivePaySheet({ c, close }) {
  const k = K().cr(c.creator),
    f = K().first(k);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(() => asked()[c.id] || "");
  const email = S().me.email || "your registered email";
  const ticketHref = t => (t && t !== "sent" && t !== "mail" ? `#support-${t}` : "#support");
  const request = async () => {
    if (!navigator.onLine) return setErr("You are offline. Try again when you are back online.");
    setErr("");
    setBusy(true);
    try {
      const { support, SUPPORT_OFF } = await import("@/shared/support/api");
      try {
        const t = await support.create({
          topic: "payments",
          orderId: c.id,
          subject: `Escrow payment: ${c.title}`,
          message:
            `Please send the payment details for this deal.

` +
            `Deal: ${c.title}
Creator: ${k ? k.name : "creator"}
Agreed price: ${L.inr(c.price)}

` +
            `Our team marks the deal In escrow once the money reaches Linkloom.`,
          files: [],
        });
        remember(c.id, t.id);
        setSent(t.id || "sent");
      } catch (e) {
        if (e && e.code === SUPPORT_OFF) {
          remember(c.id, "mail");
          setSent("mail");
          return;
        }
        throw e;
      }
    } catch (e) {
      if (L.live.isKycRequired(e)) {
        close();
        return L.kycGate("#campaign-" + c.id);
      }
      setErr(L.live.errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const mail = `mailto:support@linkloom.in?subject=${encodeURIComponent("Escrow payment: " + c.title)}&body=${encodeURIComponent(
    `Deal: ${c.title}
Creator: ${k ? k.name : "creator"}
Agreed price: ${L.inr(c.price)}`,
  )}`;
  if (sent)
    return (
      <div className="stack pe">
        <div className="pe-slip">
          <span className="pill pill-escrow">
            <Icon n="clock" />
            Payment requested
          </span>
          <p className="pe-lab">To pay Linkloom</p>
          <p className="t-money pe-amt">{L.inr(c.price)}</p>
          <p className="pe-line">{c.title}</p>
        </div>
        <p className="pe-ok">
          <Icon n="check" />
          <span>
            {sent === "mail"
              ? `Email us and our team will send Linkloom's bank and UPI details to ${email}.`
              : `Our team will send Linkloom's bank and UPI details in Help & support and to ${email}, usually within a working day.`}{" "}
            The deal moves to In escrow once the money lands. Then chat with {f} opens.
          </span>
        </p>
        <div className="row wrap pe-acts">
          {sent === "mail" ? (
            <Lq as="a" className="lq-p" href={mail}>
              Email support
            </Lq>
          ) : (
            <Lq as="a" className="lq-p" href={ticketHref(sent)} onClick={() => close(true)}>
              Open the request
            </Lq>
          )}
          <Lq className="lq-s" data-no="" onClick={() => close()}>
            Done
          </Lq>
        </div>
      </div>
    );
  return (
    <div className="pe">
      <div className="pe-slip">
        <div className="pe-who">
          <CrChip c={k} />
        </div>
        <p className="t-small muted">{c.title}</p>
        <p className="pe-lab">Agreed price</p>
        <p className="t-money pe-amt">{L.inr(c.price)}</p>
        <p className="pe-line">Paid to Linkloom by bank transfer or UPI. Our team confirms it by hand.</p>
      </div>
      <ol className="jl-conseq pe-rules pe-steps">
        {STEPS(f).map(([t, d]) => (
          <li key={t}>
            <span>
              <b>{t}.</b> {d}
            </span>
          </li>
        ))}
      </ol>
      <Rules f={f} />
      <p className="err" id="peErr" role="alert">
        {err}
      </p>
      <div className="row wrap pe-acts">
        <Lq
          className="lq-p"
          data-paynow=""
          disabled={busy}
          aria-busy={busy ? "true" : undefined}
          onClick={request}
        >
          {busy ? (
            "Sending…"
          ) : (
            <>
              <Icon n="send" />
              Ask to pay {L.inr(c.price)}
            </>
          )}
        </Lq>
        <Lq className="lq-s" data-no="" onClick={() => close()}>
          Not now
        </Lq>
      </div>
      <p className="ll-trust">
        <Icon n="lock" />
        Held safely by Linkloom until you approve.
      </p>
    </div>
  );
}

L.payEscrow = function (cid) {
  const c = S().campaigns.find(x => x.id === cid);
  if (L.live && c && c.stage === "accepted" && !String(c.id).startsWith("offer-"))
    return openReactSheet({
      title: "Pay into escrow",
      render: close =>
        PAY_BY_QR ? <UpiPaySheet c={c} close={close} /> : <LivePaySheet c={c} close={close} />,
    });
  /* not accepted yet, already paid, or gone: the same sheets as the sample */
  if (!c) {
    L.toast("That deal could not be found", "alert");
    return;
  }
  if (c.stage !== "accepted") {
    const paid = paidAlready(c),
      f = K().first(K().cr(c.creator));
    return openReactSheet({
      title: "Pay into escrow",
      render: close => (
        <div className="stack pe">
          <p className="t-h2">{paid ? "This deal is already paid." : `Waiting for ${f} to accept.`}</p>
          <p className="muted">
            {paid
              ? "The money is in escrow or already released. See the deal for where it stands."
              : "You pay only after the creator accepts. You get a notification when they do."}
          </p>
          <div className="row wrap">
            <Lq
              as="a"
              className="lq-p"
              href={`#campaign-${c.id}`}
              data-close-go=""
              onClick={() => close(true)}
            >
              Open deal
            </Lq>
          </div>
        </div>
      ),
    });
  }
  openReactSheet({ title: "Pay into escrow", render: close => <PaySheet cid={cid} close={close} /> });
};

/* ---------- a delivery opens in a sheet: images, videos and PDFs show in place; anything else gets Download and New tab ---------- */
const kindOf = (dv, url) => {
  const t = String(dv.contentType || "").toLowerCase();
  const name = (String(dv.file || "") + " " + String(url || "").split("?")[0]).toLowerCase();
  if (/^image\//.test(t) || /\.(jpe?g|png|webp|gif)/.test(name)) return "image";
  if (/^video\//.test(t) || /\.(mp4|mov|webm|m4v)/.test(name)) return "video";
  if (/pdf/.test(t) || /\.pdf/.test(name)) return "pdf";
  return "";
};
function Preview({ dv }) {
  const [st, setSt] = useState({ msg: "Loading the file…" });
  useEffect(() => {
    let gone = false;
    L.live
      .deliveryLink(dv)
      .then(({ url, uploaded }) => {
        if (gone) return;
        if (!uploaded)
          return setSt({ url, uploaded, msg: "This delivery is a link. Open it in a new tab to see it." });
        const k = kindOf(dv, url);
        /* images first; an unknown type that isn't an image is tried as a video */
        setSt({
          url,
          uploaded,
          media: k === "pdf" ? "pdf" : k === "video" ? "video" : "image",
          imageOnly: k === "image",
        });
      })
      .catch(e => !gone && setSt({ msg: L.live.errorText(e) }));
    return () => (gone = true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const fail = () =>
    setSt(s => ({
      ...s,
      media: null,
      msg: "Preview isn't available for this file type. Download it to watch it.",
    }));
  const { url, uploaded, media } = st;
  /* other sites ignore the download attribute; Supabase storage links take ?download= to send it as a file */
  const dl =
    url && /supabase\.co\/storage\//.test(url)
      ? url + (url.includes("?") ? "&" : "?") + "download=" + encodeURIComponent(dv.file)
      : url;
  return (
    <div className="dvp">
      {dv.file === `delivery-v${dv.v}` ? null : <p className="t-small muted dvp-name">{dv.file}</p>}
      <div className="dvp-box" aria-live="polite">
        {media === "pdf" ? (
          <iframe className="dvp-media dvp-pdf" src={url} title={dv.file}></iframe>
        ) : media === "video" ? (
          <video
            className="dvp-media"
            src={url}
            controls
            playsInline
            preload="metadata"
            onError={fail}
          ></video>
        ) : media === "image" ? (
          <img
            className="dvp-media"
            src={url}
            alt={dv.file}
            onError={st.imageOnly ? fail : () => setSt(s => ({ ...s, media: "video" }))}
          />
        ) : (
          <p className="muted">{st.msg}</p>
        )}
      </div>
      <div className="row wrap dvp-acts">
        {url && uploaded ? (
          <Lq as="a" className="lq-p" href={dl} download={dv.file} rel="noopener">
            <Icon n="download" className="ic" />
            Download
          </Lq>
        ) : null}
        {url ? (
          <Lq as="a" className={uploaded ? "lq-s" : "lq-p"} href={url} target="_blank" rel="noopener">
            Open in new tab
          </Lq>
        ) : null}
      </div>
    </div>
  );
}
export function previewDelivery(dv) {
  openReactSheet({ title: `Delivery v${dv.v}`, render: () => <Preview dv={dv} /> });
}
