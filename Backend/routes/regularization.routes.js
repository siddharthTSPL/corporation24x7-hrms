const router = require("express").Router();
const wrap = require("../middleware/errorhandling/asynchandler");
const Reg = require("../Models/attendanceRegularization.model");
const Attendance = require("../Models/attendance.model");
const Shift = require("../Models/shift.model");
const { resolveDirectReportingManager } = require("../utils/reportingChain.utils");
const { parseISTDateOnly } = require("../utils/Istdate.utils");
const { getShiftThresholds } = require("../utils/shift.utils");
const { calculateStatus, updateSummary } = require("../automatic/monthattendanceupdate");
const { restrictPlanFeature } = require("../middleware/auth/planFeatureGate.middleware");
const checkPermission = require("../middleware/auth/Checkpermission.middleware");

const MAX_SHIFT_MS = 16 * 60 * 60 * 1000;
const planGate = restrictPlanFeature("regularization");

const fail = (res, code, message) => res.status(code).json({ success: false, message });
const at = (key, hhmm) => new Date(`${key}T${hhmm}:00+05:30`);

const createRequest = async (me, model, body) => {
  const res = { status: (code) => ({ json: (b) => ({ code, ...b }) }) };
  const { date, checkIn, checkOut, reason } = body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(checkIn) || !/^\d{2}:\d{2}$/.test(checkOut) || !String(reason || "").trim())
    return fail(res, 400, "date, checkIn (HH:mm), checkOut (HH:mm) and reason are required");
  const inAt = at(date, checkIn);
  let outAt = at(date, checkOut);
  if (outAt < inAt) outAt = new Date(outAt.getTime() + 86400000);
  if (!(outAt > inAt) || outAt - inAt > MAX_SHIFT_MS || outAt > new Date())
    return fail(res, 400, "Shift must be up to 16 hours and check-out cannot be in the future");

  let target;
  if (model === "User") target = me.Under_manager && { handler: me.Under_manager, model: "Manager" };
  else target = await resolveDirectReportingManager({ actorId: me._id, actorModel: model, organisation_id: me.organisation_id });
  if (!target && model === "Admin") target = { handler: me.organisation_id, model: "SuperAdmin" };
  if (!target) return fail(res, 400, "No reporting manager assigned");

  const key = { organisation_id: me.organisation_id, requester: me._id, dateKey: date };
  if (await Reg.exists({ ...key, status: "pending" })) return fail(res, 409, "A request for this date is already pending");
  const doc = await Reg.create({ ...key, requesterModel: model, checkIn: inAt, checkOut: outAt, reason: String(reason).trim().slice(0, 300), handler: target.handler, handlerModel: target.model });
  return res.status(201).json({ success: true, request: doc });
};

const apply = (prop, model) => wrap(async (req, res) => {
  const { code, ...body } = await createRequest(req[prop], model, req.body);
  res.status(code).json(body);
});

const who = (prop, model) => (req) => {
  const me = req[prop];
  return { me, org: model === "SuperAdmin" ? me._id : me.organisation_id };
};

const list = (prop, model) => wrap(async (req, res) => {
  const { me, org } = who(prop, model)(req);
  const [mine, pending] = await Promise.all([
    Reg.find({ organisation_id: org, requester: me._id }).sort({ createdAt: -1 }).limit(50).lean(),
    Reg.find({ organisation_id: org, handler: me._id, handlerModel: model, status: "pending" }).populate({ path: "requester", select: "f_name l_name" }).limit(50).lean(),
  ]);
  res.json({ success: true, mine, pending });
});

const decideRequest = async ({ org, meId, model }, id, decision, remarks) => {
  if (!["approve", "reject"].includes(decision)) return { code: 400, success: false, message: "decision must be approve or reject" };
  // Atomic claim so two clicks cannot decide twice.
  const reg = await Reg.findOneAndUpdate(
    { _id: id, organisation_id: org, handler: meId, handlerModel: model, status: "pending" },
    { status: decision === "approve" ? "approved" : "rejected", decidedAt: new Date(), remarks },
    { new: true },
  );
  if (!reg) return { code: 404, success: false, message: "No pending request in your queue" };

  if (decision === "approve") {
    const day = parseISTDateOnly(reg.dateKey);
    const role = reg.requesterModel === "User" ? "employee" : reg.requesterModel.toLowerCase();
    let row = await Attendance.findOne({ organisation_id: org, employee: reg.requester, role, date: { $gte: day, $lt: new Date(day.getTime() + 86400000) } });
    if (row) reg.previous = { checkIn: row.checkIn, checkOut: row.checkOut, status: row.status };
    else row = new Attendance({ organisation_id: org, employee: reg.requester, onModel: reg.requesterModel, role, date: day });
    row.checkIn = reg.checkIn;
    row.checkOut = reg.checkOut;
    const shift = row.shift ? await Shift.findById(row.shift).lean() : null;
    row.status = calculateStatus(Math.round((reg.checkOut - reg.checkIn) / 60000), getShiftThresholds(shift || {}));
    row.checkoutRemark = null;
    row.autoCheckedOut = false;
    await row.save();
    await reg.save();
    await updateSummary(row);
  }
  return { code: 200, success: true, request: reg };
};

const decide = (prop, model) => wrap(async (req, res) => {
  const { me, org } = who(prop, model)(req);
  const { code, ...body } = await decideRequest({ org, meId: me._id, model }, req.params.id, req.body.decision, req.body.remarks);
  res.status(code).json(body);
});

for (const [path, prop, model, file] of [
  ["employee", "employee", "User", "employee"],
  ["manager", "manager", "Manager", "manager"],
  ["admin", "admin", "Admin", "admin"],
  ["superadmin", "superAdmin", "SuperAdmin", "superadmin"],
]) {
  const auth = require(`../middleware/auth/${file}.middleware`);
  const canRequest = model === "User" || model === "Manager" ? [checkPermission("attendance.can_regularize")] : [];
  if (model !== "SuperAdmin") router.post(`/${path}`, auth, planGate, ...canRequest, apply(prop, model));
  router.get(`/${path}`, auth, planGate, list(prop, model));
  if (model !== "User") router.put(`/${path}/:id`, auth, planGate, decide(prop, model));
}
router.createRequest = createRequest;
router.decideRequest = decideRequest;
module.exports = router;
