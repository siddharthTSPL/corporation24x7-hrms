const { z } = require("../leave/writeCommon");
const { loadQueue } = require("./decisionCore");
const { L, KINDS, MAX_ITEMS, pickKind, kindLabel, describe } = require("./common");

module.exports = {
  name: "get_pending_approvals",
  description: "Lists the pending requests (leave, WFH, timesheet, reimbursement) waiting in the manager's or admin's own approval queue, numbered.",
  roles: ["manager", "admin", "superadmin"],
  params: z.object({ kind: z.enum(KINDS).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text) => {
    const kind = pickKind(text);
    return kind ? { kind } : {};
  },
  fromRoute: (routeParams) => {
    const kind = routeParams && typeof routeParams.kind === "string" ? pickKind(routeParams.kind) : "";
    return kind ? { kind } : {};
  },
  validate: async () => ({ ok: true, data: {} }),
  execute: async (ctx, p, deps) => {
    const all = await loadQueue(ctx, deps);
    const items = p.kind ? all.filter((it) => it.kind === p.kind) : all;
    return { ok: true, data: { items, kind: p.kind || null, capped: all.length >= MAX_ITEMS } };
  },
  format: (result, lang) => {
    const { items, kind, capped } = result.data;
    if (!items.length) {
      return { text: kind ? L(lang, `Aapki queue me koi pending ${kindLabel(kind, lang)} request nahi hai.`, `You have no pending ${kindLabel(kind, lang)} requests.`, `आपकी क्यू में कोई पेंडिंग ${kindLabel(kind, lang)} रिक्वेस्ट नहीं है।`) : L(lang, "Aapki queue me abhi koi pending request nahi hai.", "You have no pending requests right now.", "आपकी क्यू में अभी कोई पेंडिंग रिक्वेस्ट नहीं है।") };
    }
    const counts = {};
    items.forEach((it) => { counts[it.kind] = (counts[it.kind] || 0) + 1; });
    const parts = Object.entries(counts).map(([k, n]) => `${n} ${kindLabel(k, lang)}`).join(", ");
    const text = L(lang, `Aapki queue me ${items.length} pending request hain: ${parts}. Decision ke liye jaise bolein: 'request 2 approve karo' ya 'Rahul ki leave reject karo'.`, `You have ${items.length} pending requests: ${parts}. To decide, say for example 'approve request 2' or 'reject Rahul's leave'.`, `आपकी क्यू में ${items.length} पेंडिंग रिक्वेस्ट हैं: ${parts}। फ़ैसले के लिए जैसे बोलिए: 'रिक्वेस्ट 2 अप्रूव करो'।`);
    const columns = ["#", L(lang, "Type", "Type", "प्रकार"), L(lang, "Employee", "Employee", "कर्मचारी"), L(lang, "Details", "Details", "जानकारी")];
    const rows = items.map((it) => [String(it.n), kindLabel(it.kind, lang), it.requester || "-", describe(it, lang)]);
    const footnote = capped ? L(lang, `Sirf pehli ${MAX_ITEMS} requests dikha rahe hain, baaki app me dekhiye.`, `Showing the first ${MAX_ITEMS} only; see the rest in the app.`, `सिर्फ़ पहली ${MAX_ITEMS} रिक्वेस्ट दिखा रहे हैं, बाकी ऐप में देखिए।`) : undefined;
    return { text, card: { type: "table", data: { title: L(lang, "Pending approvals", "Pending approvals", "पेंडिंग अप्रूवल"), columns, rows, footnote } } };
  },
};
