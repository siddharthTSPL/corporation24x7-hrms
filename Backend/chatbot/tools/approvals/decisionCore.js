const { z, reject, sanitizeReason } = require("../leave/writeCommon");
const { extractReason, reasonFromRoute } = require("../leave/writeExtract");
const { accessFrom } = require("../access");
const { getDefaultStore } = require("./approvalsStore");
const { L, KINDS, MAX_ITEMS, BULK_RE, CANCEL_RE, pickKind, pickIndex, kindLabel, describe, listLines } = require("./common");

const storeFrom = (deps) => (deps && deps.approvalsStore) || getDefaultStore();

const timesheetAllowed = async (ctx, deps) => {
  const access = accessFrom(deps);
  const [perm, plan] = await Promise.all([access.permission(ctx, "timesheet.can_access", { legacyDefault: true }), access.plan(ctx)]);
  return !!perm && !!plan;
};

const loadQueue = async (ctx, deps) => {
  const items = await storeFrom(deps).listQueue(ctx, { timesheet: await timesheetAllowed(ctx, deps) });
  return items.slice(0, MAX_ITEMS).map((it, i) => ({ ...it, n: i + 1 }));
};

const baseShape = () => ({
  kind: z.enum(KINDS).optional(),
  index: z.number().int().min(1).max(99).optional(),
  employee: z.string().max(60).optional(),
  bulk: z.boolean().optional(),
});

