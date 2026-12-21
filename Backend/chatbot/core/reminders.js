const { istTodayKey, keyToDate, keyToEndDate, dateToKey, formatKey } = require("./dateParser");
const { loadQueue } = require("../tools/approvals/decisionCore");
const { logger } = require("../utils/logger");

const getReminders = async (ctx) => {
  const items = [];
  try {
    if (ctx.role !== "employee") {
      const queue = await loadQueue(ctx);
      if (queue.length) items.push({ text: `${queue.length >= 15 ? "15+" : queue.length} approvals pending hain`, prompt: "pending approvals dikhao" });
    }
    if (ctx.role !== "superadmin") {
      const Attendance = require("../../Models/attendance.model");
      const yesterday = dateToKey(new Date(keyToDate(istTodayKey(ctx.now())).getTime() - 86400000));
      const row = await Attendance.findOne({ organisation_id: ctx.orgId, employee: ctx.userId, date: { $gte: keyToDate(yesterday), $lte: keyToEndDate(yesterday) }, checkIn: { $ne: null } }).select("checkIn checkOut autoCheckedOut").lean();
      const stillOnShift = row && !row.checkOut && Date.now() - new Date(row.checkIn).getTime() < 16 * 3600000;
      if (row && !stillOnShift && (!row.checkOut || row.autoCheckedOut)) items.push({ text: "Kal ka checkout missing hai", prompt: `${formatKey(yesterday, { withDay: false })} ki attendance regularize karni hai` });
    }
  } catch (err) {
    logger.warn(`reminders failed: ${err.message}`);
  }
  return items;
};

module.exports = { getReminders };
