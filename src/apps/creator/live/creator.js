/* The creator dashboard's connection to the backend.
   - emptyCreatorState(): what the app starts from (no sample rows).
   - loadCreator(): fills the store from the API, slice by slice, and keeps it current over the live socket.
   - creatorApi: the actions the screens call. Each one talks to the server first and only then changes the store,
     so the screen never shows something the server refused. */
import { api, apiAll, ApiError, storedUser } from "@/shared/api/client";
import { fetchMe } from "@/shared/api/auth";
import { onLive, startLive } from "@/shared/api/realtime";
import { uploadFile } from "@/shared/api/uploads";

import {
  addDaysIso,
  amount,
  day,
  daysUntil,
  extras,
  formatOf,
  idOf,
  initialsOf,
  isoOr,
  listOf,
  nameOf,
  nowIso,
  platformOf,
  settle,
  splitLocation,
  todayIst,
  toneOf,
  usageText,
  isSuspended,
  copiesToSend,
  patchWhatFits,
} from "../../../shared/live";
import { BRANDS_LIVE_DAY, CREATOR_KYC, KYC_AFTER_ACCEPT, brandsLive, kycOwedFor } from "../flags"; // not core/kyc-gate: that imports the store (cycle)

/* ---------- backend rows (only the fields the app reads) ---------- */

/** What the creator keeps on this device because the backend has no field for it yet: private details brands never
    see, and list helpers. Everything a brand sees about the creator (platforms, handles, followers, languages, city)
    is read from and saved to /v1/creators/me/ only, so the own profile, "See what brands see" and the brand's
    #creator-<id> show the same values (C6).
    TODO(backend): date of birth, gender and portfolio links on /v1/creators/me/. */

/** Keys earlier builds kept on the device for profile fields brands see. Dropped on load, never read (C6). */
const DEVICE_ONLY_RETIRED = ["languages", "region", "platforms"];

/** A bid with the brand's reply. `status` stays one of the six the screens key off; "shortlisted" is a flag on a
    viewed bid so Find briefs and Home keep working unchanged.
    TODO(backend): record brand view/shortlist/decline on bids and send a notification the same day. */

/* ---------- the empty state ---------- */

export function emptyCreatorState() {
  return {
    session: { signedIn: false, method: "mobile", email: "", mobile: "", firstLogin: false },
    me: {
      name: "",
      handle: "",
      city: "",
      region: "",
      dob: "",
      gender: "",
      upi: "",
      languages: [],
      categories: [],
      bio: "",
      photo: null,
      platforms: {},
      audienceGeo: [],
      completedJobs: 0,
      totalBids: 0,
      portfolio: [],
      reviews: [],
    },
    kyc: {
      status: "not_started",
      step: 0,
      returnTo: null,
      pan: "",
      panName: "",
      idType: "Aadhaar",
      payoutMethod: "bank",
      upi: "",
      bank: { acc: "", ifsc: "", holder: "" },
      gst: "",
      note: "",
    },
    jobs: [],
    saved: [],
    bids: [],
    active: [],
    threads: [],
    ledger: [],
    readyToWithdraw: 0,
    plan: null,
    withdrawals: [],
    notifications: [],
    jobsUI: {
      q: "",
      city: "",
      platform: "",
      category: "",
      minBudget: 0,
      sort: "newest",
      savedOnly: false,
      showHidden: false,
    },
    hiddenJobs: [],
    reports: [],
    bidDrafts: {},
    justSent: null,
    bidRules: { minPaise: 100000, overBudgetPct: 0, whyMin: 40, whyMax: 500, maxLinks: 5 },
    payoutMethods: [],
    workUI: { activeFilter: "all", earnRange: "fy", earnFilter: "all" },
  };
}

/* ---------- mappers ---------- */

const BID_STATUS = {
  pending: "submitted",
  submitted: "submitted",
  open: "submitted",
  active: "submitted",
  viewed: "viewed",
  shortlisted: "viewed",
  selected: "accepted",
  accepted: "accepted",
  hired: "accepted",
  rejected: "rejected",
  declined: "rejected",
  not_selected: "rejected",
  closed: "rejected",
  withdrawn: "withdrawn",
  completed: "completed",
};

const KYC_STATUS = {
  not_started: "not_started",
  in_progress: "in_progress",
  pending: "under_review",
  /* other names a review can come back as: all mean "waiting for a Super admin" */
  submitted: "under_review",
  under_review: "under_review",
  in_review: "under_review",
  action_needed: "action_needed",
  verified: "verified",
  approved: "verified",
  rejected: "action_needed",
};

/** Order status → the work board's stage. Payment is tracked separately. */
function stageOf(status) {
  const s = status.toLowerCase();
  if (/revision/.test(s)) return "revision";
  if (/submitted|delivered|in_review/.test(s)) return "submitted";
  if (/approved|completed|released|paid_out/.test(s)) return "approved";
  if (/progress|started|funded|active|paid|accepted/.test(s)) return "in_progress";
  return "kickoff";
}

/** A brand's logo link from whatever the API sent for it (an object with logoUrl or image), or "". */
const logoOf = b => (b && typeof b === "object" ? String(b.logoUrl || b.logo || b.image || "") : "");

export function mapJob(c, me) {
  const brand = nameOf(c.brand, "Brand on Linkloom");
  const platform = platformOf(c.platform);
  const category = String(c.category || c.categories?.[0] || "");
  const [city] = splitLocation(c.location);
  const languages = Array.isArray(c.languages) ? c.languages : [];
  const j = {
    id: c.id,
    brand,
    brandId: idOf(c.brand),
    bi: initialsOf(brand),
    logo: logoOf(c.brand),
    tone: toneOf(brand),
    title: c.title || "Untitled collab",
    platform,
    format: formatOf(c.deliverables, c.platform),
    category,
    budget: amount(c.budgetMax) || amount(c.budgetMin),
    deadline: day(c.closesAt),
    city: city || "Any city",
    remote: !city,
    languages,
    bids: Number(c.bidCount ?? c.bidsCount ?? c.bids ?? 0) || 0,
    posted: isoOr(c.createdAt, nowIso()),
    match: 0,
    reasons: [],
    deliverables: listOf(c.deliverables),
    brief: c.brief || "",
    min: c.minFollowers ? `Min ${Number(c.minFollowers).toLocaleString("en-IN")} followers` : "",
    usage: usageText(c.usageRights),
  };
  if (c.status && !/open|active|live/i.test(String(c.status))) j.status = "hired";
  /* not approved yet (or turned down): creators must not see it; "hired" keeps it out of discovery */
  const mod = String(c.moderationStatus || c.moderation?.status || "").toLowerCase();
  if (mod && !/^(live|approved|published|ok|passed)$/.test(mod)) j.status = "hired";
  if (isSuspended(c)) j.status = "hired"; // the brand's account is suspended: keep the brief out of discovery
  if (me) scoreJob(j, me);
  return j;
}

