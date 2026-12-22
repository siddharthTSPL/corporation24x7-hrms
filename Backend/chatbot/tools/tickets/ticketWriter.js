const { OPEN_STATUSES, normalizeTitle } = require("./common");

const defaultModels = () => ({
  Ticket: require("../../../Models/ticket.model"),
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
});

const PERSON = { employee: "User", manager: "Manager", admin: "Admin" };
const modelOf = (ctx) => PERSON[ctx.role] || "User";

const createTicketWriter = ({ models } = {}) => {
  let m = models || null;
  const M = () => (m = m || defaultModels());

  const findOpenDuplicate = async (ctx, { type, title }) => {
    const rows = await M()
      .Ticket.find({ organisation_id: ctx.orgId, submittedBy: ctx.userId, submitterModel: modelOf(ctx), type, isDeleted: { $ne: true }, status: { $in: OPEN_STATUSES } })
      .select("ticketNumber title status")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const wanted = normalizeTitle(title);
    const hit = rows.find((r) => normalizeTitle(r.title) === wanted);
    return hit ? { ticketNumber: hit.ticketNumber, status: hit.status } : null;
  };

  const createTicket = async (ctx, { type, category, title, description, anonymous }) => {
    const user = await M()[modelOf(ctx)].findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("department").lean();
    if (!user) return { ok: false, code: "NOT_FOUND" };
    const ticket = await M().Ticket.create({
      organisation_id: ctx.orgId,
      type,
      category,
      title,
      description,
      witnessNames: [],
      severity: "medium",
      isAnonymous: !!anonymous,
      submittedBy: anonymous ? null : ctx.userId,
      submitterModel: anonymous ? null : modelOf(ctx),
      submitterDept: user.department,
      submitterRole: PERSON[ctx.role] ? ctx.role : "employee",
      attachments: [],
    });
    return { ok: true, ticket: { ticketNumber: ticket.ticketNumber, type: ticket.type, status: ticket.status, slaDeadline: ticket.slaDeadline } };
  };

  return { findOpenDuplicate, createTicket };
};

let defaultWriter = null;
const getDefaultWriter = () => {
  if (!defaultWriter) defaultWriter = createTicketWriter();
  return defaultWriter;
};

module.exports = { createTicketWriter, getDefaultWriter };
