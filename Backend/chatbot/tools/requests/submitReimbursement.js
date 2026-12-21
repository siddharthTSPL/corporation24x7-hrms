const config = require("../../config/env");
const { z, reject, dateLabel } = require("../leave/writeCommon");
const { nowFrom } = require("../leave/common");
const { pickDates } = require("../leave/writeExtract");
const { accessFrom } = require("../access");
const { getDefaultRepo } = require("./requestRepo");
const { istTodayKey, keyToDate, dateToKey } = require("../../core/dateParser");
const { L } = require("../i18n");
const { getRollout } = require("../../config/rollout");

const TYPES = ["Travel", "Food", "Medical", "Internet", "Office Supplies", "Training", "Other"];
const TYPE_RULES = [
  ["Travel", /\b(travel|cab|taxi|auto|fuel|petrol|diesel|flight|train|bus|yatra)\b/i],
  ["Food", /\b(food|khana|lunch|dinner|meal|breakfast)\b/i],
  ["Medical", /\b(medical|medicine|dawai|doctor|hospital)\b/i],
  ["Internet", /\b(internet|wifi|broadband)\b/i],
  ["Office Supplies", /\b(stationery|office\s+supplies|supplies)\b/i],
  ["Training", /\b(training|course|certification)\b/i],
];
const AMOUNT_RE = /(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*(?:rs\b|rupees?\b|rupaye\b|rupay\b|₹|\/-|ka\b|ki\b)/i;

const repoFrom = (deps) => (deps && deps.requestRepo) || getDefaultRepo();
const claimLink = () => (config.frontendUrl ? `${config.frontendUrl}/reimbursement-employee` : "");

const extract = (text, ctx) => {
  const s = String(text || "");
  const out = {};
  const amount = AMOUNT_RE.exec(s);
  if (amount) out.amount = Number((amount[1] || amount[2]).replace(/,/g, ""));
  const type = TYPE_RULES.find(([, re]) => re.test(s));
  if (type) out.claimType = type[0];
  const dates = pickDates(s, ctx, { single: true });
  if (dates.dateInvalid) out.dateInvalid = true;
  if (dates.startDate) {
    const today = istTodayKey(nowFrom(ctx));
    const yesterday = dateToKey(new Date(keyToDate(today).getTime() - 86400000));
    out.expenseDate = /\bkal\b|कल/i.test(s) && dates.startDate > today ? yesterday : dates.startDate;
  }
  return out;
};

module.exports = {
  name: "submit_reimbursement",
  description: "Opens a form in chat where the user attaches the bill and submits a reimbursement claim. The tool itself never creates a claim.",
  roles: ["employee", "manager", "admin"],
  params: z
    .object({
      claimType: z.enum(TYPES).optional(),
      amount: z.number().optional(),
      expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      dateInvalid: z.boolean().optional(),
    })
    .strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract,
  validate: async (ctx, p, deps) => {
    const allowed = ctx.role === "admin" || await accessFrom(deps).permission(ctx, "reimbursement.can_submit_claim", { legacyDefault: true });
    if (!allowed) return reject("ROLE_NOT_ALLOWED", "Aapke account ko reimbursement claim ki permission nahi hai. Admin se baat kijiye.", "Your account doesn't have permission to submit claims. Please talk to your admin.", "आपके अकाउंट को क्लेम की परमिशन नहीं है। एडमिन से बात कीजिए।");
    if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '10 Dec'.", "That date doesn't look valid. Please try again, e.g. '10 Dec'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '10 Dec'।");
    if (p.amount !== undefined && !(p.amount > 0)) return reject("VALIDATION_FAILED", "Amount 0 se zyada hona chahiye.", "The amount must be more than 0.", "राशि 0 से ज़्यादा होनी चाहिए।");
    if (p.expenseDate && p.expenseDate > istTodayKey(nowFrom(ctx))) return reject("VALIDATION_FAILED", "Expense ki date aage ki nahi ho sakti.", "The expense date can't be in the future.", "खर्च की तारीख आगे की नहीं हो सकती।");

    const repo = repoFrom(deps);
    if (p.claimType && p.amount && p.expenseDate) {
      const dup = await repo.findDuplicateClaim(ctx, { type: p.claimType, amount: p.amount, dateKey: p.expenseDate });
      if (dup) return reject("DUPLICATE_REQUEST", `Aisa claim pehle se hai: ${dup.claimNumber} (${dup.status}).`, `A matching claim already exists: ${dup.claimNumber} (${dup.status}).`, `ऐसा क्लेम पहले से है: ${dup.claimNumber} (${dup.status})।`);
    }
    return { ok: true, data: { hasBank: await repo.hasBankDetails(ctx), upload: getRollout().writeAllowed(ctx), role: ctx.role } };
  },
  execute: async (ctx, p, deps) => ({ ok: true, data: { hasBank: deps.validated.hasBank, upload: deps.validated.upload, role: deps.validated.role, claimType: p.claimType, amount: p.amount, expenseDate: p.expenseDate } }),
  format: (result, lang) => {
    const d = result.data;
    const link = claimLink();
    const parts = [d.claimType, d.amount ? `₹${d.amount}` : null, d.expenseDate ? dateLabel(d.expenseDate) : null].filter(Boolean).join(", ");
    const where = link || L(lang, "app me Reimbursements page", "the Reimbursements page in the app", "ऐप का Reimbursements पेज");
    const bank = d.hasBank ? "" : L(lang, " Pehle Settings me apni bank details bhariye, uske bina claim submit nahi hoga.", " First add your bank details in Settings; a claim can't be submitted without them.", " पहले Settings में अपनी बैंक डिटेल भरिए, उसके बिना क्लेम सबमिट नहीं होगा।");
    const head = parts ? `${parts}: ` : "";
    if (d.upload && d.hasBank) {
      return {
        text: L(lang, `${head}Neeche form me bill lagakar submit kijiye.`, `${head}Attach the bill in the form below and submit.`, `${head}नीचे फ़ॉर्म में बिल लगाकर सबमिट कीजिए।`),
        card: { type: "claim_form", data: { role: d.role, claimType: d.claimType || "", amount: d.amount || "", expenseDate: d.expenseDate || "" } },
      };
    }
    return {
      text: L(
        lang,
        `${head}Claim me receipt lagana zaroori hai, jo chat se upload nahi hoti. Yahan se submit kijiye: ${where}.${bank} Maine koi claim ya draft nahi banaya hai.`,
        `${head}A claim needs a receipt, which can't be uploaded in chat. Please submit it here: ${where}.${bank} I haven't created any claim or draft.`,
        `${head}क्लेम में रसीद लगाना ज़रूरी है, जो चैट से अपलोड नहीं होती। यहाँ से सबमिट कीजिए: ${where}।${bank} मैंने कोई क्लेम या ड्राफ़्ट नहीं बनाया है।`,
      ),
    };
  },
};