const cleanName = (v) => String(v || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

const extractTarget = (text, hint, decision) => {
  const s = String(text || "");
  const asking = hint && hint.asking;
  const fromUser = !!(hint && hint.source === "user");
  const out = {};

  if (asking === "reason") {
    if (decision === "reject") {
      const reason = extractReason(s, hint);
      if (reason) out.reason = reason;
    }
    return out;
  }
  if (asking === "index" && fromUser) {
    if (CANCEL_RE.test(s)) return out;
    const plain = /^\s*#?(\d{1,2})\s*[.!]*\s*$/.exec(s);
    const idx = plain ? Number(plain[1]) : pickIndex(s);
    if (idx) out.index = idx;
    else if (cleanName(s).length >= 2) out.employee = cleanName(s);
    const kind = pickKind(s);
    if (kind) out.kind = kind;
    return out;
  }

  if (BULK_RE.test(s)) {
    out.bulk = true;
    if (decision === "reject") out.reason = "bulk";
    return out;
  }
  const kind = pickKind(s);
  if (kind) out.kind = kind;
  const idx = pickIndex(s);
  if (idx) out.index = idx;
  if (decision === "reject") {
    const reason = extractReason(s, hint);
    if (reason) out.reason = reason;
  }
  return out;
};

const fromRouteTarget = (routeParams, decision) => {
  const out = {};
  if (!routeParams || typeof routeParams !== "object") return out;
  if (typeof routeParams.employee === "string" && cleanName(routeParams.employee).length >= 2) out.employee = cleanName(routeParams.employee);
  const idx = Number(routeParams.index);
  if (Number.isInteger(idx) && idx >= 1 && idx <= 99) out.index = idx;
  if (typeof routeParams.kind === "string") {
    const kind = pickKind(routeParams.kind);
    if (kind) out.kind = kind;
  }
  if (decision === "reject") Object.assign(out, reasonFromRoute(routeParams));
  return out;
};

const askWhich = (message, items, lang) => ({
  ok: false,
  code: "VALIDATION_FAILED",
  message: {
    hinglish: `${message.hinglish}\n${listLines(items, "hinglish")}\nKaunsi? Number ya naam batayiye.`,
    english: `${message.english}\n${listLines(items, "english")}\nWhich one? Send the number or the name.`,
    hindi: `${message.hindi}\n${listLines(items, "hindi")}\nकौन सी? नंबर या नाम बताइए।`,
  },
  askAgain: true,
  askKey: "index",
});

const resolveTarget = async (ctx, p, deps) => {
  const queue = await loadQueue(ctx, deps);
  if (!queue.length) {
    return reject("NOT_FOUND", "Aapki queue me abhi koi pending request nahi hai.", "There are no pending requests in your queue right now.", "आपकी क्यू में अभी कोई पेंडिंग रिक्वेस्ट नहीं है।");
  }
  const nameOk = (it) => !p.employee || it.requester.toLowerCase().includes(p.employee.toLowerCase());
  const kindOk = (it) => !p.kind || it.kind === p.kind;

  if (p.index) {
    const it = queue[p.index - 1];
    if (!it) return askWhich({ hinglish: `Number ${p.index} nahi mila. Aapki queue me ye hain:`, english: `There's no number ${p.index}. Your queue has:`, hindi: `नंबर ${p.index} नहीं मिला। आपकी क्यू में ये हैं:` }, queue);
    if (!nameOk(it) || !kindOk(it)) return askWhich({ hinglish: `Number ${p.index} aapke bataye naam ya type se match nahi karta. Aapki queue me ye hain:`, english: `Number ${p.index} doesn't match the name or type you gave. Your queue has:`, hindi: `नंबर ${p.index} आपके बताए नाम या प्रकार से मेल नहीं खाता। आपकी क्यू में ये हैं:` }, queue);
    return { ok: true, item: it };
  }

  const hits = queue.filter((it) => nameOk(it) && kindOk(it));
  if (!hits.length) {
    return reject("NOT_FOUND", "Aapki queue me aisi koi request nahi mili. 'pending approvals dikhao' bolkar list dekhiye.", "I couldn't find such a request in your queue. Say 'show pending approvals' to see the list.", "आपकी क्यू में ऐसी कोई रिक्वेस्ट नहीं मिली। 'पेंडिंग अप्रूवल दिखाओ' बोलकर लिस्ट देखिए।");
  }
  if (hits.length === 1) return { ok: true, item: hits[0] };
  return askWhich({ hinglish: "Kai requests mil rahi hain:", english: "More than one request matches:", hindi: "कई रिक्वेस्ट मिल रही हैं:" }, hits);
};

const failMessages = {
  processed: { hinglish: "Ye request pehle hi process ho chuki hai ya ab aapki queue me nahi hai.", english: "This request has already been processed or is no longer in your queue.", hindi: "यह रिक्वेस्ट पहले ही प्रोसेस हो चुकी है या अब आपकी क्यू में नहीं है।" },
  not_yours: { hinglish: "Ye request aapki queue me nahi hai.", english: "This request isn't in your queue.", hindi: "यह रिक्वेस्ट आपकी क्यू में नहीं है।" },
  not_found: { hinglish: "Ye request ab nahi mili.", english: "I couldn't find this request any more.", hindi: "यह रिक्वेस्ट अब नहीं मिली।" },
  no_balance: { hinglish: "Employee ka leave balance record nahi mila, isliye app se approve kijiye.", english: "The employee's leave balance record wasn't found, so please approve it from the app.", hindi: "कर्मचारी का लीव बैलेंस रिकॉर्ड नहीं मिला, इसलिए ऐप से अप्रूव कीजिए।" },
  self: { hinglish: "Apni hi request par decision nahi le sakte.", english: "You can't decide on your own request.", hindi: "अपनी ही रिक्वेस्ट पर फ़ैसला नहीं ले सकते।" },
  unsupported: { hinglish: "Ye request chat se handle nahi hoti. Please app use kijiye.", english: "This request can't be handled in chat. Please use the app.", hindi: "यह रिक्वेस्ट चैट से हैंडल नहीं होती। कृपया ऐप इस्तेमाल कीजिए।" },
};

const buildDecisionTool = (decision) => {
  const isReject = decision === "reject";
  return {
    name: isReject ? "reject_request" : "approve_request",
    description: isReject
      ? "Rejects ONE pending request (leave, WFH, timesheet or reimbursement claim) from the manager's or admin's own approval queue after they confirm. A reason is mandatory. Never bulk."
      : "Approves ONE pending request (leave, WFH or timesheet) from the manager's or admin's own approval queue after they confirm. Never bulk. Reimbursement claims are approved in the app.",
    roles: ["manager", "admin", "superadmin"],
    params: z.object({ ...baseShape(), ...(isReject ? { reason: z.string().max(300).optional() } : {}) }).strict(),
    required: isReject ? ["reason"] : [],
    askFor: isReject ? { reason: { hinglish: "Reject karne ka reason kya likhoon? (employee ko dikhega)", english: "What reason should I give for rejecting? (the employee will see it)", hindi: "रिजेक्ट करने का कारण क्या लिखूँ? (कर्मचारी को दिखेगा)" } } : {},
    risk: "manager_write",
    confirm: true,
    extract: (text, ctx, hint) => extractTarget(text, hint, decision),
    fromRoute: (routeParams) => fromRouteTarget(routeParams, decision),
    redactParams: (p) => ({ ...p, reason: p.reason ? `[${String(p.reason).length} chars]` : p.reason }),
    validate: async (ctx, p, deps) => {
      if (p.bulk) return reject("VALIDATION_FAILED", "Ek baar me ek hi request par decision hota hai, bulk approve/reject chat se nahi hota.", "Decisions are taken one request at a time; bulk approve or reject isn't available in chat.", "एक बार में एक ही रिक्वेस्ट पर फ़ैसला होता है, बल्क अप्रूव/रिजेक्ट चैट से नहीं होता।");
      let reason = "";
      if (isReject) {
        reason = sanitizeReason(p.reason);
        if (reason.length < 3) return reject("VALIDATION_FAILED", "Reason thoda detail me likhiye (kam se kam 3 akshar).", "Please give a slightly longer reason (at least 3 characters).", "कारण थोड़ा विस्तार से लिखिए (कम से कम 3 अक्षर)।", { askAgain: true, askKey: "reason" });
      }
      const found = await resolveTarget(ctx, p, deps);
      if (!found.ok) return found;
      const item = found.item;
      if (!isReject && item.kind === "reimbursement") {
        return reject("VALIDATION_FAILED", "Reimbursement approve karne ke liye bill dekhna zaroori hai, jo chat me nahi dikhta. Please app me approve kijiye. Chahein to reject chat se kar sakte hain.", "Approving a reimbursement needs you to see the bill, which isn't shown in chat. Please approve it in the app. You can reject it here if you want.", "रीइंबर्समेंट अप्रूव करने के लिए बिल देखना ज़रूरी है, जो चैट में नहीं दिखता। कृपया ऐप में अप्रूव कीजिए। चाहें तो रिजेक्ट चैट से कर सकते हैं।");
      }
      return { ok: true, data: { item: { kind: item.kind, id: item.id, requester: item.requester, data: item.data }, requestId: item.id, kind: item.kind, reason, key: `${item.kind}:${item.id}:${decision}` } };
    },
    confirmDetails: (ctx, p, lang, data) => {
      const item = data.item;
      const lines = [
        { label: L(lang, "Type", "Type", "प्रकार"), value: kindLabel(item.kind, lang) },
        { label: L(lang, "Employee", "Employee", "कर्मचारी"), value: item.requester || "-" },
        { label: L(lang, "Details", "Details", "जानकारी"), value: describe(item, lang) },
      ];
      if (isReject) lines.push({ label: L(lang, "Reason", "Reason", "कारण"), value: data.reason });
      if (!isReject && item.kind === "leave") lines.push({ label: L(lang, "Note", "Note", "ध्यान दें"), value: L(lang, "Approve karne par ye employee ke leave balance se katega.", "Approving will deduct this from the employee's leave balance.", "अप्रूव करने पर यह कर्मचारी के लीव बैलेंस से कटेगा।") });
      return { title: isReject ? L(lang, "Ye request reject karni hai?", "Reject this request?", "यह रिक्वेस्ट रिजेक्ट करनी है?") : L(lang, "Ye request approve karni hai?", "Approve this request?", "यह रिक्वेस्ट अप्रूव करनी है?"), details: lines };
    },
    execute: async (ctx, p, deps) => {
      const v = deps.validated;
      const c = deps.confirmed;
      if (!c || c.requestId !== v.requestId || c.kind !== v.kind) {
        return { ok: false, code: "EXPIRED_CONFIRMATION", message: { hinglish: "Aapki queue badal gayi hai, isliye ye decision nahi liya gaya. 'pending approvals dikhao' se dobara dekhiye.", english: "Your queue has changed, so this decision wasn't applied. Say 'show pending approvals' and try again.", hindi: "आपकी क्यू बदल गई है, इसलिए यह फ़ैसला लागू नहीं हुआ। 'पेंडिंग अप्रूवल दिखाओ' बोलकर दोबारा देखिए।" } };
      }
      const store = storeFrom(deps);
      const res = isReject ? await store.reject(ctx, v.item, v.reason) : await store.approve(ctx, v.item);
      if (!res.ok) return { ok: false, code: res.code || "VALIDATION_FAILED", message: failMessages[res.why] || failMessages.unsupported };
      return { ok: true, data: { item: v.item, decision, deductionFailed: !!(res.result && res.result.deductionFailed) } };
    },
    format: (result, lang) => {
      const { item, decision: d, deductionFailed } = result.data;
      const who = item.requester || "-";
      const kind = kindLabel(item.kind, lang);
      let text = d === "reject"
        ? L(lang, `${who} ki ${kind} request reject ho gayi.`, `${who}'s ${kind} request has been rejected.`, `${who} की ${kind} रिक्वेस्ट रिजेक्ट हो गई।`)
        : L(lang, `${who} ki ${kind} request approve ho gayi.`, `${who}'s ${kind} request has been approved.`, `${who} की ${kind} रिक्वेस्ट अप्रूव हो गई।`);
      if (item.kind !== "reimbursement") text += L(lang, " Employee ko notification bhej diya gaya.", " The employee has been notified.", " कर्मचारी को नोटिफ़िकेशन भेज दिया गया।");
      if (deductionFailed) text += L(lang, " Dhyan dein: leave balance ka deduction nahi ho paya, please HR/app me check kijiye.", " Note: the leave balance deduction didn't complete, please check it in the app.", " ध्यान दें: लीव बैलेंस की कटौती नहीं हो पाई, कृपया ऐप में जाँचिए।");
      const items = [
        { label: L(lang, "Type", "Type", "प्रकार"), value: kind },
        { label: L(lang, "Employee", "Employee", "कर्मचारी"), value: who },
        { label: L(lang, "Decision", "Decision", "फ़ैसला"), value: d === "reject" ? L(lang, "Rejected", "Rejected", "रिजेक्टेड") : L(lang, "Approved", "Approved", "अप्रूव्ड") },
      ];
      return { text, card: { type: "keyvalue", data: { title: d === "reject" ? L(lang, "Request rejected", "Request rejected", "रिक्वेस्ट रिजेक्ट") : L(lang, "Request approved", "Request approved", "रिक्वेस्ट अप्रूव"), items } } };
    },
  };
};

module.exports = { z, resolveTarget, extractTarget, fromRouteTarget, buildDecisionTool, loadQueue, storeFrom, timesheetAllowed, baseShape };
