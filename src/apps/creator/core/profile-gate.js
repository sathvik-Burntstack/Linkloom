/* The basic profile a creator needs before bidding or accepting an offer (product decision, 2026-12-02).
   Everything runs by hand for now: brands pay Linkloom directly and our team pays creators to their UPI ID. So the
   ID check (PAN, Aadhaar, bank) is optional, and what is required is the basic profile:
     - set up at #setup (name, date of birth 18+, at least one platform, starting price, bio, niche, languages, city);
     - a profile photo (brands see it first);
     - a UPI ID (where Linkloom sends the money).
   Setup asks for all of it. Accounts made before that may lack the photo, the UPI ID, the date of birth or the gender
   (both required since 2026-12-09), so Bid and Accept check here and open Edit profile with the missing part marked. */
import { go } from "./router";
import { store } from "./store";
import { here } from "@/shared/addr";

/** A UPI ID: name@bank, one @, no spaces (e.g. ananya@okhdfcbank, 98765 43210@ybl without the space). */
export const UPI_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
export const upiError = v => {
  const s = String(v || "").trim();
  if (!s) return "Enter your UPI ID. It's where Linkloom sends your money.";
  if (!UPI_RE.test(s)) return "A UPI ID looks like name@okhdfcbank, with one @ and no spaces.";
  return "";
};

/** The UPI ID payouts go to: the profile's, else one saved on the ID check. */
export const upiOf = (s = store.s) => String((s.me && s.me.upi) || (s.kyc && s.kyc.upi) || "").trim();

/** A 10-digit Indian mobile number from what was typed or stored ("+91 98765 43210" → "9876543210"), or "". */
export const mobileDigits = v => {
  const d = String(v || "").replace(/\D/g, "");
  return (d.length === 12 && d.startsWith("91") ? d.slice(2) : d).slice(-10);
};
/** Mobile numbers are required (2026-12-03): 10 digits starting 6 to 9. */
export const mobileError = v => {
  const d = String(v || "").replace(/\D/g, "");
  if (!d) return "Enter your mobile number.";
  const n = d.length === 12 && d.startsWith("91") ? d.slice(2) : d;
  if (n.length !== 10) return "Enter all 10 digits.";
  return /^[6-9]/.test(n) ? "" : "Indian mobile numbers start with 6, 7, 8 or 9.";
};
/** "98765 43210" while typing */
export const fmtMobileInput = v => {
  const d = String(v || "")
    .replace(/\D/g, "")
    .slice(0, 10);
  return d.length > 5 ? d.slice(0, 5) + " " + d.slice(5) : d;
};

/* date of birth, checked as in setup: a full date, not in the future, 18 or older (IST day) */
const todayISO = () => new Date(window.LLD.today().getTime() + 5.5 * 36e5).toISOString().slice(0, 10);
/** the date picker's latest year (13 years back; the 18+ rule is the message, not the picker) */
export const dobMaxISO = () => {
  const [y, m, d] = todayISO().split("-");
  return `${+y - 13}-${m}-${m === "02" && d === "29" ? "28" : d}`;
};
export const dobError = v => {
  if (!v) return "Enter your date of birth. We use it only to confirm you're 18 or older.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "Enter a full date.";
  if (v > todayISO()) return "That date is in the future.";
  const a = window.LLD.ageFrom(v);
  if (a > 110) return "Check the year.";
  if (a < 18) return "You need to be 18 or older to be a creator on Linkloom.";
  return "";
};

/** Date of birth and gender are required of every creator (2026-12-09): the ones still missing, or []. */
export const missingBasics = (s = store.s) =>
  [!(s.me && s.me.dob) && "dob", !(s.me && s.me.gender) && "gender"].filter(Boolean);

/** What's still missing from the basic profile, in the order Edit profile shows it. */
export function profileGaps(s = store.s) {
  const gaps = [];
  if (!(s.me && s.me.photo)) gaps.push(["photo", "profile photo"]);
  if (!(s.me && s.me.dob)) gaps.push(["dob", "date of birth"]);
  if (!(s.me && s.me.gender)) gaps.push(["gender", "gender"]);
  if (mobileError(s.me && s.me.mobile)) gaps.push(["mobile", "mobile number"]);
  if (!upiOf(s)) gaps.push(["upi", "UPI ID"]);
  return gaps;
}

/** "your profile photo and UPI ID" */
export const gapWords = gaps => {
  const w = gaps.map(g => g[1]);
  return "your " + (w.length > 1 ? w.slice(0, -1).join(", ") + " and " + w[w.length - 1] : w[0]);
};

/** True (and Edit profile opens on the first missing part) when the profile isn't complete yet; `returnTo` is where
    to go once it is saved. */
export function needProfile(returnTo = null, doing = "bid") {
  const gaps = profileGaps();
  if (!gaps.length) return false;
  store.set(s => {
    s.profileReturn = returnTo;
  }, "profile-return");
  window.LLD.toast(`Add ${gapWords(gaps)} to ${doing}. It takes a minute.`, "user");
  if (here() !== "#profile") go("#profile");
  /* Edit profile is a sheet over #profile; it registers itself as LLD.openProfileEdit */
  setTimeout(() => window.LLD.openProfileEdit && window.LLD.openProfileEdit(gaps[0][0]), 0);
  return true;
}
