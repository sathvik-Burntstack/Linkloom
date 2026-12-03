/* Bid gate. A creator bids only once the basic profile is complete (photo and UPI ID: core/profile-gate.js) AND a
   Linkloom Super admin has approved the ID check (kyc.status "verified"; see flags.js). Otherwise Bid opens #kyc and
   comes back to the bid form once verified. The server may also answer KYC_REQUIRED; the bid form then opens #kyc. */
import { BID_BEFORE_KYC, KYC_AFTER_ACCEPT, kycOwedFor } from "../flags";

import { today } from "./clock";
import { needProfile } from "./profile-gate";
import { go } from "./router";
import { store } from "./store";

/** Opens the ID check and remembers where to send the creator once verified. */
export const openKyc = (returnTo = null) => {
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