/** A simple, explainable match score from what the creator told us. */
function scoreJob(j, me) {
  const reasons = [];
  let score = 40;
  if (j.category && me.categories.some(c => c.toLowerCase() === j.category.toLowerCase())) {
    score += 30;
    reasons.push(`${j.category} is one of your categories`);
  }
  if (me.platforms[j.platform]) {
    score += 15;
    reasons.push(`You post on ${j.platform === "youtube" ? "YouTube" : "Instagram"}`);
  }
  const langs = j.languages.filter(l => me.languages.includes(l));
  if (langs.length) {
    score += 10;
    reasons.push(`You post in ${langs.join(" and ")}`);
  }
  if (j.remote) {
    score += 5;
    reasons.push("Open to any city");
  } else if (me.city && j.city.toLowerCase() === me.city.toLowerCase()) {
    score += 5;
    reasons.push(`${j.city}-based creators preferred`);
  }
  j.match = Math.min(99, score);
  j.reasons = reasons;
}

export function mapBid(b, jobs) {
  const camp = b.campaign && typeof b.campaign === "object" ? b.campaign : null;
  const jobId = idOf(b.campaign) || String(b.campaignId || "");
  const j = jobs.find(x => x.id === jobId);
  const raw = String(b.status || "pending").toLowerCase();
  let status = BID_STATUS[raw] || "submitted";
  /* the brand's reply: a status of its own, or a timestamp on a bid that is otherwise still pending */
  const shortlisted = raw === "shortlisted" || b.shortlisted === true || !!b.shortlistedAt;
  if (status === "submitted" && (shortlisted || b.viewedAt || b.viewed === true)) status = "viewed";
  const brand = j?.brand || nameOf(camp?.brand, "") || nameOf(b.brand, "") || "The brand";
  const sent = isoOr(b.createdAt || b.sentAt, nowIso());
  const deliveryDays = Number(b.deliveryDays) || 0;
  const message = String(b.message || "");
  const out = {
    id: String(b.id),
    job: jobId,
    price: amount(b.price),
    status,
    sent,
    note:
      status === "submitted"
        ? "Waiting for the brand to review."
        : status === "viewed"
          ? shortlisted
            ? "You're shortlisted. The brand is choosing now."
            : `${brand} viewed your bid.`
          : status === "accepted"
            ? "The brand picked your bid."
            : status === "rejected"
              ? "Not selected this time. The brand went with another creator."
              : status === "withdrawn"
                ? "You withdrew this bid."
                : "",
    postDate: deliveryDays ? addDaysIso(sent, deliveryDays) : j?.deadline || day(sent),
    views: b.expectedViews == null ? null : Number(b.expectedViews),
    why: message,
  };
  if (!j && camp) {
    const mj = mapJob(camp);
    out.brand = mj.brand;
    out.title = mj.title;
    out.platform = mj.platform;
    out.format = mj.format;
  } else if (!j) {
    out.brand = nameOf(b.brand, "Brand");
    out.title = String(b.campaignTitle || b.title || "Collab");
    out.platform = platformOf(b.platform);
    out.format = formatOf(b.deliverables, String(b.platform || ""));
  }
  if (status === "withdrawn") {
    out.by = "you";
    out.at = isoOr(b.updatedAt, sent);
  }
  if (status === "viewed" && shortlisted) out.shortlisted = true;
  return out;
}

export function mapOrder(o) {
  const camp = o.campaign && typeof o.campaign === "object" ? o.campaign : {};
  const brand = nameOf(o.brand || camp.brand, "Brand");
  const status = String(o.status || "");
  const deliverablesTxt = o.deliverables ?? camp.deliverables ?? o.package?.deliverables;
  const platform = platformOf(o.platform ?? camp.platform ?? o.package?.platform);
  const created = isoOr(o.createdAt, nowIso());
  const funded = isoOr(o.fundedAt || o.paidAt, created);
  const due =
    day(o.dueAt || o.deadline || o.dueDate || camp.closesAt) ||
    addDaysIso(created, Number(o.deliveryDays) || 7);
  const stage = stageOf(status);
  /* manual payouts: approved = Linkloom's payout pending; paid only once released / completed */
  const payStatus = String(o.paymentStatus || "").toLowerCase();
  const released = payStatus === "released" || /completed|released|paid_out/.test(status.toLowerCase());
  const a = {
    id: String(o.id),
    job: idOf(o.campaign) || "",
    brand,
    title: String(o.title || camp.title || o.package?.title || "Order"),
    platform,
    format: formatOf(deliverablesTxt, String(platform)),
    price: amount(o.price ?? o.amount ?? o.total),
    stage,
    pay: released ? "released" : "escrow",
    due,
    uploads: [],
    deliverables: listOf(typeof deliverablesTxt === "string" ? deliverablesTxt : ""),
    thread: "",
    revisionsIncluded: Number(o.revisionsIncluded ?? o.revisionsAllowed ?? 1) || 1,
    brief: String(o.brief || camp.brief || ""),
    usage: usageText(o.usageRights ?? camp.usageRights),
    languages: [],
    accepted: created,
    funded,
    draftDue: due,
    log: [
      { at: created, kind: "accepted" },
      { at: funded, kind: "funded" },
    ],
  };
  /* not paid into escrow yet: the backend refuses uploads until it is, so the creator waits instead of seeing the upload box */
  const allowed = Array.isArray(o.allowedActions) ? o.allowedActions.join(" ").toLowerCase() : "";
  const sl = status.toLowerCase();
  const waitingPay = /unpaid|await|pending_pay|payment_pending|to_pay/.test(sl);
  const paidIn =
    !waitingPay &&
    (!!(o.fundedAt || o.paidAt || o.escrowFundedAt) ||
      /funded|escrow|progress|started|active|paid/.test(sl) ||
      /submit|deliver/.test(allowed));
  if (!paidIn && (stage === "kickoff" || stage === "in_progress")) {
    a.stage = "kickoff";
    a.awaitingPay = true;
    a.log = [{ at: created, kind: "accepted" }];
  }
  if (stage === "revision") {
    a.revision = String(o.revisionFeedback || o.lastRevision || "");
    a.revisionAt = isoOr(o.updatedAt, created);
    a.log.push({ at: a.revisionAt, kind: "revision" });
  }
  if (stage === "approved") a.log.push({ at: isoOr(o.approvedAt || o.updatedAt, created), kind: "approved" });
  a.allowed = Array.isArray(o.allowedActions) ? o.allowedActions : [];
  a.brandId = idOf(o.brand || camp.brand);
  a.logo = logoOf(o.brand) || logoOf(camp.brand);
  a.status = status;
  return a;
}

