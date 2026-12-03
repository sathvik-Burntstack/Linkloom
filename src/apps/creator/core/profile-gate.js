/* The basic profile a creator needs before bidding or accepting an offer (product decision, 2026-12-02).
   Everything runs by hand for now: brands pay Linkloom directly and our team pays creators to their UPI ID. So the
   ID check (PAN, Aadhaar, bank) is optional, and what is required is the basic profile:
     - set up at #setup (name, date of birth 18+, at least one platform, starting price, bio, niche, languages, city);
     - a profile photo (brands see it first);
     - a UPI ID (where Linkloom sends the money).
   Setup asks for all of it. Accounts made before that may lack the photo or the UPI ID, so Bid and Accept check here
   and open Edit profile with the missing part marked. */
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

/** What's still missing from the basic profile, in the order Edit profile shows it. */
export function profileGaps(s = store.s) {
  const gaps = [];
  if (!(s.me && s.me.photo)) gaps.push(["photo", "profile photo"]);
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
