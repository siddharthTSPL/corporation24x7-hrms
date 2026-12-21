const { nowFrom } = require("../leave/common");
const { istTodayKey, keyToDate, dateToKey } = require("../../core/dateParser");
const { z, reject, sanitizeReason, dateLabel, pickDates, extractReason, L, MODEL, ask, actorOf, failed, sent, buildRequestTool } = require("./common");

const requestAsset = buildRequestTool({
  name: "request_asset",
  description: "Raises a request for a company asset such as a laptop, mouse or monitor after the user confirms.",
  kind: "asset",
  pattern: /\b(laptop|mouse|keyboard|monitor|headset|headphones?|charger|sim\s*card|mobile\s*phone|chair|id\s*card|docking\s*station|webcam)\b/i,
  itemAsk: ask("Kaunsa asset chahiye?", "Which asset do you need?", "कौन सा एसेट चाहिए?"),
});

const requestDocument = buildRequestTool({
  name: "request_document",
  description: "Raises a request to HR for a document such as a salary certificate or experience letter after the user confirms.",
  kind: "document",
  pattern: /\b((salary|experience|employment|bonafide|relieving)\s*(certificate|letter|slip)|address\s*proof(\s*letter)?|noc|form\s*16)\b/i,
  itemAsk: ask("Kaunsa document chahiye?", "Which document do you need?", "कौन सा दस्तावेज़ चाहिए?"),
});

