/* Bid gate. A creator bids only once the basic profile is complete (photo and UPI ID: core/profile-gate.js) AND a
   Linkloom Super admin has approved the ID check (kyc.status "verified"; see flags.js). Otherwise Bid opens #kyc and
   comes back to the bid form once verified. The server may also answer KYC_REQUIRED; the bid form then opens #kyc. */
import { BID_BEFORE_KYC, CREATOR_KYC, KYC_AFTER_ACCEPT, kycOwedFor } from "../flags";

import { today } from "./clock";
import { needProfile, profileGaps } from "./profile-gate";
import { go } from "./router";
import { store } from "./store";

/** Opens the ID check and remembers where to send the creator once verified. */
export const openKyc = (returnTo = null) => {
  if (!CREATOR_KYC) {
    /* no document step (flags.js): waiting for approval → say so and show the way in on Home; approved but the
       server still asks for KYC → say who can sort it out */
    if (!approved()) {
      window.LLD.toast(lockedText(), "shield");
      go("#home");
    } else
      window.LLD.toast(
        "We couldn't do that yet. Write to support@linkloom.in and our team will sort it out.",
        "alert",
      );
    return;
  }
  store.set(s => {
    s.kyc.returnTo = returnTo;
  }, "kyc-return");
  go("#kyc");
};

export const kycGate = jobId => {
  if (needProfile("#bid-" + jobId, "bid")) return false;
  if (!isVerified() && !BID_BEFORE_KYC) {
    openKyc("#bid-" + jobId);
    return false;
  }
  go("#bid-" + jobId);
  return true;
};

/** True once a Linkloom Super admin has approved the creator's ID check. */
export const isVerified = (k = store.s.kyc) => !!k && k.status === "verified";

/** The creator may use the marketplace: their ID check is approved (or the ID check is switched off in flags.js). */
export const approved = () => BID_BEFORE_KYC || isVerified();

/* Until a Super admin approves the ID check (product decision, 2026-12-03), a signed-in creator sees only Home (with
   the steps to approval), their profile, setup, the ID check and Help. These screens open after approval; the route
   guard in session.js sends them to Home. */
export const LOCKED_UNTIL_APPROVED = new Set([
  "jobs",
  "job",
  "bid",
  "bids",
  "brand",
  "active",
  "work",
  "earnings",
  "messages",
  "chat",
]);

/** What a creator waiting for approval is told when they try a locked screen. */
export function lockedText(k = store.s.kyc) {
  const st = (k && k.status) || "not_started";
  if (!CREATOR_KYC) {
    /* approval of the account, no documents */
    if (st === "action_needed" || st === "rejected")
      return "Your account isn't approved yet. Write to support@linkloom.in and our team will help.";
    if (profileGaps().length)
      return "Finish your profile first. Collabs open once our team approves your account.";
    return "Our team is checking your profile. Collabs open once it's approved, usually within 20 minutes.";
  }
  if (st === "under_review") return "We're checking your ID. Collabs open as soon as our team approves it.";
  if (st === "action_needed" || st === "rejected")
    return "Your ID check needs a fix. Collabs open once our team approves it.";
  return "Verify your ID first. Collabs open once our team approves it.";
}

/** True when the trial lets an unverified creator bid, so the ID check is still owed before a deal can start. */
export const kycOwed = (k = store.s.kyc) => kycOwedFor(k);

export { KYC_AFTER_ACCEPT };

/** When the ID review is expected to finish, if the API gave an estimate (see live/creator.ts mapKyc). */

/** "about 2 h left", "about 25 min left", or "within 2 hours" when there is no estimate.
    Shared by #kyc and the Home status card so both say the same thing.
    TODO(backend): automatic PAN check; expose an ETA on GET /v1/kyc/. */
export function kycWaitText(k = store.s.kyc) {
  const at = k.reviewEtaAt ? Date.parse(k.reviewEtaAt) : NaN;
  if (!Number.isFinite(at)) return "within 2 hours";
  const min = Math.ceil((at - today().getTime()) / 60000);
  if (min <= 2) return "almost done";
  if (min < 55) return `about ${Math.max(5, Math.ceil(min / 5) * 5)} min left`;
  return `about ${Math.max(1, Math.round(min / 60))} h left`;
}