export function mapMessage(m) {
  const att = m.attachment;
  const text =
    String(m.text || "") || (att ? (att.contentType.startsWith("image/") ? "📎 Image" : "📎 File") : "");
  const out = { from: m.fromMe ? "me" : "brand", at: isoOr(m.sentAt, nowIso()), text };
  if (m.fromMe) out.status = "delivered";
  if (att) out.attachment = att;
  out.id = String(m.id || "");
  return out;
}

function mapThread(c, active) {
  const party = c.withParty || {};
  const brand = nameOf(party, "Brand");
  const brandId = idOf(party);
  const a = active.find(x => x.brandId === brandId);
  const t = {
    id: String(c.id),
    brand,
    bi: initialsOf(brand),
    logo: logoOf(party),
    tone: toneOf(brand),
    job: a?.id || "",
    unread: Number(c.unread) || 0,
    msgs: [],
  };
  const last = c.lastMessage;
  if (last && (last.text || last.hasAttachment))
    t.msgs.push({
      from: last.fromMe ? "me" : "brand",
      at: isoOr(last.sentAt, isoOr(c.updatedAt, nowIso())),
      text: String(last.text || "📎 Attachment"),
      ...(last.fromMe ? { status: "delivered" } : {}),
    });
  t.loaded = false;
  t.image = String(party.image || "");
  t.brandId = brandId;
  if (a) a.thread = t.id;
  return t;
}

const NOTIF_GO = {
  kyc_verified: () => "#kyc",
  kyc_rejected: () => "#kyc",
  kyc_reminder: () => "#kyc", // an admin asked the creator to verify (Super Admin, Accounts)
  new_message: d => (d.conversationId ? "#chat-" + d.conversationId : "#messages"),
  bid_selected: () => "#bids",
  bid_rejected: () => "#bids",
  offer_received: () => "#bids", // open direct offers are listed at the top of My bids
  order_created: d => (d.orderId ? "#work-" + d.orderId : "#active"),
  revision_requested: d => (d.orderId ? "#work-" + d.orderId : "#active"),
  order_approved: () => "#earnings",
  pitch_declined: d => (d.brandId ? "#brand-" + d.brandId : "#jobs"),
  support_reply: d => (d.ticketId ? "#support-" + d.ticketId : "#support"),
  support_resolved: d => (d.ticketId ? "#support-" + d.ticketId : "#support"),
};

/** Bid replies by notification type, so the bell says what happened in plain words.
    TODO(backend): record brand view/shortlist/decline on bids and send a notification the same day. */
const BID_REPLY = {
  bid_viewed: "viewed",
  bid_seen: "viewed",
  bid_shortlisted: "shortlisted",
  bid_rejected: "declined",
  bid_declined: "declined",
  bid_not_selected: "declined",
  bid_selected: "accepted",
  bid_accepted: "accepted",
  bid_hired: "accepted",
};

/** The brand and brief a bid notification is about, from its data or from what is already loaded. */
function bidContext(d) {
  const s = store?.s;
  const jobId = String(d.campaignId || idOf(d.campaign) || "");
  const bid = s?.bids.find(b => b.id === String(d.bidId || "") || (!!jobId && b.job === jobId));
  const job = s?.jobs.find(j => j.id === (jobId || bid?.job));
  return {
    brand: nameOf(d.brandName || d.brand, "") || job?.brand || bid?.brand || "",
    title: String(d.campaignTitle || d.briefTitle || "") || job?.title || bid?.title || "",
  };
}

/* with no document step (flags.js CREATOR_KYC) a reminder to verify documents is hidden; approved / not approved
   still come through (they are about the account) */
const kycShown = n => CREATOR_KYC || String((n && n.type) || "") !== "kyc_reminder";

export function mapNotification(n) {
  const data = n.data || {};
  const type = String(n.type || "");
  let go =
    NOTIF_GO[type]?.(data) ||
    (data.orderId ? "#work-" + data.orderId : data.campaignId ? "#job-" + data.campaignId : "#home");
  let text = String(n.title || n.text || n.body || "Update");
  if (!CREATOR_KYC && type === "kyc_verified") {
    /* before brands come onto Linkloom (flags.js) there are no collabs yet: say when, and open Home's welcome */
    const live = brandsLive(new Date());
    text = live
      ? "You're approved. Collabs are open now."
      : `You're approved. Brands join Linkloom on ${BRANDS_LIVE_DAY}.`;
    go = live ? "#jobs" : "#home";
  } else if (!CREATOR_KYC && type === "kyc_rejected") {
    text = "Your account isn't approved yet. Write to support@linkloom.in and our team will help.";
    go = "#home";
  }
  const reply = BID_REPLY[type];
  if (reply) {
    const { brand, title } = bidContext(data);
    go = "#bids";
    if (reply === "viewed") text = `${brand || "A brand"} viewed your bid${title ? ` for ${title}` : ""}`;
    else if (reply === "shortlisted") text = `You're shortlisted${title ? ` for ${title}` : ""}`;
    else if (reply === "declined") text = `Not selected this time${title ? ` · ${title}` : ""}`;
    else if (kycOwedFor(store?.s.kyc)) {
      text = KYC_AFTER_ACCEPT;
      go = "#kyc";
    } else text = `${brand || "The brand"} accepted your bid${title ? ` for ${title}` : ""}`;
  }
  return {
    id: String(n.id),
    at: isoOr(n.createdAt || n.at, nowIso()),
    text,
    go,
    read: !!n.read,
  };
}

export function mapKyc(k, prev) {
  const steps = k.steps || {};
  const pan = steps.pan || {},
    id = steps.id || {},
    bank = steps.bank || {};
  const ID_NAME = {
    aadhaar: "Aadhaar",
    passport: "Passport",
    voter_id: "Voter ID",
    driving_licence: "Driving licence",
  };
  const status = KYC_STATUS[String(k.status || "not_started")] || "not_started";
  /* How long the review should take, when the API says (#kyc and Home show "about 2 h left"; else "within 2 hours").
     TODO(backend): automatic PAN check; expose an ETA on GET /v1/kyc/. */
  const etaAt = [k.reviewEtaAt, k.etaAt, k.estimatedCompletionAt, k.eta].find(
    v => typeof v === "string" && Number.isFinite(Date.parse(v)),
  );
  const etaMin = Number(k.etaMinutes ?? k.reviewEtaMinutes);
  const reviewEtaAt =
    status !== "under_review"
      ? undefined
      : etaAt || (etaMin > 0 ? new Date(Date.now() + etaMin * 60000).toISOString() : undefined);
  return {
    ...prev,
    ...{ reviewEtaAt },
    status,
    pan: pan.done ? `•••••${String(pan.panLast4 || "").padStart(4, "•")}` : "",
    panName: String(pan.nameOnPan || ""),
    idType: ID_NAME[String(id.idType || "")] || prev.idType || "Aadhaar",
    idDone: !!id.done,
    idMasked: id.done ? "Uploaded" : undefined,
    payoutMethod: "bank",
    bank: {
      acc: bank.done ? `••••${bank.accountLast4 || ""}` : "",
      ifsc: String(bank.ifsc || ""),
      holder: String(bank.accountHolderName || ""),
    },
    note: String(k.rejectionReason || ""),
    submittedAt: k.submittedAt || undefined,
    selfie: true,
    gstDone: true,
    fix: status === "action_needed" ? ["pan", "id", "payout"] : null,
    ...{ steps: { pan: !!pan.done, id: !!id.done, bank: !!bank.done } },
  };
}

