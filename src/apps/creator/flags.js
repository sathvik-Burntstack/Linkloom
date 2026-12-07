/* Creator dashboard switches (product decision, 2026-12-03, early stage, payments by hand).

   - No documents: creators never see the ID check (PAN, ID document, bank). They give the basic profile with a photo
     and a UPI ID (core/profile-gate.js); Linkloom pays them to that UPI ID by hand. CREATOR_KYC = true brings the
     document step back (the #kyc screen, the Home bar, the profile row, its notifications).
   - Approval: a Linkloom Super admin approves each creator's account before they see collabs, bid, take offers or
     pitch brands. The console does it without documents ("Approve account": POST /v1/admin/users/{id}/kyc/approve/),
     which marks the creator's KYC "verified"; that is what the app waits for (core/kyc-gate.js approved()).
     BID_BEFORE_KYC = true lets every creator in without approval. */
export const CREATOR_KYC = false;
export const BID_BEFORE_KYC = false;

/** Kept for the screens that still import it; nothing asks for the ID check after an acceptance any more. */
export const KYC_AFTER_ACCEPT = "";

/** The ID check is never owed before a deal starts. Kept here, with no imports, so live/creator.js can use it without
    pulling in the store (that import cycle blanks the dashboard: store -> empty seed -> live/creator -> store). */
export const kycOwedFor = () => false;

/* Brands come onto Linkloom on this day (product decision, 2026-12-06). Until then Home tells approved creators the
   date (the "You're approved" banner, the empty "Collabs for you" panel); from that day on the date drops out by
   itself. Move both lines together if the launch moves. */
export const BRANDS_LIVE_AT = "2026-12-15T00:00:00+05:30"; // midnight IST
export const BRANDS_LIVE_DAY = "15 December";
/** True once brands are on Linkloom. Pass the app clock (core/clock today()). Always true in the parity build, whose
    pinned clock (4 Nov 2026) would otherwise show launch wording the prototype it is compared with never had. */
export const brandsLive = now => !!import.meta.env.VITE_TEST_HOOKS || +now >= Date.parse(BRANDS_LIVE_AT);