const onDuty = {
  name: "apply_on_duty",
  description: "Raises an on-duty request (client visit, field work, official travel) for one or more dates after the user confirms.",
  roles: ["employee", "manager", "admin"],
  params: z.object({ startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), reason: z.string().max(300).optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: ["startDate", "reason"],
  askFor: {
    startDate: ask("Kis date ke liye on-duty chahiye?", "Which date is the on-duty for?", "किस तारीख के लिए ऑन-ड्यूटी चाहिए?"),
    reason: ask("Kaam/reason kya likhoon?", "What reason should I write?", "कारण क्या लिखूँ?"),
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const reason = extractReason(text, hint);
    return { ...pickDates(text, ctx), ...(reason ? { reason } : {}) };
  },
  validate: async (ctx, p) => {
    const reason = sanitizeReason(p.reason);
    if (p.dateInvalid || reason.length < 3) return reject("VALIDATION_FAILED", "Date ya reason sahi nahi hai.", "The date or reason isn't valid.", "तारीख या कारण सही नहीं है।");
    const startKey = p.startDate;
    const endKey = p.endDate || startKey;
    return { ok: true, data: { kind: "on_duty", startKey, endKey, reason, key: `on_duty:${startKey}:${endKey}` } };
  },
  confirmDetails: (ctx, p, lang, d) => ({
    title: L(lang, "On-duty request bhejni hai?", "Send this on-duty request?", "ऑन-ड्यूटी रिक्वेस्ट भेजनी है?"),
    details: [{ label: "Date", value: d.startKey === d.endKey ? dateLabel(d.startKey) : `${dateLabel(d.startKey)} - ${dateLabel(d.endKey)}` }, { label: "Reason", value: d.reason }],
  }),
  execute: async (ctx, p, deps) => {
    const create = deps.createServiceRequest || ((c, body) => require("../../../utils/serviceRequest.utils").createRequest(actorOf(c), body));
    const res = await create(ctx, deps.validated);
    return res.success ? { ok: true, data: {} } : failed(res.message);
  },
  format: (result, lang) => ({ text: sent(lang) }),
};

const HOURS_RE = /\b(\d{1,2}(?:\.\d)?)\s*(?:hours?|hrs?|ghante|ghanta|घंटे)/i;

const fileOvertime = async (ctx, body) => {
  const key = { employee: "user", manager: "manager", admin: "Admin" }[ctx.role];
  const doc = await require(`../../../Models/${key}.model`).findOne({ _id: ctx.userId, organisation_id: ctx.orgId });
  if (!doc) return { success: false, message: "Profile not found" };
  const req = { actor: { id: doc._id, recipientModel: MODEL[ctx.role], organisation_id: doc.organisation_id }, user: doc, body };
  let out = { success: false, message: "Overtime request failed" };
  let code = 200;
  const res = { status(c) { code = c; return this; }, json(b) { out = { ...b, success: code < 400 }; return this; } };
  try {
    await require("../../../controllers/overtime.controller").applyOvertime(req, res);
  } catch (err) {
    if (!err.statusCode) throw err;
    return { success: false, message: err.message };
  }
  return out;
};

const overtime = {
  name: "apply_overtime",
  description: "Files an overtime request for one date with the number of extra hours and a reason after the user confirms.",
  roles: ["employee", "manager", "admin"],
  params: z.object({ startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), hours: z.number().optional(), reason: z.string().max(300).optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: ["startDate", "hours", "reason"],
  askFor: {
    startDate: ask("Kis date ka overtime hai?", "Which date is the overtime for?", "किस तारीख का ओवरटाइम है?"),
    hours: ask("Kitne ghante? (jaise '2 hours')", "How many hours? (e.g. '2 hours')", "कितने घंटे? (जैसे '2 hours')"),
    reason: ask("Reason kya likhoon?", "What reason should I write?", "कारण क्या लिखूँ?"),
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const s = String(text || "");
    const hours = HOURS_RE.exec(s) || (hint && hint.asking === "hours" ? /^\s*(\d{1,2}(?:\.\d)?)\s*$/.exec(s) : null);
    const reason = extractReason(s, hint);
    const dates = pickDates(s.replace(HOURS_RE, " "), ctx, { single: true });
    const today = istTodayKey(nowFrom(ctx));
    if (/\bkal\b|कल/i.test(s) && dates.startDate > today) dates.startDate = dateToKey(new Date(keyToDate(today).getTime() - 86400000));
    return { ...dates, ...(hours ? { hours: Number(hours[1]) } : {}), ...(reason ? { reason } : {}) };
  },
  validate: async (ctx, p) => {
    const reason = sanitizeReason(p.reason);
    if (p.dateInvalid || reason.length < 3 || !(p.hours > 0 && p.hours <= 16)) return reject("VALIDATION_FAILED", "Date, ghante (0-16) ya reason sahi nahi hai.", "The date, hours (0-16) or reason isn't valid.", "तारीख, घंटे या कारण सही नहीं है।");
    return { ok: true, data: { date: p.startDate, hours: p.hours, reason, key: `overtime:${p.startDate}` } };
  },
  confirmDetails: (ctx, p, lang, d) => ({
    title: L(lang, "Overtime request bhejni hai?", "Send this overtime request?", "ओवरटाइम रिक्वेस्ट भेजनी है?"),
    details: [{ label: "Date", value: dateLabel(d.date) }, { label: "Hours", value: String(d.hours) }, { label: "Reason", value: d.reason }],
  }),
  execute: async (ctx, p, deps) => {
    const res = await (deps.fileOvertime || fileOvertime)(ctx, deps.validated);
    return res.success ? { ok: true, data: {} } : failed(res.message);
  },
  format: (result, lang) => ({ text: sent(lang) }),
};

const ticketStatus = {
  name: "get_ticket_status",
  description: "Shows the status of the user's own support tickets, optionally for one ticket number.",
  roles: ["employee", "manager", "admin"],
  params: z.object({ ticketNumber: z.string().max(40).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text) => {
    const found = /\b(?:HRMS-)?(?:CMPL|SUGG|GRIV)-\d{4}-\d{4}\b/i.exec(String(text || ""));
    return found ? { ticketNumber: found[0].toUpperCase().replace(/^(?!HRMS-)/, "HRMS-") } : {};
  },
  validate: async () => ({ ok: true, data: {} }),
  execute: async (ctx, p, deps) => {
    const query = { organisation_id: ctx.orgId, submittedBy: ctx.userId, submitterModel: MODEL[ctx.role], type: { $in: ["complaint", "suggestion", "grievance"] }, isDeleted: { $ne: true }, ...(p.ticketNumber ? { ticketNumber: p.ticketNumber } : {}) };
    const list = deps.listTickets || ((q) => require("../../../Models/ticket.model").find(q).select("ticketNumber title status createdAt resolutionSummary rejectionReason").sort({ createdAt: -1 }).limit(5).lean());
    return { ok: true, data: { tickets: await list(query) } };
  },
  format: (result, lang) => {
    const { tickets } = result.data;
    if (!tickets.length) return { text: L(lang, "Aapka koi ticket nahi mila. Anonymous tickets yahan nahi dikhte.", "I found no tickets of yours. Anonymous tickets aren't shown here.", "आपका कोई टिकट नहीं मिला।") };
    return {
      text: L(lang, "Aapke tickets ka status:", "Status of your tickets:", "आपके टिकट की स्थिति:"),
      card: { type: "list", data: { title: "Tickets", items: tickets.map((t) => ({ title: t.title, subtitle: `${t.ticketNumber}${t.resolutionSummary || t.rejectionReason ? ` · ${t.resolutionSummary || t.rejectionReason}` : ""}`, badge: String(t.status).replace(/_/g, " ") })) } },
    };
  },
};

const pendingClaims = {
  name: "get_pending_claims",
  description: "Shows pending reimbursement claims with their bills so an approver can view each bill and approve or reject it.",
  roles: ["manager", "admin", "superadmin"],
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async (ctx) => ({ ok: true, data: { canDecide: require("../../config/rollout").getRollout().writeAllowed(ctx) } }),
  execute: async (ctx, p, deps) => ({ ok: true, data: { role: ctx.role, canDecide: deps.validated.canDecide } }),
  format: (result, lang) => ({
    text: L(lang, "Pending claims neeche hain. Approve karne se pehle bill kholkar dekhiye.", "Pending claims are below. Open the bill before approving.", "पेंडिंग क्लेम नीचे हैं। अप्रूव करने से पहले बिल खोलकर देखिए।"),
    card: { type: "claims_review", data: result.data },
  }),
};

module.exports = [requestAsset, requestDocument, onDuty, overtime, ticketStatus, pendingClaims];