/** The creator's platforms exactly as the server has them, which is also what brands get. Today GET /v1/creators/me/
    carries primaryPlatform and followerCount (the brand's #creator-<id> reads the same two); a `platforms` object
    ({ instagram, youtube } with handle, url, followers, avgViews, er) is read as soon as the backend sends one.
    TODO(backend): store each platform's handle, link, followers, average views and engagement on /v1/creators/me/
    (PATCH `instagram` / `youtube` as in docs/api/openapi.yaml PlatformUpdate) and return them to brands too. */
function serverPlatforms(c) {
  const out = {};
  const updated = day(c.updatedAt) || todayIst();
  const given = c.platforms && typeof c.platforms === "object" ? c.platforms : {};

  for (const key of ["instagram", "youtube"]) {
    const p = given[key];
    if (!p || typeof p !== "object") continue;
    const handle = String(p.handle || "");
    const followers = Number(p.followersCount ?? p.followers ?? p.followerCount) || 0;
    if (!handle && !followers) continue;
    out[key] = {
      handle: handle && !handle.startsWith("@") && key === "instagram" ? "@" + handle : handle,
      url: String(p.url || ""),
      followers,
      avgViews: Number(p.avgViews) || 0,
      er: Number(p.engagementRate ?? p.er) || 0,
      updated: day(p.updated || p.updatedAt) || updated,
      source: String(p.source || "Self-reported"),
    };
  }
  const primary = platformOf(c.primaryPlatform);
  const followers = Number(c.followerCount) || 0;
  if (out[primary]) {
    if (!out[primary].followers && followers) out[primary].followers = followers;
  } else if (followers)
    out[primary] = { handle: "", url: "", followers, avgViews: 0, er: 0, updated, source: "Self-reported" };
  return out;
}

/** Profile fields brands see come from the server only (C6). Private details the backend has no field for yet
    (date of birth, gender) and portfolio links still come from the device until it does. */
const tenDigits = v => {
  const d = String(v || "").replace(/\D/g, "");
  return (d.length === 12 && d.startsWith("91") ? d.slice(2) : d).slice(-10);
};

function mapMe(c, user, x, prev) {
  const [city, region] = splitLocation(c.location);
  const name = String(c.displayName || user?.fullName || prev.name || "Creator");
  const platforms = serverPlatforms(c);
  const handle =
    platforms.instagram?.handle ||
    platforms.youtube?.handle ||
    (c.slug ? "@" + String(c.slug).replace(/-[a-z0-9]{6}$/, "") : "");
  const portfolio = Array.isArray(c.portfolio)
    ? c.portfolio.map(w => ({
        title: String(w.title || "Work"),
        url: String(w.url || ""),
        platform: /instagram\.com/i.test(String(w.url))
          ? "instagram"
          : /youtube\.com|youtu\.be/i.test(String(w.url))
            ? "youtube"
            : "web",
        format: String(w.format || ""),
        ...(w.views ? { views: Number(w.views) || 0 } : {}),
      }))
    : x.portfolio || prev.portfolio;
  return {
    ...prev,
    name,
    handle,
    city,
    region,
    dob: String(c.dob || c.dateOfBirth || x.dob || ""),
    gender: genderLabel(c.gender) || String(x.gender || ""),
    languages: Array.isArray(c.languages) ? c.languages : [],
    categories: Array.isArray(c.categories) ? c.categories : prev.categories,
    bio: String(c.bio ?? prev.bio),
    photo: c.avatarUrl || null,
    /* the UPI ID payouts go to: the server's when it stores one, else the copy kept on this device (see saveProfile) */
    upi: String(c.upiId || x.upiId || ""),
    /* required mobile number: the account's, else the creator profile's, else the copy kept on this device */
    mobile: tenDigits((user && user.phone) || c.phone || c.mobile || x.phone),
    platforms,
    portfolio,
  };
}

/** The lowest active package is the starting price brands see ("From ₹X per Reel"); `startingPrice` alone is read
    when there are no packages. null = none set. */
function mapStartPrice(pkgs, startingPrice, primary) {
  const list = (Array.isArray(pkgs) ? pkgs : [])
    .filter(p => p && p.active !== false && amount(p.price) > 0)
    .sort((a, b) => amount(a.price) - amount(b.price));
  const p = list[0];
  if (p)
    return {
      id: String(p.id || ""),
      format: formatOf(p.deliverables || p.title, String(p.platform || "")),
      platform: platformOf(p.platform),
      price: amount(p.price),
      deliveryDays: Number(p.deliveryDays) || 0,
    };
  const sp = amount(startingPrice);
  if (!sp) return null;
  const plat = platformOf(primary);
  return {
    id: "",
    format: plat === "youtube" ? "Video" : "Reel",
    platform: plat,
    price: sp,
    deliveryDays: 0,
  };
}

/** Reads the creator's packages; leaves the price as it was when the list can't be read. */
async function loadStartPrice() {
  const pkgs = await apiAll("/v1/creators/me/packages/").catch(() => null);
  if (!pkgs) return;
  store.set(s => {
    s.me.startPrice = mapStartPrice(pkgs, null, null) || s.me.startPrice || null;
  }, "profile-live");
}

/* ---------- loading ---------- */

let store;
let creatorId = "";
let userId = "";
/** The fields the last GET /v1/creators/me/ returned: a profile field is only sent back when the server has it. */
let serverKeys = new Set();
/** Fields the server refused on PATCH this visit (unknown or read-only), so they are not sent again. */
const refused = new Set();
const ex = () => extras("creator", userId || "anon");

/* Gender as the API keeps it: a fixed code, so the Super admin and the brands' filter get clean values. Setup and Edit
   profile show the labels (setup-kit GENDERS). */
export const GENDER_CODE = {
  Woman: "female",
  Man: "male",
  "Non-binary": "non_binary",
  "Another identity": "other",
  "Prefer not to say": "prefer_not_to_say",
};
const genderLabel = v => {
  const s = String(v || "");
  return Object.keys(GENDER_CODE).find(k => GENDER_CODE[k] === s || k === s) || "";
};

