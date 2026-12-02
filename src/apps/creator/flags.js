/* Creator dashboard switches.

   The ID check (KYC: PAN, identity proof, bank) is OPTIONAL since 2026-12-02 (product decision: everything runs by
   hand while the flow is tried out). Creators bid, accept offers and start deals without it; what they must have is
   the basic profile with a photo and a UPI ID (core/profile-gate.js). The old trial switch VITE_TRIAL_BID_BEFORE_KYC
   is gone: bidding before the ID check is simply how it works now.
   TODO(backend): accept bids and offer acceptances from unverified creators. Until then the server may answer
   KYC_REQUIRED and the bid form falls back to asking for the ID check. */
export const BID_BEFORE_KYC = true;

/** Kept for the screens that still import it; nothing asks for the ID check after an acceptance any more. */
export const KYC_AFTER_ACCEPT = "";

/** The ID check is never owed before a deal starts. Kept here, with no imports, so live/creator.js can use it without
    pulling in the store (that import cycle blanks the dashboard: store -> empty seed -> live/creator -> store). */
export const kycOwedFor = () => false;
