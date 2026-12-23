const { z, reject, sanitizeReason, dateLabel } = require("../leave/writeCommon");
const { pickDates, extractReason } = require("../leave/writeExtract");
const { L } = require("../i18n");

const MODEL = { employee: "User", manager: "Manager", admin: "Admin" };
const ask = (hinglish, english, hindi) => ({ hinglish, english, hindi });
const actorOf = (ctx) => ({ orgId: ctx.orgId, meId: ctx.userId, model: MODEL[ctx.role] });
const failed = (message) => ({ ok: false, code: "VALIDATION_FAILED", message: ask(message, message, message) });
const sent = (lang) => L(lang, "Request bhej di gayi hai. Approval ka intezaar hai.", "Your request has been sent for approval.", "रिक्वेस्ट अप्रूवल के लिए भेज दी गई है।");

const buildRequestTool = ({ name, description, kind, pattern, itemAsk }) => ({
  name,
  description,
  roles: ["employee", "manager", "admin"],
  params: z.object({ item: z.string().max(120).optional(), reason: z.string().max(300).optional() }).strict(),
  required: ["item"],
  askFor: { item: itemAsk },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const out = {};
    const found = pattern.exec(String(text || ""));
    if (found) out.item = found[0].toLowerCase();
    else if (hint && hint.asking === "item" && hint.source === "user") out.item = sanitizeReason(text).slice(0, 120);
    const reason = extractReason(text, hint);
    if (reason) out.reason = reason;
    return out;
  },
  validate: async (ctx, p) => {
    const item = sanitizeReason(p.item).slice(0, 120);
    if (item.length < 2) return reject("VALIDATION_FAILED", "Kya chahiye, dobara likhiye.", "Please tell me what you need.", "क्या चाहिए, दोबारा लिखिए।", { askAgain: true, askKey: "item" });
    return { ok: true, data: { kind, item, reason: sanitizeReason(p.reason), key: `${kind}:${item}` } };
  },
  confirmDetails: (ctx, p, lang, d) => ({
    title: L(lang, "Ye request bhejni hai?", "Send this request?", "यह रिक्वेस्ट भेजनी है?"),
    details: [{ label: "Item", value: d.item }, ...(d.reason ? [{ label: "Reason", value: d.reason }] : [])],
  }),
  execute: async (ctx, p, deps) => {
    const create = deps.createServiceRequest || ((c, body) => require("../../../utils/serviceRequest.utils").createRequest(actorOf(c), body));
    const res = await create(ctx, deps.validated);
    return res.success ? { ok: true, data: {} } : failed(res.message);
  },
  format: (result, lang) => ({ text: sent(lang) }),
});

module.exports = { z, reject, sanitizeReason, dateLabel, pickDates, extractReason, L, MODEL, ask, actorOf, failed, sent, buildRequestTool };