/** Device copies of profile fields brands see, written by earlier builds (C6). They are never shown any more; a copy is
    removed only once the server holds that field, so nothing is lost while the backend has no field for it.
    TODO(backend): store languages and platform handles on /v1/creators/me/, then send these copies up once. */
function dropRetiredExtras(cme) {
  const x = ex().get();
  const filled = v =>
    (Array.isArray(v) ? v.length > 0 : v != null && v !== "" && typeof v !== "object") ||
    (!!v && typeof v === "object" && Object.keys(v).length > 0);
  const held = {
    languages: filled(cme.languages),
    region: filled(cme.location),
    platforms: filled(cme.platforms),
  };
  const drop = DEVICE_ONLY_RETIRED.filter(k => k in x && held[k]);
  if (!drop.length) return;
  const keep = { ...x };
  drop.forEach(k => delete keep[k]);
  try {
    localStorage.setItem(`ll-extra-creator-${userId || "anon"}`, JSON.stringify(keep));
  } catch {
    /* storage blocked: nothing to clean */
  }
}

/** Reads the profile back from the server, so the screen shows exactly what brands see. */
/* What this device kept while the server had no field for it (date of birth, gender, Selected work, UPI ID, mobile)
   goes up once the server has the field and it's still empty there, so nobody has to save their profile again for
   the Super admin and brands to see it. Once a visit, in the background. */
let copiesSent = false;
async function sendDeviceCopies(cme, x, user) {
  if (copiesSent) return;
  copiesSent = true;
  const phone = tenDigits(x.phone);
  const body = copiesToSend(cme, [
    [["dateOfBirth", "dob"], x.dob || ""],
    ["gender", GENDER_CODE[x.gender] || ""],
    ["portfolio", portfolioOut(x.portfolio)],
    ["upiId", String(x.upiId || "").trim()],
    ["phone", phone && !(user && user.phone) ? "+91" + phone : ""],
  ]);
  if (!Object.keys(body).length) return;
  const saved = await patchWhatFits("/v1/creators/me/", body);
  if (saved.length) await refreshProfile().catch(() => undefined);
}

/** Selected work as the API takes it. */
const portfolioOut = list =>
  (Array.isArray(list) ? list : []).map(w => ({
    title: String(w.title || ""),
    url: /^https?:/i.test(w.url) ? w.url : "https://" + w.url,
    platform: w.platform || "web",
  }));

async function refreshProfile() {
  const cme = await api("/v1/creators/me/");
  serverKeys = new Set(Object.keys(cme || {}));
  store.set(s => {
    s.me = mapMe(cme || {}, storedUser(), ex().get(), s.me);
  }, "profile-live");
}

/** Loads only what a signed-out visitor may see. */
export async function loadGuest(st) {
  store = st;
  const camps = await apiAll("/v1/campaigns/", { auth: false }).catch(() => []);
  st.set(s => {
    s.jobs = camps.map(c => mapJob(c));
  }, "live-loaded");
}

/** Everything for a signed-in creator. Returns the user so the session can route (onboarding, wrong role). */
export async function loadCreator(st) {
  store = st;
  /* Everything is asked for at once: the account check no longer holds the other requests back. */
  const me = fetchMe();
  const errors = [];
  /* The reviews need the creator's profile id. It is remembered from the last visit so they can load alongside the rest. */
  const knownUser = storedUser()?.id || "";
  const knownCreator = knownUser ? extras("creator", knownUser).get().creatorId || "" : "";
  const loadReviews = id => settle(apiAll(`/v1/creators/${id}/reviews/`, {}, 50), [], "reviews", errors); // needs a token since 2026-11-12
  const earlyReviews = knownCreator ? loadReviews(knownCreator) : null;
  const wave = Promise.all([
    settle(api("/v1/creators/me/"), {}, "profile", errors),
    settle(api("/v1/kyc/"), null, "kyc", errors),
    settle(apiAll("/v1/campaigns/"), [], "jobs", errors),
    settle(apiAll("/v1/creators/me/bids/"), [], "bids", errors),
    settle(apiAll("/v1/creators/me/orders/"), [], "orders", errors),
    settle(apiAll("/v1/conversations/"), [], "messages", errors),
    settle(apiAll("/v1/notifications/", {}, 100), [], "notifications", errors),
    settle(api("/v1/creators/me/earnings/"), null, "earnings", errors),
  ]);
  const user = await me;
  userId = user.id;
  if (user.role === "brand") return user; // the session sends a brand account to its own dashboard
  const [cme, kyc, camps, myBids, orders, convs, notifs, earnings] = await wave;
  creatorId = String(cme.id || "");
  serverKeys = new Set(Object.keys(cme));
  dropRetiredExtras(cme);
  const x = ex().get();
  if (creatorId && creatorId !== knownCreator) extras("creator", userId).set({ creatorId });
  const reviews = !creatorId
    ? []
    : earlyReviews && creatorId === knownCreator
      ? await earlyReviews
      : await loadReviews(creatorId);

  st.set(s => {
    s.session.signedIn = true;
    s.session.email = String(user.email || "");
    s.session.mobile = user.phone ? maskPhone(String(user.phone)) : "";
    /* email-only app: only older SMS-code accounts have a phone and no email */
    s.session.method = user.phone && !user.email ? "mobile" : "email";
    s.session.firstLogin = !!user.needsOnboarding;
    s.me = mapMe(cme, user, x, s.me);
    if (s.me.mobile) s.session.mobile = maskPhone(s.me.mobile);
    s.me.startPrice = mapStartPrice(cme.packages, cme.startingPrice, cme.primaryPlatform);
    if (kyc) s.kyc = mapKyc(kyc, s.kyc);
    else if (user.kycStatus) s.kyc.status = KYC_STATUS[user.kycStatus] || "not_started";
    s.jobs = camps.map(c => mapJob(c, s.me));
    /* /creators/me/bids/ (since 2026-11-12; /creators/me/campaigns/ is the old name) lists the creator's bids, each with its
       campaign; some builds nest the bid instead */
    s.bids = myBids
      .map(r =>
        r.price !== undefined ? r : r.myBid || r.bid ? { ...(r.myBid || r.bid), campaign: r } : null,
      )
      .filter(r => !!r)
      .map(b => mapBid(b, s.jobs));
    s.active = orders.map(mapOrder);
    s.threads = convs.map(c => mapThread(c, s.active));
    s.notifications = notifs.filter(kycShown).map(mapNotification);
    s.me.totalBids = s.bids.length;
    s.me.completedJobs = s.active.filter(a => a.stage === "approved").length;
    s.me.reviews = reviews.map(r => ({
      brand: nameOf(r.brand || r.author, "Brand"),
      rating: Number(r.stars ?? r.rating) || 0,
      text: String(r.text || ""),
    }));
    s.saved = x.saved || [];
    s.hiddenJobs = x.hiddenJobs || [];
    applyEarnings(s, earnings);
  }, "live-loaded");
  if (errors.length) console.warn("Some sections could not load:", errors.join(", "));
  void loadStartPrice();
  void sendDeviceCopies(cme, x, user);
  startLive();
  wireLive();
  return user;
}

