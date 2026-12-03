/* Creator dashboard switches.

   The ID check (KYC: PAN, identity proof, bank) is REQUIRED again since 2026-12-03 (product decision): a creator is
   onboarded only once a Linkloom Super admin approves the check on the verification desk. Until kyc.status is
   "verified", Bid and Accept offer send the creator to #kyc (core/kyc-gate.js). The basic profile with a photo and a
   UPI ID (core/profile-gate.js) is still needed as well.
   From 2026-12-02 to 2026-12-03 the ID check was optional (this was true); set it back to true to allow that again. */
export const BID_BEFORE_KYC = false;

/** Kept for the screens that still import it; nothing asks for the ID check after an acceptance any more. */
export const KYC_AFTER_ACCEPT = "";

/** The ID check is never owed before a deal starts. Kept here, with no imports, so live/creator.js can use it without
    pulling in the store (that import cycle blanks the dashboard: store -> empty seed -> live/creator -> store). */
export const kycOwedFor = () => false;
