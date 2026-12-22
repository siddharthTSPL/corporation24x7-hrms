const { reject } = require("../leave/writeCommon");
const { loadQueue, resolveTarget, extractTarget, fromRouteTarget, baseShape, z } = require("./decisionCore");
const { kindLabel, describe, L } = require("./common");

// Forwarding runs through the app's own handlers, so escalation rules and notifications stay identical.
const defaultForward = async (ctx, item) => {
  const actor = ctx.role === "admin" ? "admin" : "manager";
  const Person = require(`../../../Models/${actor === "admin" ? "Admin" : "manager"}.model`);
  const me = await Person.findOne({ _id: ctx.userId, organisation_id: ctx.orgId });
  if (!me) return { ok: false };
  const call = async (handler, body) => {
    let code = 200;
    let message = "";
    const res = { status(c) { code = c; return this; }, json(b) { message = (b && b.message) || ""; return this; } };
    try {
      await handler({ [actor]: me, body, params: {}, query: {} }, res, (e) => { code = (e && e.statusCode) || 500; message = (e && e.message) || ""; });
    } catch (e) {
      code = 500;
    }
    return { ok: code < 400, message };
  };
  const source = item.data && item.data.source;
  if (item.kind === "wfh") {
    const wfh = require("../../../controllers/wfh.controller");
    return call(actor === "admin" ? wfh.adminForwardWFH : wfh.forwardWFH, { wfhId: item.id });
  }
  if (actor === "admin") return call(require("../../../controllers/admin.controller").forwardAdminLeave, { id: item.id, leaveFor: source });
  const mgr = require("../../../controllers/manager.controller");
  if (source === "employee") {
    const direct = await call(mgr.forwardedtoreportingmanager, { leaveId: item.id });
    if (direct.ok) return direct;
  }
  return call(mgr.forwardLeaveUpChain, { leaveId: item.id, leaveFor: source });
};

module.exports = {
  name: "forward_request",
  description: "Forwards ONE pending leave or WFH request from the manager's or admin's own queue to the next level up, after they confirm.",
  roles: ["manager", "admin"],
  params: z.object(baseShape()).strict(),
  required: [],
  askFor: {},
  risk: "manager_write",
  confirm: true,
  extract: (text, ctx, hint) => extractTarget(text, hint, "forward"),
  fromRoute: (routeParams) => fromRouteTarget(routeParams, "forward"),
  validate: async (ctx, p, deps) => {
    if (p.bulk) return reject("VALIDATION_FAILED", "Ek baar me ek hi request forward hoti hai.", "Only one request can be forwarded at a time.", "एक बार में एक ही रिक्वेस्ट फ़ॉरवर्ड होती है।");
    const found = await resolveTarget(ctx, p, deps);
    if (!found.ok) return found;
    const item = found.item;
    if (!["leave", "wfh"].includes(item.kind)) return reject("VALIDATION_FAILED", "Chat se sirf leave aur WFH forward hote hain.", "Only leave and WFH can be forwarded in chat.", "चैट से सिर्फ़ छुट्टी और WFH फ़ॉरवर्ड होते हैं।");
    const data = { kind: item.kind, id: item.id, requester: item.requester, data: item.data };
    return { ok: true, data: { item: data, requestId: item.id, key: `${item.kind}:${item.id}:forward` } };
  },
  confirmDetails: (ctx, p, lang, d) => ({
    title: L(lang, "Ye request aage forward karni hai?", "Forward this request?", "यह रिक्वेस्ट आगे भेजनी है?"),
    details: [
      { label: "Type", value: kindLabel(d.item.kind, lang) },
      { label: "Employee", value: d.item.requester || "-" },
      { label: "Details", value: describe(d.item, lang) },
    ],
  }),
  execute: async (ctx, p, deps) => {
    const item = deps.validated.item;
    const res = await ((deps && deps.forwardRequest) || defaultForward)(ctx, item);
    if (!res.ok) {
      const message = res.message || "This request couldn't be forwarded. Please use the app.";
      return { ok: false, code: "VALIDATION_FAILED", message: { hinglish: message, english: message, hindi: message } };
    }
    return { ok: true, data: { item } };
  },
  format: (result, lang) => {
    const who = result.data.item.requester || "-";
    return { text: L(lang, `${who} ki request aage forward ho gayi.`, `${who}'s request has been forwarded.`, `${who} की रिक्वेस्ट आगे भेज दी गई।`) };
  },
};