function maskPhone(p) {
  const d = p.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 2)}•••••${d.slice(7)}` : p;
}

/** Earnings: the ledger is the approved orders; withdrawals stay hidden while payouts are off. */
function applyEarnings(s, e) {
  const approved = s.active.filter(a => a.pay === "released");
  s.ledger = approved.map(a => ({
    id: "l-" + a.id,
    date: day(a.log.find(l => l.kind === "approved")?.at || a.funded),
    brand: a.brand,
    job: a.title,
    amount: a.price,
    status: "paid",
  }));
  const payouts = !!e?.payoutsEnabled;
  s.payoutsEnabled = payouts;
  s.earningsSummary = e
    ? {
        inEscrow: amount(e.inEscrow),
        earned: amount(e.earned),
        tds: amount(e.tdsDeducted),
        ordersInEscrow: Number(e.ordersInEscrow) || 0,
        ordersEarned: Number(e.ordersEarned) || 0,
      }
    : null;
  s.readyToWithdraw = payouts ? amount(e?.earned) : 0;
  s.withdrawals = [];
  s.payoutMethods = [];
}

let wired = false;
function wireLive() {
  if (wired) return;
  wired = true;
  onLive(e => {
    if (e.event === "connected") {
      void refreshSoft();
      return;
    }
    if (e.event === "new_message") {
      const m = mapMessage(e.message);
      store.set(s => {
        const t = s.threads.find(x => x.id === e.conversationId);
        if (!t) {
          void refreshThreads();
          return;
        }
        const id = m.id;
        if (id && t.msgs.some(x => x.id === id)) return;
        /* the echo of a message this tab just sent: match it to the one already on screen */
        if (m.from === "me") {
          const mine = t.msgs.find(x => x.from === "me" && !x.id && x.text === m.text);
          if (mine) {
            mine.id = id;
            return;
          }
        }
        t.msgs.push(m);
        if (m.from !== "me") t.unread += 1;
      }, "chat-live");
      return;
    }
    if (e.event === "notification" && kycShown(e.notification)) {
      const n = mapNotification(e.notification);
      store.set(s => {
        if (!s.notifications.some(x => x.id === n.id)) s.notifications.unshift(n);
      }, "notif-live");
      const t = e.notification.type;
      if (t === "kyc_verified" || t === "kyc_rejected") void refreshKyc();
      else void refreshSoft();
    }
  });
}

/* ---------- refreshes ---------- */

export async function refreshKyc() {
  const k = await api("/v1/kyc/");
  store.set(s => {
    s.kyc = mapKyc(k, s.kyc);
  }, "kyc-live");
}

async function refreshThreads() {
  const convs = await apiAll("/v1/conversations/");
  store.set(s => {
    const old = new Map(s.threads.map(t => [t.id, t]));
    s.threads = convs.map(c => {
      const t = mapThread(c, s.active);
      const o = old.get(t.id);
      if (o?.loaded) {
        t.msgs = o.msgs;
        t.loaded = true;
      }
      return t;
    });
  }, "chat-live");
}

/** Bids, orders and notifications: the slices other people change. */
export async function refreshSoft() {
  const [camps, myBids, orders, notifs] = await Promise.all([
    apiAll("/v1/campaigns/").catch(() => null),
    apiAll("/v1/creators/me/bids/").catch(() => null),
    apiAll("/v1/creators/me/orders/").catch(() => null),
    apiAll("/v1/notifications/", {}, 100).catch(() => null),
  ]);
  store.set(s => {
    if (camps) s.jobs = camps.map(c => mapJob(c, s.me)); // briefs posted (or approved) since the page loaded
    if (myBids)
      s.bids = myBids
        .map(r =>
          r.price !== undefined ? r : r.myBid || r.bid ? { ...(r.myBid || r.bid), campaign: r } : null,
        )
        .filter(r => !!r)
        .map(b => mapBid(b, s.jobs));
    if (orders) {
      const threads = new Map(s.active.map(a => [a.id, a.thread]));
      s.active = orders.map(o => {
        const a = mapOrder(o);
        a.thread = threads.get(a.id) || s.threads.find(t => t.job === a.id)?.id || "";
        return a;
      });
    }
    if (notifs) s.notifications = notifs.filter(kycShown).map(mapNotification);
  }, "live-refresh");
  void refreshThreads().catch(() => undefined);
}

/* ---------- actions ---------- */

/** Wording for an error a screen shows inline. */
export function errorText(e) {
  if (e instanceof ApiError) {
    if (e.code === "KYC_REQUIRED")
      return CREATOR_KYC
        ? "Verify your ID first. Your draft is saved."
        : "We couldn't send this yet. Write to support@linkloom.in and our team will sort it out. Your draft is saved.";
    return e.message;
  }
  return "Something went wrong. Please try again.";
}

export const isKycRequired = e => e instanceof ApiError && e.code === "KYC_REQUIRED";

/** A brand's public profile as creators see it, with this creator's pitch to it (one per brand, edited at most once). */

function mapBrandPitch(p) {
  if (!p || typeof p !== "object" || !p.id) return null;
  const camp = p.campaign && typeof p.campaign === "object" ? p.campaign : null;
  const st = String(p.status || "sent").toLowerCase();
  const edits = Number(p.editCount) || 0;
  const status = /declin/.test(st) ? "declined" : edits > 0 || /edit/.test(st) ? "edited" : "sent";
  return {
    id: String(p.id),
    campaignId: camp ? String(camp.id) : p.campaignId ? String(p.campaignId) : null,
    campaignTitle: camp ? String(camp.title || "") : "",
    message: String(p.message || ""),
    links: (Array.isArray(p.links) ? p.links : []).map(String).filter(Boolean),
    status,
    canEdit: p.canEdit !== undefined ? !!p.canEdit : edits === 0 && status !== "declined",
    createdAt: isoOr(p.createdAt, nowIso()),
    editedAt: p.editedAt ? isoOr(p.editedAt, nowIso()) : "",
  };
}

export function mapBrandProfile(b) {
  const briefs = Array.isArray(b.openBriefs) ? b.openBriefs : Array.isArray(b.campaigns) ? b.campaigns : [];
  const myPitch = mapBrandPitch(b.myPitch);
  return {
    id: String(b.id),
    name: String(b.name || b.brandName || "Brand"),
    logoUrl: String(b.logoUrl || b.logo || ""),
    industry: String(b.industry || ""),
    website: String(b.website || ""),
    location: String(b.location || [b.city, b.state].filter(Boolean).join(", ") || ""),
    about: String(b.about || b.bio || b.description || ""),
    openBriefs: briefs.map(c => ({
      id: String(c.id),
      title: String(c.title || "Collab"),
      platform: String(platformOf(c.platform)),
      closesAt: day(c.closesAt) || "",
    })),
    myPitch,
    canPitch: b.canPitch !== undefined ? !!b.canPitch : !myPitch,
    pitchBlockedUntil: b.pitchBlockedUntil ? String(b.pitchBlockedUntil) : "",
    blockedReason: String(b.pitchBlockedReason || b.cannotPitchReason || b.canPitchReason || ""),
    pitchingOn: "canPitch" in b || "myPitch" in b,
  };
}

/** Pitching isn't on the server yet: the screen says it opens soon instead of an error. */
export const PITCHING_OFF = "PITCHING_OFF";
const pitchCall = async f => {
  try {
    return await f();
  } catch (e) {
    if (
      e instanceof ApiError &&
      (e.status === 404 || e.status === 405 || e.status === 501) &&
      !/BRIEF|NOT_THIS/.test(e.code || "")
    )
      throw new ApiError(e.status, "Pitching opens soon.", PITCHING_OFF);
    throw e;
  }
};

export const creatorApi = {
  PITCHING_OFF,
  async brandProfile(id) {
    return mapBrandProfile(await api(`/v1/brands/${id}/`));
  },
  async sendPitch(brandId, p) {
    const r = await pitchCall(() =>
      api(`/v1/brands/${brandId}/pitches/`, {
        method: "POST",
        body: { ...(p.campaignId ? { campaignId: p.campaignId } : {}), message: p.message, links: p.links },
      }),
    );
    return mapBrandPitch(r);
  },
  async editPitch(id, p) {
    const r = await pitchCall(() =>
      api(`/v1/pitches/${id}/`, {
        method: "PATCH",
        body: { campaignId: p.campaignId, message: p.message, links: p.links },
      }),
    );
    return mapBrandPitch(r);
  },
  errorText,
  async placeBid(jobId, p) {
    const days = Math.max(1, daysUntil(p.postDate));
    const message = p.links.length ? `${p.why}\n\nSimilar work:\n${p.links.join("\n")}` : p.why;
    const body = { price: p.price, message, deliveryDays: days };
    if (p.views) body.expectedViews = p.views;
    const r = await api(`/v1/campaigns/${jobId}/bids/`, { method: "POST", body });
    const b = mapBid({ ...r, campaign: r.campaign || jobId }, store.s.jobs);
    b.postDate = p.postDate;
    b.links = p.links;
    b.why = p.why;
    return b;
  },

  async withdrawBid(bid) {
    await api(`/v1/campaigns/${bid.job}/bids/${bid.id}/withdraw/`, { method: "POST" });
  },

  async reviewOrder(orderId, stars, text) {
    await api(`/v1/orders/${orderId}/review/`, { method: "POST", body: { stars, text } });
  },

  /** One brief by id, added to the list so job detail can show it. */
  async fetchJob(id) {
    const c = await api(`/v1/campaigns/${id}/`);
    store.set(s => {
      const j = mapJob(c, s.me);
      s.jobs = s.jobs.filter(x => x.id !== j.id).concat(j);
    }, "live-refresh");
  },

  /* jobs: saved and hidden are kept per account on this device */
  saveJobs(saved, hidden) {
    ex().set({ saved, hiddenJobs: hidden });
  },

  /* messages */
  async loadThread(threadId) {
    const msgs = await apiAll(`/v1/conversations/${threadId}/messages/`, {}, 300);
    store.set(s => {
      const t = s.threads.find(x => x.id === threadId);
      if (!t) return;
      t.msgs = msgs.map(mapMessage).reverse();
      t.loaded = true;
    }, "chat-loaded");
  },

  async sendMessage(threadId, text, file) {
    let attachmentUploadId;
    if (file) attachmentUploadId = (await uploadFile("chat_attachment", file)).id;
    const r = await api(`/v1/conversations/${threadId}/messages/`, {
      method: "POST",
      body: { ...(text ? { text } : {}), ...(attachmentUploadId ? { attachmentUploadId } : {}) },
    });
    return mapMessage({ ...r, fromMe: true });
  },

  async markRead(threadId) {
    await api(`/v1/conversations/${threadId}/read/`, { method: "POST" });
  },

  async openThreadWithBrand(brandId) {
    const r = await api("/v1/conversations/", { method: "POST", body: { brandId } });
    await refreshThreads();
    return String(r.id);
  },

  /* notifications */
  async readNotification(id) {
    await api(`/v1/notifications/${id}/read/`, { method: "PATCH" });
  },
  async readAllNotifications() {
    await api("/v1/notifications/read-all/", { method: "POST" });
  },

  /* work */
  async submitDeliverable(orderId, d) {
    let up = null;
    const body = {};
    if (d.file) {
      up = await uploadFile("deliverable", d.file);
      body.fileUploadId = up.id;
    } else if (d.url) body.contentUrl = d.url.startsWith("http") ? d.url : "https://" + d.url;
    if (d.note) body.note = d.note;
    await api(`/v1/orders/${orderId}/deliverables/`, { method: "POST", body });
    return up;
  },
  async refreshOrders() {
    await refreshSoft();
  },
  async orderAction(orderId, action, reason) {
    await api(`/v1/orders/${orderId}/${action}/`, { method: "POST", body: { reason } });
  },
  async offers() {
    return apiAll("/v1/creators/me/offers/");
  },
  async answerOffer(id, status) {
    await api(`/v1/creators/me/offers/${id}/`, { method: "PATCH", body: { status } });
    await refreshSoft();
  },

  /* profile */
  /** Saves to /v1/creators/me/ and reads the profile back, so the screen shows what brands will see (C6). Fields brands
      see are never kept on the device. Returns the ones the server has no place for yet, for the screen to say so.
      Platforms go as `instagram` / `youtube`: { handle, followersCount, avgViews, engagementRate (a percentage) }, or
      null to clear one. Any other key inside them is a 400. `followerCount` is derived by the server, so not sent. */
  async saveProfile(p) {
    if (p.extras) ex().set(p.extras);
    /* TODO(backend): store the creator's UPI ID (e.g. "upiId" on /v1/creators/me/, private to the creator and admins).
       Until GET /v1/creators/me/ returns that field it's kept on this device only, and the team can't see it. */
    if (p.upiId !== undefined) ex().set({ upiId: String(p.upiId || "").trim() });
    /* TODO(backend): store the mobile number ("phone" on /v1/creators/me/ or the account). Kept on this device too. */
    const phone = p.phone !== undefined ? tenDigits(p.phone) : undefined;
    if (phone !== undefined) ex().set({ phone });
    if (!serverKeys.size) await refreshProfile().catch(() => undefined);
    const core = {};
    if (p.name !== undefined) core.displayName = p.name.trim();
    if (p.bio !== undefined) core.bio = p.bio.trim();
    if (p.categories !== undefined) core.categories = p.categories;
    if (p.city !== undefined)
      core.location = [p.city.trim(), (p.region || "").trim()].filter(Boolean).join(", ");
    if (p.primaryPlatform) core.primaryPlatform = p.primaryPlatform;
    /* fields brands see that only some backend builds store: sent only when the server returned them */
    const wanted = {};
    if (p.languages !== undefined) wanted.languages = p.languages;
    if (p.upiId !== undefined) wanted.upiId = String(p.upiId || "").trim();
    if (phone !== undefined) wanted.phone = phone ? "+91" + phone : "";
    /* Date of birth (private: only the 18+ check and the age brands filter by), gender and Selected work used to stay
       on this device only, so nobody else ever saw them. Sent now whenever the server has a place for them.
       TODO(backend): dateOfBirth (YYYY-MM-DD, private), gender (code, see GENDER_CODE) and portfolio
       ([{ title, url, platform }]) on /v1/creators/me/; age and gender on the creator rows brands search. */
    const xs = p.extras || {};
    const named = (...names) => names.find(n => serverKeys.has(n)) || names[0];
    if (xs.dob !== undefined) wanted[named("dateOfBirth", "dob")] = xs.dob || null;
    if (xs.gender !== undefined) wanted.gender = GENDER_CODE[xs.gender] || "";
    if (xs.portfolio !== undefined) wanted.portfolio = portfolioOut(xs.portfolio);
    if (p.platforms) {
      /* a blank or zero number is sent as null ("not shared"), never as 0 */
      const count = n => {
        const v = Math.round(Number(n) || 0);
        return v > 0 ? v : null;
      };
      const rate = n => {
        const v = Number(String(n ?? "").replace("%", "")) || 0;
        return v > 0 ? Math.min(100, Math.round(v * 100) / 100) : null;
      };
      ["instagram", "youtube"].forEach(k => {
        const x = p.platforms?.[k];
        wanted[k] = x?.handle
          ? {
              handle: x.handle,
              followersCount: count(x.followers),
              avgViews: count(x.avgViews),
              engagementRate: rate(x.er),
            }
          : null;
      });
    }
    const has = k => (k === "instagram" || k === "youtube" ? serverKeys.has("platforms") : serverKeys.has(k));
    const ext = {};
    const unsaved = new Set();
    for (const [k, v] of Object.entries(wanted)) {
      if (has(k) && !refused.has(k)) ext[k] = v;
      else unsaved.add(k);
    }
    const patch = body => api("/v1/creators/me/", { method: "PATCH", body });
    if (Object.keys(ext).length) {
      try {
        await patch({ ...core, ...ext });
      } catch (e) {
        /* the server refused a field it does not take (yet): save the rest, and say what was left out */
        if (!(e instanceof ApiError) || e.status !== 400) throw e;
        const named = Object.keys(ext).filter(k => e.field(k));
        const blame = named.length
          ? named
          : /unknown|read.?only|not allowed/i.test(e.message)
            ? Object.keys(ext)
            : [];
        if (!blame.length) throw e;
        blame.forEach(k => {
          refused.add(k);
          unsaved.add(k);
          delete ext[k];
        });
        if (Object.keys(core).length + Object.keys(ext).length) await patch({ ...core, ...ext });
      }
    } else if (Object.keys(core).length) await patch(core);
    await refreshProfile();
    const words = new Set();
    unsaved.delete("upiId"); // kept on this device until the backend stores it; brands never see it anyway
    unsaved.delete("phone"); // same: private, kept on this device until the backend stores it
    unsaved.delete("dateOfBirth"); // private too: only the age check and the brands' age filter use it
    unsaved.delete("dob");
    if (!wanted.gender) unsaved.delete("gender"); // nothing chosen: nothing lost
    if (!(wanted.portfolio || []).length) unsaved.delete("portfolio");
    unsaved.forEach(k =>
      words.add(
        k === "languages"
          ? "languages"
          : k === "followerCount"
            ? "follower numbers"
            : k === "gender"
              ? "gender"
              : k === "portfolio"
                ? "Selected work"
                : "platform handles",
      ),
    );
    return { unsaved: [...words] };
  },
  /** Saves the starting price as the creator's package: updates the one shown, or creates it. Price in rupees. */
  async saveStartPrice(p) {
    const platform = p.format === "Video" || p.format === "Short" ? "youtube" : "instagram";
    const where = platform === "youtube" ? "YouTube" : "Instagram";
    const body = {
      title: `1 ${where} ${p.format}`,
      description: `Starting price for one ${where} ${p.format}.`,
      platform,
      deliverables: `1 ${p.format}`,
      price: Math.round(p.rupees * 100),
      deliveryDays: Math.round(p.deliveryDays),
      active: true,
    };
    const id = store.s.me.startPrice?.id;
    const saved = id
      ? await api(`/v1/creators/me/packages/${id}/`, { method: "PATCH", body })
      : await api("/v1/creators/me/packages/", { method: "POST", body });
    const now = mapStartPrice([{ ...body, ...(saved || {}) }], null, null);
    if (now) store.set(s => (s.me.startPrice = now), "profile-live");
    await loadStartPrice();
  },
  async uploadAvatar(file) {
    const r = await uploadFile("avatar", file);
    return r.url;
  },

  /* KYC */
  async kycPan(pan, nameOnPan) {
    const k = await api("/v1/kyc/pan/", { method: "PUT", body: { pan: pan.toUpperCase(), nameOnPan } });
    store.set(s => (s.kyc = mapKyc(k, s.kyc)), "kyc-live");
  },
  async kycId(idType, file) {
    const ID = {
      Aadhaar: "aadhaar",
      Passport: "passport",
      "Voter ID": "voter_id",
      "Driving licence": "driving_licence",
    };
    const up = await uploadFile("kyc_document", file);
    const k = await api("/v1/kyc/id/", {
      method: "PUT",
      body: { idType: ID[idType] || "aadhaar", uploadId: up.id },
    });
    store.set(s => (s.kyc = mapKyc(k, s.kyc)), "kyc-live");
  },
  async kycBank(accountHolderName, accountNumber, ifsc) {
    const k = await api("/v1/kyc/bank/", {
      method: "PUT",
      body: { accountHolderName, accountNumber: accountNumber.replace(/\s/g, ""), ifsc: ifsc.toUpperCase() },
    });
    store.set(s => (s.kyc = mapKyc(k, s.kyc)), "kyc-live");
  },
  async kycSubmit() {
    const k = await api("/v1/kyc/submit/", { method: "POST" });
    store.set(s => (s.kyc = mapKyc(k, s.kyc)), "kyc-live");
  },
};
