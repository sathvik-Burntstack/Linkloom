/* Date of birth and gender are required of every creator (product decision, 2026-12-09). Setup asks for both; a
   creator who signed up before that and has either missing gets this sheet as soon as the app opens, on any screen.
   It can't be closed until both are saved (or the creator signs out). session.js opens it from the route guard. */
import { useState } from "react";
import { flushSync } from "react-dom";
import { Lq, openReactSheet } from "@/shared/react/view";
import { GENDERS, useErrors } from "../setup/setup-kit";
import { dobError, dobMaxISO, missingBasics } from "../../core/profile-gate";
import { store } from "../../core/store";

/* read when used: session.js loads this file before window.LLD exists */
const L = () => window.LLD;
const GENDER_ERR = "Choose one. Prefer not to say is fine.";

function BasicsSheet({ close }) {
  const me = store.s.me;
  const [dob, setDob] = useState(me.dob || "");
  const [gender, setGender] = useState(me.gender || "");
  const [busy, setBusy] = useState(false);
  const E = useErrors();
  const need = missingBasics();

  const save = e => {
    e.preventDefault();
    const bad = [];
    const de = dobError(dob);
    if (de) bad.push(["dob", de]);
    if (!gender) bad.push(["gender", GENDER_ERR]);
    if (bad.length) {
      flushSync(() => E.show(bad));
      const f = document.querySelector(`[data-bf="${bad[0][0]}"] input`);
      f && f.focus();
      return;
    }
    store.set(s => {
      s.me.dob = dob;
      s.me.gender = gender;
    }, "profile-edited");
    const done = () => {
      close();
      L().toast("Thanks. Your profile is complete.", "check");
      L().route && L().route();
    };
    if (!L().live) return done();
    setBusy(true);
    L()
      .live.saveProfile({ extras: { dob, gender } })
      .then(done, er => {
        /* kept on this device anyway (saveProfile stores a copy first), so the creator isn't asked again here */
        setBusy(false);
        done();
        L().toast(L().live.errorText(er), "alert");
      });
  };

  return (
    <form className="profile-pe basics" noValidate onSubmit={save}>
      <p className="muted">
        {need.length > 1
          ? "We now ask every creator for their date of birth and gender. "
          : need[0] === "dob"
            ? "We now ask every creator for their date of birth. "
            : "We now ask every creator for their gender. "}
        Brands never see either: the date only confirms you're 18 or older.
      </p>
      <div className={`field${E.errs.dob != null ? " is-err" : ""}`} data-bf="dob">
        <label htmlFor="bs-dob">Date of birth</label>
        <input
          className="input setup-dob"
          id="bs-dob"
          type="date"
          min="1920-01-01"
          max={dobMaxISO()}
          value={dob}
          aria-invalid={E.inv("dob")}
          onChange={ev => {
            setDob(ev.currentTarget.value);
            E.clear("dob");
          }}
        />
        <p className="err" aria-live="polite">
          {E.errs.dob || ""}
        </p>
      </div>
      <fieldset className={`setup-fs${E.errs.gender != null ? " is-err" : ""}`} data-bf="gender">
        <legend className="lab">
          Gender <span className="setup-opt-l">never shown to brands</span>
        </legend>
        <div className="setup-opts">
          {GENDERS.map(g => (
            <label className="setup-opt" key={g}>
              <input
                type="radio"
                name="bs-gender"
                value={g}
                checked={gender === g}
                onChange={() => {
                  setGender(g);
                  E.clear("gender");
                }}
              />
              <span>{g}</span>
            </label>
          ))}
        </div>
        <p className="err" aria-live="polite">
          {E.errs.gender || ""}
        </p>
      </fieldset>
      <div className="row wrap basics-acts">
        <Lq className="lq-p" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save and continue"}
        </Lq>
        <Lq
          className="lq-s"
          type="button"
          onClick={() => {
            close(true);
            store.set(s => {
              s.session.signedIn = false;
            }, "signed-out");
            if (!L().live) L().go("#login");
          }}
        >
          Sign out
        </Lq>
      </div>
    </form>
  );
}

let open = false;
/** Opens the sheet when a signed-in creator (past setup) is missing their date of birth or gender. */
export function askBasics() {
  const { signedIn, guest, firstLogin } = store.s.session;
  if (open || !signedIn || guest || firstLogin || !missingBasics().length) return;
  open = true;
  openReactSheet({
    title: "Two quick details",
    locked: true,
    render: close => (
      <BasicsSheet
        close={instant => {
          open = false;
          close(instant);
        }}
      />
    ),
  });
}
