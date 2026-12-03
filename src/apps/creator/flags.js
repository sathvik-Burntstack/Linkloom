/* Creator dashboard switches.

   The ID check (KYC: PAN, identity proof, bank) is OFF for now (product decision, 2026-12-03, early stage, payments
   by hand): creators never see it. What they need is the basic profile with a photo and a UPI ID
   (core/profile-gate.js); Linkloom pays them to that UPI ID by hand. The code stays for later:
   - CREATOR_KYC = true brings the step back (the #kyc screen, the Home bar, the profile row, KYC notifications);
   - BID_BEFORE_KYC = false then also makes bidding, offers, pitches and collabs wait for a Super admin to approve it.
   TODO(backend): accept bids, offers and pitches from creators without KYC; until then a KYC_REQUIRED answer shows a
   "write to support" message instead of the verify screen. */
export const CREATOR_KYC = false;
export const BID_BEFORE_KYC = true;

/** Kept for the screens that still import it; nothing asks for the ID check after an acceptance any more. */
export const KYC_AFTER_ACCEPT = "";

/** The ID check is never owed before a deal starts. Kept here, with no imports, so live/creator.js can use it without
    pulling in the store (that import cycle blanks the dashboard: store -> empty seed -> live/creator -> store). */
export const kycOwedFor = () => false;
