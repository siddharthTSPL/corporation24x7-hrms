const ServiceRequest = require("../Models/serviceRequest.model");
const Attendance = require("../Models/attendance.model");
const { resolveDirectReportingManager } = require("./reportingChain.utils");
const { parseISTDateOnly } = require("./Istdate.utils");
const { createNotification } = require("./Notification.utils");
const { updateSummary } = require("../automatic/monthattendanceupdate");
const { getDefaultAccess } = require("../chatbot/tools/access");

const DAY = 86400000;
const ROLE = { User: "employee", Manager: "manager", Admin: "admin", SuperAdmin: "superadmin" };
const LABEL = { on_duty: "On-duty", asset: "Asset", document: "Document" };
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const fail = (code, message) => ({ code, success: false, message });
const notify = (data) => Promise.resolve(createNotification({ type: "general", link: "/requests", ...data })).catch(() => null);

const gate = async ({ orgId, meId, model }, kind) => {
  const access = getDefaultAccess();
  const ctx = { orgId, userId: meId, role: ROLE[model] };
  if (kind === "document") return null;
  if (!(await access.plan(ctx))) return "This feature is not available on your plan";
  if (kind === "on_duty" && model !== "Admin" && !(await access.permission(ctx, "attendance.can_regularize", { legacyDefault: true })))
    return "You don't have permission to request on-duty";
  return null;
};

const createRequest = async ({ orgId, meId, model }, body = {}) => {
  const kind = String(body.kind || "");
  if (!LABEL[kind]) return fail(400, "kind must be on_duty, asset or document");
  if (!["User", "Manager", "Admin"].includes(model)) return fail(403, "Only employees, managers and admins can raise requests");
  const blocked = await gate({ orgId, meId, model }, kind);
  if (blocked) return fail(403, blocked);

  const reason = String(body.reason || "").trim().slice(0, 300);
  const item = String(body.item || "").trim().slice(0, 120);
  const startKey = String(body.startKey || "");
  const endKey = String(body.endKey || startKey);
  const base = { organisation_id: orgId, requester: meId, requesterModel: model, kind };

  if (kind === "on_duty") {
    if (!KEY_RE.test(startKey) || !KEY_RE.test(endKey) || endKey < startKey) return fail(400, "Valid start and end dates are required");
    const days = (parseISTDateOnly(endKey) - parseISTDateOnly(startKey)) / DAY + 1;
    if (days > 15 || Date.now() - parseISTDateOnly(startKey) > 31 * DAY) return fail(400, "On-duty can be up to 15 days and not older than 30 days");
    if (reason.length < 3) return fail(400, "Reason is required");
    if (await ServiceRequest.exists({ ...base, status: { $in: ["pending", "approved"] }, startKey: { $lte: endKey }, endKey: { $gte: startKey } }))
      return fail(409, "An on-duty request already covers these dates");
  } else {
    if (item.length < 2) return fail(400, "Item is required");
    if (await ServiceRequest.exists({ ...base, item, status: "pending" })) return fail(409, "The same request is already pending");
  }

  let handler = null;
  let handlerModel = model === "Admin" ? "SuperAdmin" : "Admin";
  if (kind === "on_duty") {
    const target = await resolveDirectReportingManager({ actorId: meId, actorModel: model, organisation_id: orgId });
    if (target) ({ handler, model: handlerModel } = target);
    else if (model !== "Admin") return fail(400, "No reporting manager assigned");
  }
  if (handlerModel === "SuperAdmin") handler = orgId;

  const doc = await ServiceRequest.create({
    ...base,
    item: kind === "on_duty" ? "" : item,
    startKey: kind === "on_duty" ? startKey : "",
    endKey: kind === "on_duty" ? endKey : "",
    reason,
    handler,
    handlerModel,
  });
  if (handler) notify({ recipientModel: handlerModel, recipientId: handler, organisation_id: orgId, title: `New ${LABEL[kind]} request`, message: "A request is waiting for your approval.", createdBy: meId, createdByModel: model });
  return { code: 201, success: true, request: doc };
};

const pendingFilter = ({ orgId, meId, model }) => {
  const own = { requester: meId, requesterModel: model };
  const or = [{ handler: meId, handlerModel: model }];
  if (model === "Admin") or.push({ handler: null, handlerModel: "Admin" });
  if (model === "SuperAdmin") or.push({ kind: { $in: ["asset", "document"] } });
  return { organisation_id: orgId, status: "pending", $or: or, $nor: [own] };
};

const markOnDuty = async (doc) => {
  const role = ROLE[doc.requesterModel];
  for (let key = doc.startKey; key <= doc.endKey; key = new Date(Date.parse(key) + DAY).toISOString().slice(0, 10)) {
    const day = parseISTDateOnly(key);
    let row = await Attendance.findOne({ organisation_id: doc.organisation_id, employee: doc.requester, role, date: { $gte: day, $lt: new Date(day.getTime() + DAY) } });
    if (!row) row = new Attendance({ organisation_id: doc.organisation_id, employee: doc.requester, onModel: doc.requesterModel, role, date: day });
    row.status = "present";
    await row.save();
    await updateSummary(row);
  }
};

const decideRequest = async ({ orgId, meId, model }, id, decision, remarks) => {
  if (!["approve", "reject"].includes(decision)) return fail(400, "decision must be approve or reject");
  const doc = await ServiceRequest.findOneAndUpdate(
    { ...pendingFilter({ orgId, meId, model }), _id: id },
    { status: decision === "approve" ? "approved" : "rejected", decidedBy: meId, decidedAt: new Date(), remarks: String(remarks || "").slice(0, 300) },
    { new: true },
  );
  if (!doc) return fail(404, "No pending request in your queue");
  if (decision === "approve" && doc.kind === "on_duty") await markOnDuty(doc);
  notify({ recipientModel: doc.requesterModel, recipientId: doc.requester, organisation_id: orgId, title: `${LABEL[doc.kind]} request ${doc.status}`, message: doc.remarks || `Your request has been ${doc.status}.`, createdBy: meId, createdByModel: model });
  return { code: 200, success: true, request: doc };
};

module.exports = { createRequest, decideRequest, pendingFilter };
