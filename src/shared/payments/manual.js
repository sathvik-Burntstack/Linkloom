/* Manual payments (2026-12-03, no payment gateway): brands pay into Linkloom's own UPI ID, Linkloom checks the
   transaction, the brand approves the work, our team confirms with the brand that they are satisfied, then pays the
   creator from Linkloom's account to the creator's UPI ID.

   Linkloom's UPI ID and the name on it come from the build settings (.env.production):
     VITE_PAY_UPI_ID=linkloom@okicici
     VITE_PAY_UPI_NAME=Linkloom
   Without VITE_PAY_UPI_ID the brand's pay sheet falls back to asking our team for the payment details by ticket. */
export const PAY_UPI = String(import.meta.env.VITE_PAY_UPI_ID || "").trim();
export const PAY_NAME = String(import.meta.env.VITE_PAY_UPI_NAME || "Linkloom").trim();
/** Linkloom's own UPI QR (from the UPI app), the one way brands pay for now: the pay sheet shows only the QR, no UPI
    ID, so every payment lands in the account behind the QR. Replace public/assets/linkloom-upi-qr.png to change it. */
export const PAY_QR = "/assets/linkloom-upi-qr.png";
export const PAY_BY_QR = true;

/** A UPI transaction reference (UTR): 12 digits on every UPI app's receipt. */
export const utrError = v => {
  const d = String(v || "").replace(/\s/g, "");
  if (!d) return "Enter the UPI transaction ID (UTR) from your payment receipt.";
  return /^\d{12}$/.test(d) ? "" : "A UPI transaction ID (UTR) is 12 digits, like 431209876543.";
};

/** upi://pay link that opens the phone's UPI app with the payee, amount (rupees) and a note filled in. */
export const upiLink = (rupees, note) =>
  "upi://pay?" +
  new URLSearchParams({
    pa: PAY_UPI,
    pn: PAY_NAME,
    am: String(Math.round(rupees)),
    cu: "INR",
    tn: String(note || "Linkloom deal").slice(0, 60),
  }).toString();
