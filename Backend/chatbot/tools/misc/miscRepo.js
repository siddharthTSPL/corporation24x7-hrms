const { keyToDate, dateToKey } = require("../../core/dateParser");

const PERSON_MODEL = { employee: "User", manager: "Manager", admin: "Admin" };
const AUDIENCE = { employee: ["employees", "all"], manager: ["managers", "all"] };
const PENDING_RE = "^(pending|forwarded)";

const defaultModels = () => ({
  Announcement: require("../../../Models/announcement.model"),
  Notification: require("../../../Models/Notification.model"),
  Reimbursement: require("../../../Models/reimbursement.model"),
  Asset: require("../../../Models/asset.model"),
  Timesheet: require("../../../Models/Timesheet.model"),
  WFH: require("../../../Models/wfh.model"),
});

const createMiscRepo = ({ models } = {}) => {
  let m = models || null;
  const M = () => (m = m || defaultModels());

  const listAnnouncements = async (ctx, { now = new Date(), limit = 5 } = {}) => {
    if (!PERSON_MODEL[ctx.role]) return [];
    const filter = { organisation_id: ctx.orgId, $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }] };
    if (AUDIENCE[ctx.role]) filter.audience = { $in: AUDIENCE[ctx.role] };
    const rows = await M().Announcement.find(filter).select("title message priority createdAt").sort({ createdAt: -1 }).limit(limit).lean();
    return rows.map((r) => ({ title: String(r.title || ""), message: String(r.message || ""), priority: r.priority || "low", dateKey: r.createdAt ? dateToKey(r.createdAt) : null }));
  };

  const countPending = async (ctx) => {
    const modelName = PERSON_MODEL[ctx.role];
    if (!modelName) return { wfh: 0, claims: 0, unreadNotifications: 0 };
    const [wfh, claims, unreadNotifications] = await Promise.all([
      M().WFH.countDocuments({ organisation_id: ctx.orgId, requester: ctx.userId, requesterModel: modelName, status: { $regex: PENDING_RE } }),
      M().Reimbursement.countDocuments({ organisation_id: ctx.orgId, submittedBy: ctx.userId, submitterModel: modelName, status: "submitted" }),
      M().Notification.countDocuments({ organisation_id: ctx.orgId, recipient: ctx.userId, recipientModel: modelName, isRead: false }),
    ]);
    return { wfh, claims, unreadNotifications };
  };

  const countPendingTimesheets = async (ctx) => {
    const modelName = PERSON_MODEL[ctx.role];
    if (!modelName) return 0;
    return M().Timesheet.countDocuments({ organisation_id: ctx.orgId, owner: ctx.userId, owner_model: modelName, status: { $regex: "^pending" } });
  };

  const listAssets = async (ctx) => {
    const modelName = PERSON_MODEL[ctx.role];
    if (!modelName) return [];
    const assets = await M()
      .Asset.find({ organisation_id: ctx.orgId, assignments: { $elemMatch: { assigned_to: ctx.userId, assigned_to_model: modelName, is_returned: false } } })
      .select("asset_id asset_name asset_type status serial_number brand model_number assignments")
      .limit(100)
      .lean();
    const out = [];
    assets.forEach((a) => {
      (a.assignments || [])
        .filter((x) => String(x.assigned_to) === String(ctx.userId) && x.assigned_to_model === modelName && !x.is_returned)
        .forEach((x) => out.push({ code: a.asset_id || "", name: a.asset_name || "", type: a.asset_type || "other", brand: a.brand || "", model: a.model_number || "", serial: a.serial_number || "", quantity: x.quantity || 1, assignedKey: x.assigned_date ? dateToKey(x.assigned_date) : null }));
    });
    return out;
  };

  const listTimesheets = async (ctx, { fromKey, limit = 5 }) => {
    const modelName = PERSON_MODEL[ctx.role];
    if (!modelName) return [];
    const rows = await M()
      .Timesheet.find({ organisation_id: ctx.orgId, owner: ctx.userId, owner_model: modelName, week_start: { $gte: keyToDate(fromKey) } })
      .select("week_start status total_minutes working_minutes overtime_minutes remarks")
      .sort({ week_start: -1 })
      .limit(limit)
      .lean();
    return rows.map((r) => ({ weekKey: dateToKey(r.week_start), status: r.status, totalMinutes: r.total_minutes || 0, workingMinutes: r.working_minutes || 0, overtimeMinutes: r.overtime_minutes || 0, remarks: r.remarks || "" }));
  };

  return { listAnnouncements, countPending, countPendingTimesheets, listAssets, listTimesheets };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createMiscRepo();
  return defaultRepo;
};

module.exports = { createMiscRepo, getDefaultRepo, PERSON_MODEL };
